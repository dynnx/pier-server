// Torrents without a debrid service.
// Why webtorrent: it is plain JavaScript that is still looked after, so `npm ci` is enough on Linux, Windows
// and Mac. The Rust engine would need a program built for every system, and it is not finished.
// It runs in a process of its own (engine.js) with no right to write anywhere but its folder.
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import http from "node:http";
import { join } from "node:path";
import { ROOT } from "../config.js";
import { makeFolder } from "../files.js";
import { HttpError } from "../http.js";
import { cleanRequestHeaders, drain } from "../upstream.js";
import { pickFile } from "./pick.js";

/** Only used when a source names no tracker itself. The same list as in the Mac app. */
const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "http://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://explodie.org:6969/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker-udp.gbitt.info:80/announce",
  "https://tracker.gcrenwp.top:443/announce",
  "https://tr.zukizuki.org:443/announce",
  "https://tracker.qu.ax:6969/announce",
];
const MAX_FILE = 12 * 1024 * 1024; // a .torrent file
const REST_MS = 10 * 60_000; // the engine stops after this long without a torrent in use
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** 40 hex characters from what add-ons send (hex or base32), or null. */
export function readHash(text) {
  const value = String(text ?? "").trim().toLowerCase();
  if (/^[0-9a-f]{40}$/.test(value)) return value;
  if (!/^[a-z2-7]{32}$/.test(value)) return null;
  let bits = 0n;
  for (const letter of value) bits = (bits << 5n) | BigInt(BASE32.indexOf(letter));
  return bits.toString(16).padStart(40, "0");
}

/** Keeps addresses of trackers and drops everything else an add-on puts in that list. */
export const readTrackers = (list) => [
  ...new Set(
    (Array.isArray(list) ? list : [])
      .map((t) => String(t).trim().replace(/^tracker:/i, ""))
      .filter((t) => t.length < 500 && /^(udp|https?):\/\//i.test(t)),
  ),
].slice(0, 60);

function readMagnet(text) {
  const params = new URLSearchParams(String(text).replace(/^magnet:\/?\??/i, ""));
  const hash = params.getAll("xt").map((xt) => readHash(/^urn:btih:(.+)$/i.exec(xt)?.[1])).find(Boolean);
  return hash ? { hash, name: params.get("dn") ?? "", trackers: params.getAll("tr") } : null;
}

/** Torrents need a Node that can keep the engine locked in. */
function whyNot(config) {
  if (!config.torrents) return "Torrents are switched off on this server (HARBOR_TORRENTS).";
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 15)) return "Torrents need Node 22.15 or newer on the server.";
  try {
    createRequire(import.meta.url).resolve("webtorrent/package.json");
  } catch (error) {
    if (error.code === "MODULE_NOT_FOUND") return "A part for torrents is missing. Run npm ci in the folder of the server.";
  }
  return "";
}

export async function createTorrents({ config, upstream, addons, log = console, rest = REST_MS }) {
  const folder = join(config.files, "torrents");
  const reason = whyNot(config);
  if (!reason) await makeFolder(folder);
  let engine = null;
  let starting = null;
  let lastError = null;
  let lastUse = Date.now();
  let closed = false;
  const reading = new Set();

  function start() {
    if (closed) return Promise.reject(new HttpError(503, "The server is stopping."));
    if (reason) return Promise.reject(new HttpError(503, reason));
    if (engine) return Promise.resolve(engine);
    starting ??= launch().finally(() => (starting = null));
    return starting;
  }

  function launch() {
    return new Promise((resolve, reject) => {
      const token = randomBytes(24).toString("hex");
      const allowed = ["--permission", `--allow-fs-read=${join(ROOT, "src")}`, `--allow-fs-read=${join(ROOT, "package.json")}`, `--allow-fs-read=${join(ROOT, "node_modules")}`, `--allow-fs-read=${folder}`, `--allow-fs-write=${folder}`];
      // Newer versions of Node ask for this one too.
      if (process.allowedNodeEnvironmentFlags.has("--allow-net")) allowed.push("--allow-net");
      const child = fork(join(ROOT, "src", "torrents", "engine.js"), [], {
        execArgv: [...allowed, "--no-warnings", "--max-old-space-size=768"],
        // Nothing of the server's own settings, passwords included.
        env: {
          ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
          HARBOR_ENGINE: JSON.stringify({
            folder,
            token,
            limit: config.torrentBytes,
            loopback: config.torrentLoopback,
            upload: 1_000_000,
            idle: config.torrentIdle,
          }),
        },
        cwd: folder,
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        windowsHide: true,
      });
      let said = "";
      child.stderr.on("data", (chunk) => (said = (said + chunk).slice(-2000)));
      const waiting = new Map();
      let next = 0;
      const late = setTimeout(() => child.kill("SIGKILL"), 30_000);
      const self = {
        child,
        order(order, rest_ = {}) {
          lastUse = Date.now();
          return new Promise((done, fail) => {
            next += 1;
            waiting.set(next, { done, fail });
            child.send({ ...rest_, id: next, order }, (error) => error && fail(new HttpError(503, "The torrent part of the server stopped. Try again.")));
          });
        },
      };
      child.on("message", (message) => {
        if (message.t === "ready") {
          clearTimeout(late);
          self.base = `http://127.0.0.1:${message.port}/${token}`;
          engine = self;
          return resolve(self);
        }
        if (message.t === "gone") return (lastError = message.message);
        const job = waiting.get(message.id);
        waiting.delete(message.id);
        if (!job) return;
        if (message.error === undefined) job.done(message.value);
        else job.fail(new HttpError(message.late ? 504 : message.error === "no room" ? 507 : 502, message.error));
      });
      child.once("error", reject);
      child.once("exit", (code) => {
        clearTimeout(late);
        if (engine === self) engine = null;
        for (const job of waiting.values()) job.fail(new HttpError(503, "The torrent part of the server stopped. Try again."));
        waiting.clear();
        if (code) {
          lastError ??= said.split("\n").find((line) => /Error/.test(line)) ?? `stopped (${code})`;
          log.warn(`The torrent engine stopped: ${said.trim().split("\n").slice(-6).join(" ") || code}`);
        }
        reject(new HttpError(503, "The torrent part of the server did not start."));
      });
    });
  }

  const order = async (name, rest_) => (await start()).order(name, rest_);
  const hashIn = (value) => {
    const hash = readHash(value);
    if (!hash) throw new HttpError(400, "That is not a torrent.");
    return hash;
  };

  /** Anything that can name a torrent, as what the engine wants: { magnet } or { torrent }. */
  async function readSource(body) {
    let file = null;
    let { magnet } = body;
    if (typeof body.torrentFile === "string") file = Buffer.from(body.torrentFile, "base64");
    else if (typeof body.torrentUrl === "string" && /^magnet:/i.test(body.torrentUrl)) magnet = body.torrentUrl;
    else if (typeof body.torrentUrl === "string") {
      const way = body.addon === true ? addons : upstream;
      let answer;
      try {
        answer = await way.open(body.torrentUrl, { headers: cleanRequestHeaders(body.headers, true), given: true, redirect: "manual" });
        // Some sites answer with a magnet link, which is no address to go to.
        for (let hop = 0; answer.status >= 300 && answer.status < 400 && answer.headers.location; hop += 1) {
          const next = new URL(answer.headers.location, answer.url);
          answer.close();
          if (next.protocol === "magnet:") {
            magnet = next.href;
            answer = null;
            break;
          }
          if (hop > 5) throw new Error("too many redirects");
          const same = next.origin === new URL(body.torrentUrl).origin;
          answer = await way.open(next.href, { headers: same ? cleanRequestHeaders(body.headers, true) : {}, given: same, redirect: "manual" });
        }
        if (answer) {
          if (answer.status !== 200) throw new Error(`answer ${answer.status}`);
          file = await drain(answer, MAX_FILE);
        }
      } catch (error) {
        answer?.close();
        throw new HttpError(502, error.code === "EBLOCKED" ? error.message : "The torrent file could not be fetched.");
      }
    }
    if (file) {
      if (file.length > MAX_FILE || file[0] !== 0x64) throw new HttpError(400, "That is not a torrent file.");
      return { torrent: file.toString("base64"), trackers: readTrackers(body.trackers) };
    }
    const said = magnet ? readMagnet(magnet) : { hash: readHash(body.infoHash), name: "", trackers: [] };
    if (!said?.hash) throw new HttpError(400, "That is not a torrent.");
    const trackers = readTrackers([...said.trackers, ...(Array.isArray(body.trackers) ? body.trackers : [])]);
    // Made new from its parts, so nothing else in a magnet link (addresses to call) is passed on.
    const made = `magnet:?xt=urn:btih:${said.hash}${said.name ? `&dn=${encodeURIComponent(said.name.slice(0, 300))}` : ""}`;
    return { magnet: made, trackers: trackers.length ? trackers : TRACKERS };
  }

  const addressOf = (hash, idx) => `torrent://${hash}/${idx}`;

  async function add(body) {
    const added = await order("add", { ...(await readSource(body)), wait: config.torrentWait });
    const idx = pickFile(added.files, body);
    if (idx < 0) {
      if (!added.already_managed) await order("remove", { hash: added.info_hash }).catch(() => {});
      throw new HttpError(409, Number.isInteger(body.episode) && added.files.length > 1 ? "That episode is not in this torrent." : "There is no video in this torrent.");
    }
    await order("select", { hash: added.info_hash, idx, full: body.full === true });
    return { ...added, idx, url: addressOf(added.info_hash, idx) };
  }

  /** One file of a torrent, with the same shape as a file on a website (relay.js). */
  function source(address) {
    const asked = /^torrent:\/\/([0-9a-f]{40})\/(\d{1,6})$/.exec(address);
    if (!asked) throw new HttpError(400, "That is not a file of a torrent.");
    async function open(range, signal, method = "GET") {
      const { base } = await start();
      lastUse = Date.now();
      return new Promise((resolve, reject) => {
        const request = http.request(`${base}/${asked[1]}/${asked[2]}`, { method, headers: range ? { range } : {}, signal, agent: false });
        request.on("error", reject);
        request.on("response", (response) => {
          reading.add(response);
          response.once("close", () => {
            reading.delete(response);
            lastUse = Date.now();
          });
          response.on("error", () => {});
          resolve({ status: response.statusCode, headers: response.headers, url: address, stream: response, close: () => response.destroy() });
        });
        request.end();
      });
    }
    async function read(start_, length) {
      const answer = await open(`bytes=${start_}-${start_ + length - 1}`, AbortSignal.timeout(config.torrentWait));
      if (answer.status !== 206) {
        answer.close();
        throw new Error("no ranges");
      }
      return (await drain(answer, length + 1)).subarray(0, length);
    }
    // Finding people who send can take a while, so there is more patience than with a website.
    return { url: address, headersFor: () => ({}), renew() {}, open, read, patience: config.torrentWait, silent: "Nobody in this torrent is sending right now. Try another source." };
  }

  const sleeper = setInterval(async () => {
    if (!engine || reading.size || Date.now() - lastUse < rest) return;
    const { child } = engine;
    const { items } = await engine.order("list").catch(() => ({ items: [] }));
    if (items.some((t) => !["stored", "error"].includes(t.state))) return;
    engine?.order("stop").catch(() => child.kill());
  }, Math.min(60_000, rest));
  sleeper.unref();

  return {
    on: !reason,
    get pid() {
      return engine?.child.pid;
    },
    source,
    add,
    async route(method, path, body) {
      switch (`${method} ${path}`) {
        case "GET /api/torrents": {
          // Asking how it is does not wake it up.
          const list = engine && !reason ? await engine.order("list").catch(() => null) : null;
          return { on: !reason, reason, ready: Boolean(engine), last_error: lastError, dht_nodes: list?.dht ?? 0, limitBytes: config.torrentBytes, usedBytes: list?.used ?? 0, items: list?.items ?? [] };
        }
        case "POST /api/torrents/add":
          return add(body);
        case "POST /api/torrents/stats":
          return order("stats", { hash: hashIn(body.hash), idx: Number(body.idx ?? -1) });
        case "POST /api/torrents/select": {
          const hash = hashIn(body.hash);
          if (!Number.isInteger(body.idx)) throw new HttpError(400, "Which file?");
          await order("select", { hash, idx: body.idx, full: body.full === true });
          return { url: addressOf(hash, body.idx) };
        }
        case "POST /api/torrents/pause":
        case "POST /api/torrents/resume":
        case "POST /api/torrents/remove":
          await order(path.split("/").at(-1), { hash: hashIn(body.hash) });
          return { ok: true };
        case "POST /api/torrents/clear":
          await order("clear");
          return { ok: true };
        default:
          return null;
      }
    },
    async stop() {
      closed = true;
      clearInterval(sleeper);
      const running = engine ?? (await starting?.catch(() => null));
      if (!running) return;
      const gone = new Promise((resolve) => running.child.once("exit", resolve));
      const timer = setTimeout(() => running.child.kill("SIGKILL"), 3000);
      running.order("stop").catch(() => {});
      await gone;
      clearTimeout(timer);
    },
  };
}

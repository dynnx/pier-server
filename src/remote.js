// Pier on an iPhone as the remote of a browser. The phone talks to this server the way it talks to
// Pier on a Mac or a TV, and the server passes it on to one open page over that page's socket.
//
// This is the one part that answers without the sign-in. Until a phone is paired it can only ask
// for a code, and that code is shown in the page. A phone reaches only pages of the profile it was
// paired with.
//
// Page -> server: {t:"remote",on,profile} | {t:"remote-active"} | {t:"remote-forget",id}
//                 {t:"remote-answer",id,status,body}
// Server -> page: {t:"remote-state",...} | {t:"remote-code",code,device} | {t:"remote-paired",id,name}
//                 {t:"remote-request",id,method,path,query,authorization,body}
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { readIfThere, writeSafe } from "./files.js";
import { clientAddress, hostAllowed, send } from "./http.js";
import { announce as announceWith } from "./mdns.js";

const PREFIX = "/remote/v1";
const READS = ["/info", "/state"];
const WRITES = ["/command", "/open", "/pair/start", "/pair/finish", "/manga/sync", "/manga/open", "/manga/extensions", "/sync"];
const MAX_BODY = 128 * 1024;
const MAX_SYNC_BODY = 512 * 1024;
const MAX_PAIR_BODY = 4 * 1024;
const MAX_AT_ONCE = 24;
const MAX_PHONES = 20;

const CODE_MS = 120_000;
const MAX_WRONG = 5;
const MAX_WRONG_PER_HOUR = 20;
const MAX_CODES = 6;
const CODES_MS = 600_000;
const HOUR_MS = 3_600_000;

const NO_PAGE = "Open Pier in the browser first, and leave it open while you use this iPhone as the remote.";
const NOT_ON = "Open Pier in the browser and turn on “Use an iPhone as the remote” in Settings, Remotes.";
const OTHER_PROFILE = "Another profile is open in the browser. Switch to yours there first.";

const home = new BlockList();
for (const [net, bits] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16]])
  home.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::1", 128], ["fe80::", 10], ["fc00::", 7]]) home.addSubnet(net, bits, "ipv6");

/** Phones are only answered from home. */
export function fromHome(address) {
  const plain = String(address ?? "").replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "");
  const kind = isIP(plain);
  return kind !== 0 && home.check(plain, kind === 4 ? "ipv4" : "ipv6");
}

const digest = (token) => createHash("sha256").update(token).digest("hex");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const refuse = (status, error, message) => ({ status, body: message ? { error, message } : { error } });
// eslint-disable-next-line no-control-regex
const clean = (value, max) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, max) : "");

function phone(row) {
  if (typeof row?.id !== "string" || typeof row.name !== "string" || !/^[0-9a-f]{64}$/.test(row.tokenHash)) return [];
  const { id, name, tokenHash } = row;
  const profile = typeof row.profile === "string" ? row.profile : "";
  const key = typeof row.key === "string" && row.key.length < 200 ? { key: row.key } : {};
  return [{ id, name, tokenHash, profile, pairedAt: Number(row.pairedAt) || 0, ...key }];
}

/** The body as text, or null when it is bigger than it may be. */
async function readText(request, limit) {
  const chunks = [];
  let size = 0;
  // Leaving early must not close the connection: the phone still has to hear why.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Where a phone at home finds this server. Empty in Docker, whose own addresses nobody can open. */
function homeAddresses(port, inContainer) {
  if (inContainer) return [];
  return Object.values(networkInterfaces())
    .flatMap((nets) => nets ?? [])
    .filter((net) => net.family === "IPv4" && !net.internal && fromHome(net.address) && !net.address.startsWith("169.254."))
    .map((net) => `${net.address}:${port}`);
}

export async function createRemote({ config, log = console, now = () => Date.now(), announce = announceWith, answerMs = 60_000 }) {
  const file = join(config.data, "remote.json");
  let held = {};
  try {
    held = JSON.parse((await readIfThere(file))?.toString("utf8") ?? "{}") ?? {};
  } catch {
    log.warn("The list of paired iPhones could not be read. Pair them again.");
  }
  const id = /^[0-9a-f]{32}$/.test(held.id) ? held.id : randomBytes(16).toString("hex");
  let phones = Array.isArray(held.phones) ? held.phones.flatMap(phone) : [];
  const name =
    clean(config.name, 40) ||
    (config.inContainer ? "Pier in a browser" : clean(`Pier on ${hostname().replace(/\.(local|lan|home)$/i, "")}`, 40));

  /** Open pages that said something about remotes: {on, profile, seen}. */
  const pages = new Map();
  const waiting = new Map();
  /** Which page a phone heard from last. Every page counts its own news. */
  const heardFrom = new Map();
  let lastId = 0;
  let busy = 0;
  let port = config.port;
  let pairing = null;
  let codes = [];
  let wrong = [];
  let saving = Promise.resolve();
  let announced = null;
  let turn = 0;

  const save = () => {
    const bytes = JSON.stringify({ id, phones });
    saving = saving.then(() => writeSafe(file, bytes)).catch((error) => log.error(`Saving the paired iPhones failed: ${error.code ?? error.name}`));
    return saving;
  };
  const tell = (page, message) => page.ws.send(JSON.stringify(message), () => {});
  const tellState = (only) => {
    const state = { t: "remote-state", name, announced: announced !== null, addresses: homeAddresses(port, config.inContainer), phones };
    for (const page of only ? [only] : pages.keys()) tell(page, state);
  };

  /** The page last used, of this profile or of any. */
  function pageFor(profile) {
    let best = null;
    for (const [page, how] of pages)
      if (how.on && (profile === undefined || how.profile === profile) && (!best || how.seen > pages.get(best).seen)) best = page;
    return best;
  }

  function endPairing() {
    if (!pairing) return;
    clearTimeout(pairing.timer);
    tell(pairing.page, { t: "remote-code", code: null });
    pairing = null;
  }

  /** Asks a page something. Resolves with its answer, or null when the page is gone or silent. */
  function ask(page, message, { ms = answerMs, again = null, from = null } = {}) {
    return new Promise((resolve) => {
      lastId += 1;
      const key = lastId;
      const done = (answer) => {
        clearTimeout(timer);
        if (waiting.delete(key)) resolve(answer);
      };
      const timer = setTimeout(() => done(null), ms);
      waiting.set(key, { page, done, again, from });
      tell(page, { ...message, id: key });
    });
  }

  function pageAnswer(answer) {
    if (!Number.isInteger(answer?.status) || answer.status < 200 || answer.status > 599 || typeof answer.body !== "string") return null;
    return { status: answer.status, text: answer.body };
  }

  async function pass(of, request) {
    for (;;) {
      const mine = phones.find((p) => p.id === of.id && p.tokenHash === of.tokenHash);
      // Forgotten in Settings while the phone waited.
      if (!mine) return refuse(401, "pair");
      const page = pageFor(of.profile);
      if (!page) return refuse(503, "off", pageFor() ? OTHER_PROFILE : NO_PAGE);
      // A phone that waits for news follows the person to the page used last.
      const query = heardFrom.get(of.id) === page ? request.query : "";
      heardFrom.set(of.id, page);
      const given = await ask(page, { t: "remote-request", ...request, query }, { again: request.path === `${PREFIX}/state`, from: of.id });
      if (given === "again") continue;
      const answer = pageAnswer(given);
      if (!answer) return refuse(503, "off", NO_PAGE);
      // The page hears of a new phone a moment later than this server. Only a phone forgotten here is turned away.
      if (answer.status === 401) return phones.includes(mine) ? refuse(503, "busy", "The browser is still getting ready. Try again.") : refuse(401, "pair");
      return answer;
    }
  }

  function startPairing(body) {
    const { deviceId } = body;
    if (typeof deviceId !== "string" || deviceId.length < 8 || deviceId.length > 100) return refuse(400, "deviceId");
    const page = pageFor();
    if (!page) return refuse(503, "off", NOT_ON);
    const at = now();
    codes = codes.filter((then) => at - then <= CODES_MS);
    wrong = wrong.filter((then) => at - then <= HOUR_MS);
    if (pairing && pairing.expires > at && pairing.deviceId !== deviceId) return refuse(429, "busy");
    if (codes.length && at - codes.at(-1) < 2000) return refuse(429, "slow-down");
    if (codes.length >= MAX_CODES || wrong.length >= MAX_WRONG_PER_HOUR) return refuse(429, "slow-down");
    codes.push(at);
    endPairing();
    const device = clean(body.deviceName, 40) || "iPhone";
    const code = String(randomInt(10_000)).padStart(4, "0");
    const timer = setTimeout(endPairing, CODE_MS);
    timer.unref();
    pairing = { deviceId, name: device, code, expires: at + CODE_MS, wrong: 0, page, profile: pages.get(page).profile, timer };
    tell(page, { t: "remote-code", code, device });
    return { status: 200, body: { expiresIn: CODE_MS / 1000 } };
  }

  async function finishPairing(body) {
    const { deviceId, code } = body;
    if (typeof deviceId !== "string" || typeof code !== "string") return refuse(400, "code");
    const current = pairing;
    if (!current || current.expires <= now() || current.deviceId !== deviceId) return refuse(403, "expired");
    if (!same(digest(code.trim()), digest(current.code))) {
      current.wrong += 1;
      wrong.push(now());
      if (current.wrong < MAX_WRONG) return refuse(403, "wrong-code");
      endPairing();
      return refuse(403, "expired");
    }
    endPairing();
    codes = [];
    const token = randomBytes(32).toString("hex");
    const theirs = typeof body.key === "string" && /^[A-Za-z0-9+/=_-]{40,199}$/.test(body.key) ? { key: body.key } : {};
    const fresh = { id: deviceId, name: current.name, tokenHash: digest(token), profile: current.profile, pairedAt: now(), ...theirs };
    phones = [fresh, ...phones.filter((p) => p.id !== deviceId)].slice(0, MAX_PHONES);
    await save();
    tellState();
    // The page's own key lets the two exchange channel lists later. Without https a page has none.
    const given = pageAnswer(await ask(current.page, { t: "remote-paired", name: fresh.name }, { ms: 4000 }));
    let key;
    try {
      ({ key } = JSON.parse(given?.text ?? "{}"));
    } catch {
      // Pairing works without one.
    }
    return { status: 200, body: typeof key === "string" && key.length < 200 && theirs.key ? { token, key } : { token } };
  }

  async function answer(request, path, query) {
    const asks = request.headers["x-forwarded-for"];
    if (!fromHome(clientAddress(request, config.trustProxy)) || (asks && !asks.split(",").every((one) => fromHome(one.trim()))))
      return refuse(403, "forbidden", "The remote only works on your own Wi-Fi.");
    // A web page always says where it is from. The app never does.
    if (request.headers.origin !== undefined || request.headers["sec-fetch-site"] !== undefined) return refuse(403, "forbidden", "Not for web pages.");
    if (!hostAllowed(request.headers.host, config.hosts)) return refuse(421, "host", "This server does not know that name.");
    const { method } = request;
    if (method !== "GET" && method !== "POST") return refuse(405, "method");
    const at = path.slice(PREFIX.length);
    if (![...READS, ...WRITES, "/vault"].includes(at)) return refuse(404, "not-found");
    if (at !== "/vault" && method !== (READS.includes(at) ? "GET" : "POST")) return refuse(405, "method");
    if (method === "POST" && !/^application\/json\b/i.test(request.headers["content-type"] ?? "")) return refuse(415, "json");
    if (at === "/info") return { status: 200, body: { app: "HarborTV", api: 1, sync: 1, id, name, kind: "browser" } };

    const pairs = at.startsWith("/pair/");
    let mine = null;
    const authorization = request.headers.authorization ?? "";
    if (!pairs) {
      const token = /^bearer\s+(\S{1,256})$/i.exec(authorization.trim())?.[1];
      const hash = token && digest(token);
      mine = hash ? phones.find((p) => same(hash, p.tokenHash)) : null;
      if (!mine) return refuse(401, "pair");
    }
    let body = "";
    if (method === "POST") {
      body = await readText(request, pairs ? MAX_PAIR_BODY : ["/sync", "/vault", "/manga/sync"].includes(at) ? MAX_SYNC_BODY : MAX_BODY);
      if (body === null) return refuse(413, "too-large");
    }
    if (!pairs) return pass(mine, { method, path, query, authorization, body });
    let fields;
    try {
      fields = JSON.parse(body);
    } catch {
      // Same answer as below.
    }
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return refuse(400, "bad-json");
    return at === "/pair/start" ? startPairing(fields) : finishPairing(fields);
  }

  /** On the home network only while some page wants a phone to find it. */
  function updateAnnounce() {
    const wanted = config.announce && [...pages.values()].some((how) => how.on);
    if (wanted && !announced) {
      const running = announce({ id, name, port, log });
      announced = running;
      running.ready.then((found) => {
        if (found || announced !== running) return;
        announced = null;
        running.stop();
        tellState();
      });
    } else if (!wanted && announced) {
      announced.stop();
      announced = null;
    }
  }

  /** A page went away or another one is used now: what waits for news moves along. */
  function settle() {
    for (const { page, done, again, from } of [...waiting.values()]) {
      if (!pages.get(page)?.on) done(again ? "again" : null);
      else if (again) {
        const of = phones.find((p) => p.id === from);
        if (!of || pageFor(of.profile) !== page) done("again");
      }
    }
  }

  return {
    matches: (path) => path === PREFIX || path.startsWith(`${PREFIX}/`),
    async handle(request, response, path, query) {
      let given;
      if (busy >= MAX_AT_ONCE) given = refuse(503, "busy");
      else {
        busy += 1;
        try {
          given = await answer(request, path, query);
        } finally {
          busy -= 1;
        }
      }
      if (response.destroyed) return;
      // What was sent and not read would otherwise be taken for the next question.
      const rest = request.complete ? {} : { connection: "close" };
      if (given.text === undefined) return send(response, given.status, given.body, rest);
      response
        .writeHead(given.status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(given.text), "cache-control": "no-store", ...rest })
        .end(given.text);
    },
    /** One message from an open page. */
    hear(page, message) {
      const how = pages.get(page);
      if (message.t === "remote") {
        const next = { on: message.on === true, profile: clean(message.profile, 200), seen: message.active === false ? (how?.seen ?? 0) : (turn += 1) };
        pages.set(page, next);
        // The code on screen was for whoever was there.
        if (pairing?.page === page && (!next.on || next.profile !== pairing.profile)) endPairing();
        updateAnnounce();
        tellState(page);
        settle();
      } else if (message.t === "remote-active") {
        if (!how) return;
        how.seen = turn += 1;
        settle();
      } else if (message.t === "remote-answer") {
        const job = waiting.get(message.id);
        if (job?.page === page) job.done({ status: message.status, body: message.body });
      } else if (message.t === "remote-forget") {
        const left = phones.filter((p) => p.id !== message.id);
        if (left.length === phones.length) return;
        phones = left;
        void save();
        tellState();
        settle();
      }
    },
    leave(page) {
      if (pairing?.page === page) {
        clearTimeout(pairing.timer);
        pairing = null;
      }
      if (!pages.delete(page)) return;
      for (const [of, from] of heardFrom) if (from === page) heardFrom.delete(of);
      updateAnnounce();
      settle();
    },
    listening(at) {
      port = at;
    },
    async stop() {
      if (pairing) clearTimeout(pairing.timer);
      pairing = null;
      pages.clear();
      settle();
      updateAnnounce();
      await saving;
    },
  };
}

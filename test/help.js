import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";

export const PASSWORD = "a long test password";
const quiet = { log() {}, warn() {}, error() {} };

export async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), "harbor-test-"));
  t.after(() => rm(path, { recursive: true, force: true, maxRetries: 10 }));
  return path;
}

/** A small web server that plays the part of another site. */
export async function site(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { port } = server.address();
  return { port, url: `http://127.0.0.1:${port}`, server };
}

const PUBLIC = "93.184.216.34";

/**
 * Lets test sites on this computer play sites on the internet. Names in `home` answer with that
 * address and every other name with a public one. The server's own rules see only those answers;
 * after that a connection to the public address is led to this computer, on the same port.
 */
export function pretendInternet(t, home = {}) {
  const real = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function connect(...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof options?.lookup === "function" && !options.lookup.led) {
      const ask = options.lookup;
      options.lookup = (host, how, done) =>
        ask(host, how, (error, found, family) => {
          const led = (address) => (address === PUBLIC ? "127.0.0.1" : address);
          if (error) done(error);
          else if (Array.isArray(found)) done(null, found.map((f) => ({ ...f, address: led(f.address) })));
          else done(null, led(found), family);
        });
      options.lookup.led = true;
    }
    return real.apply(this, args);
  };
  t.after(() => (net.Socket.prototype.connect = real));
  return (host, options, done) => done(null, [{ address: home[host] ?? PUBLIC, family: 4 }]);
}

/** One socket of a page, and `ask` to make a call to another site through it. */
export async function connect(s, { cookie, ticket, origin = s.base, page = "p1" } = {}) {
  const ws = new WebSocket(`${s.base.replace("http", "ws")}/api/socket?page=${page}`, ["harbor", ticket], { headers: { cookie, origin } });
  const waiting = new Map();
  const changes = [];
  ws.on("message", (data, binary) => {
    if (binary) return waiting.get(data.readUInt32BE(0))?.chunks.push(data.subarray(4));
    const m = JSON.parse(data.toString());
    if (m.t === "change") changes.push(m);
    const job = waiting.get(m.id);
    if (m.t === "head") Object.assign(job, m);
    if (m.t === "end") job.resolve({ ...job, text: Buffer.concat(job.chunks).toString() });
    if (m.t === "error") job.reject(new Error(m.message));
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  let id = 0;
  const ask = (header, body = "") =>
    new Promise((resolve, reject) => {
      id += 1;
      waiting.set(id, { chunks: [], resolve, reject });
      const head = Buffer.from(JSON.stringify({ id, ...header }));
      const length = Buffer.alloc(4);
      length.writeUInt32BE(head.length);
      ws.send(Buffer.concat([length, head, Buffer.from(body)]));
    });
  return { ws, ask, changes };
}

export async function serve(t, { env = {}, data, resolve, log = quiet } = {}) {
  // Stopped before its folder goes: hooks run in the order they were added.
  let close = async () => {};
  t.after(() => close());
  const home = data ?? (await folder(t));
  const web = join(home, "..", `${home.split(/[\\/]/).at(-1)}-web`);
  await mkdir(join(web, "assets"), { recursive: true });
  await writeFile(join(web, "index.html"), "<!doctype html><script>var a = 1;</script><p>the app</p>");
  await writeFile(join(web, "assets", "main-abcdefgh.js"), `console.log("${"x".repeat(2000)}")`);
  t.after(() => rm(web, { recursive: true, force: true }));
  const config = readConfig({ PATH: process.env.PATH, HARBOR_DATA: home, HARBOR_WEB: web, HARBOR_HOST: "127.0.0.1", HARBOR_PORT: "0", ...env });
  const app = await createApp(config, { log, resolve });
  const port = await app.listen();
  let closed = false;
  close = async () => {
    if (!closed) await app.close();
    closed = true;
  };
  const base = `http://127.0.0.1:${port}`;
  const jar = { cookie: "" };

  async function call(path, { method = "GET", body, headers = {}, cookie = jar.cookie, raw = false } = {}) {
    const answer = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        "x-harbor": "1",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = answer.headers.get("set-cookie");
    if (raw) return answer;
    return { status: answer.status, headers: answer.headers, set, json: await answer.json().catch(() => null) };
  }

  return {
    app,
    base,
    port,
    data: home,
    web,
    call,
    close,
    async enter() {
      const answer = app.auth.needsSetup
        ? await call("/api/setup", { method: "POST", body: { code: app.auth.setupCode, password: PASSWORD } })
        : await call("/api/login", { method: "POST", body: { password: PASSWORD } });
      jar.cookie = answer.set.split(";")[0];
      return jar.cookie;
    },
  };
}

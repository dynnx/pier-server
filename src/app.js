import { createHash } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./config.js";
import { AuthError, openAuth } from "./auth.js";
import { makeFolder } from "./files.js";
import { createGuard } from "./guard.js";
import { clientAddress, cookie, hostAllowed, HttpError, isSecure, readJson, sameSite, send } from "./http.js";
import { createCast } from "./cast/index.js";
import { CastError } from "./cast/home.js";
import { createMedia, MediaError } from "./media.js";
import { createRecordings } from "./recordings/index.js";
import { createRemote } from "./remote.js";
import { createSaved } from "./saved.js";
import { createSocket } from "./socket.js";
import { openFolder, scriptHashes } from "./static.js";
import { LimitError, openStore } from "./store.js";
import { openSubling } from "./subling.js";
import { createTorrents } from "./torrents/index.js";
import { createUpstream } from "./upstream.js";
import { createUpdater } from "./updates.js";

const COOKIE = "harbor_session";
/** These can be opened without a password: the sign-in page and what it shows. */
const OPEN_PAGES = new Map([
  ["/login", "/login.html"],
  ["/pages.css", "/pages.css"],
  ["/login.js", "/login.js"],
  ["/icon.png", "/icon.png"],
  ["/tab.png", "/tab.png"],
]);
const OWN_PAGES = new Map([
  ["/server", "/server.html"],
  ["/server.js", "/server.js"],
]);

const COMMON = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin-allow-popups",
  "cross-origin-resource-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
};
const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

function appPolicy(html) {
  return [
    "default-src 'self'",
    // No 'unsafe-eval': text that arrives from other sites can never become code in this page.
    `script-src 'self' 'wasm-unsafe-eval' https://www.youtube.com ${scriptHashes(html).join(" ")}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https:",
    "font-src 'self' data: blob: https:",
    "img-src 'self' data: blob: http: https:",
    "media-src 'self' data: blob: http: https:",
    "connect-src 'self' data: blob: https: wss: ws:",
    "frame-src 'self' https: blob: data:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https:",
    "frame-ancestors 'none'",
  ].join("; ");
}
/** Subling's pages show what dictionaries send: pictures and text, never their code. */
const SUBLING_POLICY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http: https:; media-src 'self' data: blob: http: https:; font-src 'self' data: blob:; connect-src 'self' data: blob:; frame-src 'self' blob: data: https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";
/** Add-ons from other people run in a worker that may compute and nothing else: no network at all. */
const PLUGIN_POLICY = "default-src 'none'; script-src 'unsafe-eval'";

export async function createApp(config, { log = console, resolve } = {}) {
  await makeFolder(config.data);
  const store = await openStore(config.data, { log });
  const auth = await openAuth(config.data, { password: config.password });
  const guard = createGuard({ allow: config.allowHosts, resolve });
  const upstream = createUpstream(guard);
  const addons = createUpstream(createGuard({ resolve, publicOnly: true }));
  const torrents = await createTorrents({ config, upstream, addons, log });
  /** What the player opens for torrent://, recording:// and saved:// addresses. */
  const own = (url) => (url.startsWith("torrent:") ? torrents : url.startsWith("recording:") ? recordings : saved).source(url);
  const media = await createMedia({ config, upstream, addons, own, log });
  const remote = await createRemote({ config, log });
  const cast = await createCast({ config, media, log, inContainer: Boolean(process.env.HARBOR_IN_CONTAINER) });
  const socket = createSocket({ upstream, addons, store, auth, remote });
  const subling = await openSubling(config.data, { log, tell: (notice, page) => socket.tell(notice, page) });
  const tell = (notice) => socket.tell(notice);
  const recordings = await createRecordings({ config, upstream, addons, hasFfmpeg: media.hasFfmpeg, tell, log });
  const saved = await createSaved({ config, upstream, addons, own: (url) => torrents.source(url), tell, log });
  const can = { torrents: torrents.on, recordings: recordings.on, saved: saved.on };
  const web = await openFolder(config.web);
  const pages = await openFolder(join(ROOT, "pages"));
  const { version } = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  const updates = await createUpdater({ data: config.data, version, token: config.updateToken, log, inContainer: Boolean(process.env.HARBOR_IN_CONTAINER) });
  const policy = web.has("/index.html") ? appPolicy((await web.read("/index.html")).toString("utf8")) : "";

  const sessionOf = (request) => auth.session(cookie(request, COOKIE));
  const ticketFor = (session) => createHash("sha256").update(`socket ${session.id}`).digest("base64url");
  const sessionCookie = (request, token) =>
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? auth.sessionSeconds : 0}${isSecure(request, config.trustProxy) ? "; Secure" : ""}`;

  function check(request) {
    if (!hostAllowed(request.headers.host, config.hosts))
      throw new HttpError(421, "This server does not know that name. Add it to HARBOR_HOSTS.");
    if (!sameSite(request) && !(request.method === "GET" && request.headers["sec-fetch-mode"] === "navigate"))
      throw new HttpError(403, "That request came from another site.");
  }

  async function api(request, response, path) {
    const ip = clientAddress(request, config.trustProxy);
    const { method } = request;
    if (path === "/api/session" && method === "GET") {
      const state = auth.needsSetup ? "setup" : sessionOf(request) ? "in" : "out";
      return send(response, 200, { state });
    }
    // Another site can't add this header without asking first, and it is never told yes.
    if (request.headers["x-harbor"] !== "1") throw new HttpError(403, "That request did not come from Pier.");
    if (path === "/api/setup" && method === "POST") {
      const { code, password } = await readJson(request, 8192);
      return send(response, 200, { ok: true }, { "set-cookie": sessionCookie(request, await auth.setup(ip, code, password)) });
    }
    if (path === "/api/login" && method === "POST") {
      const { password } = await readJson(request, 8192);
      return send(response, 200, { ok: true }, { "set-cookie": sessionCookie(request, await auth.login(ip, password)) });
    }

    const session = sessionOf(request);
    if (!session) throw new HttpError(401, "Sign in first.");
    const renew = session.renewed ? { "set-cookie": sessionCookie(request, cookie(request, COOKIE)) } : {};
    if (path === "/api/updates" || path.startsWith("/api/updates/")) {
      const body = method === "POST" ? await readJson(request, 1024) : {};
      const answer = await updates.route(method, path, body).catch((error) => {
        throw error instanceof TypeError ? new HttpError(400, error.message) : error;
      });
      if (!answer) throw new HttpError(404, "Not found.");
      return send(response, 200, answer, renew);
    }
    if (path.startsWith("/api/cast/")) {
      const answer = await cast.route(request, method, path, method === "POST" ? await readJson(request, 4 * 1024 * 1024) : {}, session.id);
      if (!answer) throw new HttpError(404, "Not found.");
      return send(response, 200, answer, renew);
    }
    const part = /^\/api\/(torrents|recordings|saved)(?=\/|$)/.exec(path)?.[1];
    if (part) {
      const sent = method === "PUT" && /^\/api\/saved\/([0-9a-f]{16})\/(page|file|poster)(?:\/(\d{1,4}))?$/.exec(path);
      if (sent) {
        await saved.upload(request, sent[1], sent[2], Number(sent[3] ?? -1));
        return send(response, 200, { ok: true }, renew);
      }
      const body = method === "POST" ? await readJson(request, 20 * 1024 * 1024) : {};
      const answer = await { torrents, recordings, saved }[part].route(method, path, body);
      if (!answer) throw new HttpError(404, "Not found.");
      return send(response, 200, answer, renew);
    }
    switch (`${method} ${path}`) {
      case "GET /api/state":
        return send(response, 200, { rev: store.rev, items: store.all(), ticket: ticketFor(session), version, ffmpeg: media.hasFfmpeg, can }, renew);
      case "POST /api/store": {
        const { from, writes } = await readJson(request, 64 * 1024 * 1024);
        if (!Array.isArray(writes) || writes.length > 2000) throw new HttpError(400, "Nothing to save.");
        const results = await Promise.all(
          writes.map(async (w) => {
            if (!Number.isInteger(w?.base)) return { error: "No revision." };
            return store.write(w.name, w.value, w.base, String(from ?? "")).catch((error) => {
              if (!(error instanceof LimitError)) log.error(`Saving failed: ${error.code ?? error.name}`);
              return { error: error instanceof LimitError ? error.message : "The server could not save this." };
            });
          }),
        );
        return send(response, 200, { results });
      }
      case "POST /api/media":
        return send(response, 200, await media.open(await readJson(request, 64 * 1024), session.id));
      case "POST /api/media/headers":
        media.renew(await readJson(request, 64 * 1024), session.id);
        return send(response, 200, { ok: true });
      case "POST /api/media/end":
        await media.end(String((await readJson(request, 1024)).id), session.id);
        return send(response, 200, { ok: true });
      case "POST /api/subling/load":
        return send(response, 200, subling.load(await readJson(request, 4096)));
      case "POST /api/subling/save":
        return send(response, 200, await subling.save(await readJson(request, 64 * 1024 * 1024)));
      case "POST /api/subling/frame":
        return send(response, 200, await media.moments.frame(await readJson(request, 64 * 1024), session.id));
      case "POST /api/subling/audio":
        return send(response, 200, await media.moments.audio(await readJson(request, 64 * 1024), session.id));
      case "POST /api/subling/lines":
        return send(response, 200, await media.moments.lines(await readJson(request, 64 * 1024), session.id));
      case "GET /api/status":
        return send(response, 200, {
          version,
          ffmpeg: media.hasFfmpeg,
          can,
          fixedPassword: auth.fixedPassword,
          saved: Object.keys(store.all()).length,
          ...media.stats(),
        });
      case "POST /api/logout":
        await auth.logout(session.id);
        socket.drop(session.id);
        await cast.endAll(session.id);
        await media.endAll(session.id);
        return send(response, 200, { ok: true }, { "set-cookie": sessionCookie(request, "") });
      case "POST /api/logout-all":
        await auth.logoutAll();
        socket.drop();
        await cast.endAll();
        await media.endAll();
        return send(response, 200, { ok: true }, { "set-cookie": sessionCookie(request, "") });
      case "POST /api/password": {
        const { old, password } = await readJson(request, 8192);
        const token = await auth.changePassword(ip, old, password);
        socket.drop();
        await cast.endAll();
        await media.endAll();
        return send(response, 200, { ok: true }, { "set-cookie": sessionCookie(request, token) });
      }
      default:
        throw new HttpError(404, "Not found.");
    }
  }

  async function handle(request, response) {
    for (const [name, value] of Object.entries(COMMON)) response.setHeader(name, value);
    const at = request.url.indexOf("?");
    let path;
    try {
      path = decodeURIComponent(at < 0 ? request.url : request.url.slice(0, at));
    } catch {
      throw new HttpError(400, "That address is not valid.");
    }
    if (path === "/health") return send(response, 200, { ok: true });
    if (remote.matches(path)) return remote.handle(request, response, path, at < 0 ? "" : request.url.slice(at + 1));
    if (path.startsWith("/cast/")) {
      // A television has no password. It has a link to the one video it was asked to play.
      if (!hostAllowed(request.headers.host, config.hosts)) throw new HttpError(421, "This server does not know that name.");
      return cast.serve(request, response, path.slice(6), new URLSearchParams(at < 0 ? "" : request.url.slice(at + 1)));
    }
    check(request);
    if (path.startsWith("/api/")) return api(request, response, path);
    if (request.method !== "GET" && request.method !== "HEAD") throw new HttpError(405, "Not allowed.");
    if (OPEN_PAGES.has(path)) return pages.serve(request, response, OPEN_PAGES.get(path), { "content-security-policy": PAGE_POLICY });

    const session = sessionOf(request);
    if (!session) {
      if (!/^\/(media|files)\//.test(path) && !/\.\w+$/.test(path)) return response.writeHead(302, { location: "/login", "cache-control": "no-store" }).end();
      throw new HttpError(401, "Sign in first.");
    }
    if (OWN_PAGES.has(path)) return pages.serve(request, response, OWN_PAGES.get(path), { "content-security-policy": PAGE_POLICY });
    const video = /^\/media\/([0-9a-f]{32})\/(.+)$/.exec(path);
    if (video) return media.handle(request, response, video[1], video[2], new URLSearchParams(at < 0 ? "" : request.url.slice(at + 1)), session.id);
    const file = /^\/files\/(saved|recordings)\/([0-9a-f]{16})\/(poster|file|page\/(\d{1,4}))$/.exec(path);
    if (file) {
      const download = new URLSearchParams(at < 0 ? "" : request.url.slice(at + 1)).get("download") === "1";
      if (file[1] === "saved") return saved.serve(request, response, file[2], file[3].split("/")[0], Number(file[4] ?? -1), download);
      if (file[3] === "file") return recordings.serve(request, response, file[2], download);
    }
    if (path.startsWith("/files/")) throw new HttpError(404, "Not found.");
    if (path === "/plugin-worker.js" && web.has(path)) return web.serve(request, response, path, { "content-security-policy": PLUGIN_POLICY });
    // The app shows some of its own files in a frame, so those may be framed, but only by the app.
    if (/^\/subling\/.*\.html$/.test(path) && web.has(path))
      return web.serve(request, response, path, { "x-frame-options": "SAMEORIGIN", "content-security-policy": SUBLING_POLICY });
    if (web.has(path) && path !== "/index.html") return web.serve(request, response, path, { "x-frame-options": "SAMEORIGIN" });
    // The app has its own addresses, so anything that does not look like a file opens the app.
    if (!web.has("/index.html")) throw new HttpError(503, "The web app is missing from this copy of Pier Server.");
    if (/\.\w{1,8}$/.test(path) && path !== "/index.html") throw new HttpError(404, "Not found.");
    return web.serve(request, response, "/index.html", {
      "content-security-policy": policy,
      ...(session.renewed ? { "set-cookie": sessionCookie(request, cookie(request, COOKIE)) } : {}),
    });
  }

  const server = http.createServer({ maxHeaderSize: 64 * 1024 }, (request, response) => {
    handle(request, response).catch((error) => {
      const known = error instanceof HttpError || error instanceof AuthError || error instanceof MediaError || error instanceof CastError;
      if (!known && !response.destroyed) log.error(`${request.method} failed: ${error.code ?? error.name}`);
      if (response.headersSent) return response.destroy();
      if (response.destroyed) return;
      const status = known ? error.status : 500;
      const headers = error.wait ? { "retry-after": String(error.wait) } : (error.headers ?? {});
      send(response, status === 499 ? 503 : status, { error: known ? error.message : "Something went wrong on the server." }, headers);
      request.resume();
    });
  });
  // Long enough to send a whole book over a slow line. Small requests have a limit of their own (readJson).
  server.requestTimeout = 900_000;

  server.on("upgrade", (request, stream, head) => {
    stream.on("error", () => {});
    const refuse = (status) => stream.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    const session = sessionOf(request);
    const url = new URL(request.url, "http://server");
    if (url.pathname !== "/api/socket" || !request.headers.origin || !sameSite(request) || !hostAllowed(request.headers.host, config.hosts))
      return refuse("403 Forbidden");
    if (!session) return refuse("401 Unauthorized");
    // The ticket is only given to a page that could read /api/state.
    const offered = String(request.headers["sec-websocket-protocol"] ?? "").split(",").map((p) => p.trim());
    if (offered[0] !== "harbor" || offered[1] !== ticketFor(session)) return refuse("403 Forbidden");
    socket.upgrade(request, stream, head, session.id, url.searchParams.get("page") ?? "");
  });

  return {
    auth,
    store,
    media,
    torrents,
    recordings,
    saved,
    updates,
    version,
    async listen() {
      server.listen(config.port, config.host);
      await once(server, "listening");
      const { port } = server.address();
      remote.listening(port);
      return port;
    },
    async close() {
      updates.stop();
      socket.stop();
      await remote.stop();
      server.close();
      server.closeAllConnections();
      await cast.stop();
      await recordings.stop();
      await saved.stop();
      await media.stop();
      await torrents.stop();
      upstream.close();
      addons.close();
      await store.settle();
      await subling.settle();
      await auth.settle();
    },
  };
}

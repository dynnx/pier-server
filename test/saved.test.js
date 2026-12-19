import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { pictureType } from "../src/saved.js";
import { folder, serve, site } from "./help.js";

const PNG = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), randomBytes(500)]);
const VIDEO = Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from("ftypisom"), randomBytes(3_000_000)]);

/** A shop of files. `slow` sends in small steps, `cut` drops the line after so many bytes, `plain` knows no ranges. */
async function shop(t) {
  const log = [];
  const rules = { cut: 0, slow: false };
  const other = await site(t, async (request, response) => {
    const { pathname } = new URL(request.url, "http://x");
    log.push({ path: pathname, range: request.headers.range, headers: request.headers });
    if (pathname === "/page") return response.end("<html>sign in</html>".padEnd(700_000));
    if (pathname === "/list.m3u8") return response.end("#EXTM3U\n#EXTINF:1,\na.ts\n".padEnd(70_000, "#\n"));
    if (pathname === "/gone.mkv") return response.writeHead(403).end();
    if (pathname.endsWith(".png")) return rules.noPages ? response.writeHead(500).end() : response.end(PNG);
    if (pathname === "/book.epub") return response.end(Buffer.concat([Buffer.from("PK\x03\x04"), randomBytes(5000)]));
    const match = pathname !== "/plain.mkv" && /bytes=(\d+)-/.exec(request.headers.range ?? "");
    const start = match ? Number(match[1]) : 0;
    const body = VIDEO.subarray(start);
    response.writeHead(match ? 206 : 200, { "content-type": "text/html", "content-length": body.length, ...(match ? { "content-range": `bytes ${start}-${VIDEO.length - 1}/${VIDEO.length}` } : {}) });
    for (let at = 0; at < body.length; at += 100_000) {
      if (response.destroyed) return;
      if (rules.cut && at >= rules.cut) {
        await wait(100); // what was written has to get out first
        return response.destroy();
      }
      response.write(body.subarray(at, at + 100_000));
      if (rules.slow) await wait(40);
    }
    response.end();
  });
  return { ...other, log, rules, env: { HARBOR_ALLOW_HOSTS: `127.0.0.1:${other.port}` } };
}

const post = (s, path, body) => s.call(`/api/saved/${path}`, { method: "POST", body });
const list = async (s) => (await s.call("/api/saved")).json;
const put = (s, path, body) => fetch(`${s.base}/api/saved/${path}`, { method: "PUT", headers: { "x-harbor": "1", cookie: s.cookie }, body });
const bytesOf = async (s, path) => {
  const answer = await s.call(path, { raw: true });
  return { answer, bytes: Buffer.from(await answer.arrayBuffer()) };
};
async function until(s, id, good, seconds = 20) {
  for (const ends = Date.now() + seconds * 1000; ; await wait(40)) {
    const item = (await list(s)).items.find((i) => i.id === id);
    if (good(item)) return item;
    if (Date.now() > ends) assert.fail(JSON.stringify(item));
  }
}
async function start(t, options) {
  const s = await serve(t, options);
  s.cookie = await s.enter();
  return s;
}

test("a video is saved whole when the line drops, and only for who is signed in", async (t) => {
  const other = await shop(t);
  other.rules.cut = 1_200_000;
  const s = await start(t, { env: other.env });
  assert.equal((await s.call("/api/saved", { cookie: "" })).status, 401);
  const { json } = await post(s, "add", { kind: "video", metaId: "tt1", title: "A: Film", season: 1, episode: 2, url: `${other.url}/a.mkv`, headers: { Authorization: "Bearer x" }, poster: `${other.url}/c.png`, extra: { a: 1 } });
  assert.ok(json.id, json.error);
  assert.equal((await post(s, "add", { kind: "video", metaId: "tt1", title: "A: Film", season: 1, episode: 2, url: `${other.url}/b.mkv` })).json.id, json.id, "not twice");
  const item = await until(s, json.id, (i) => i.status === "done");
  assert.equal(item.url, `saved://${json.id}`);
  assert.deepEqual([item.ratio, item.receivedBytes, item.totalBytes, item.hasPoster, item.extra], [1, VIDEO.length, VIDEO.length, true, { a: 1 }]);
  const asked = other.log.filter((l) => l.path === "/a.mkv");
  assert.ok(asked.length >= 3 && asked.at(-1).range !== "bytes=0-");
  assert.equal(asked[0].headers.authorization, "Bearer x");
  const whole = await bytesOf(s, `/files/saved/${json.id}/file?download=1`);
  assert.deepEqual(whole.bytes, VIDEO);
  assert.match(whole.answer.headers.get("content-disposition"), /^attachment; filename\*=UTF-8''A%20Film%20S01E02\.mp4$/);
  assert.match(whole.answer.headers.get("content-security-policy"), /sandbox/);
  assert.equal((await s.call(`/files/saved/${json.id}/file`, { raw: true, headers: { range: "bytes=10-19" } })).headers.get("content-range"), `bytes 10-19/${VIDEO.length}`);
  assert.equal((await bytesOf(s, `/files/saved/${json.id}/poster`)).answer.headers.get("content-type"), "image/png");
  assert.equal((await s.call(`/files/saved/${json.id}/file`, { cookie: "" })).status, 401);
  assert.equal((await post(s, "remove", { id: json.id })).status, 200);
  assert.deepEqual(await readdir(join(s.data, "files", "saved")), []);
});

test("pause, a restart in the middle, and going on from there", async (t) => {
  const other = await shop(t);
  other.rules.slow = true;
  const data = await folder(t);
  const one = await start(t, { env: other.env, data });
  const add = (n) => post(one, "add", { kind: "video", metaId: `m${n}`, title: `Film ${n}`, url: `${other.url}/${n}.mkv`, headers: { Cookie: "very-secret" } });
  const ids = [];
  for (const n of [1, 2, 3]) ids.push((await add(n)).json.id);
  await until(one, ids[0], (i) => i.receivedBytes > 300_000);
  assert.equal((await list(one)).items.find((i) => i.id === ids[2]).status, "queued", "two at a time");
  await post(one, "pause", { ids: [ids[0]] });
  const paused = await until(one, ids[0], (i) => i.status === "paused");
  await until(one, ids[2], (i) => i.status === "downloading" && i.receivedBytes > 0);
  assert.ok(!(await readFile(join(data, "saved.bin"))).includes("very-secret"));
  await one.close();
  other.log.length = 0;
  const two = await start(t, { env: other.env, data });
  assert.equal((await list(two)).items.find((i) => i.id === ids[0]).status, "paused", "it stays paused");
  await until(two, ids[2], (i) => i.status === "done");
  assert.notEqual(other.log.find((l) => l.path === "/3.mkv").range, "bytes=0-");
  await post(two, "resume", { id: ids[0], url: `${other.url}/fresh.mkv` });
  await until(two, ids[0], (i) => i.status === "done");
  assert.equal(other.log.find((l) => l.path === "/fresh.mkv").range, `bytes=${paused.receivedBytes}-`);
  assert.deepEqual((await bytesOf(two, `/files/saved/${ids[0]}/file`)).bytes, VIDEO);
});

test("a server without ranges, and what is not a video", async (t) => {
  const other = await shop(t);
  const s = await start(t, { env: other.env });
  const add = async (path) => (await post(s, "add", { kind: "video", metaId: path, title: path, url: other.url + path })).json.id;
  await until(s, await add("/plain.mkv"), (i) => i.status === "done");
  assert.match((await until(s, await add("/page"), (i) => i.status === "error")).error, /a page, not the video/);
  assert.match((await until(s, await add("/list.m3u8"), (i) => i.status === "error")).error, /HLS/);
  assert.match((await until(s, await add("/gone.mkv"), (i) => i.status === "error")).error, /403/);
  const home = (await post(s, "add", { kind: "video", metaId: "h", title: "h", url: "http://192.168.99.1/a.mkv" })).json.id;
  await until(s, home, (i) => i.status === "error");
  for (const url of ["file:///etc/passwd", "saved://0000000000000000", "torrent://../x", undefined])
    assert.equal((await post(s, "add", { kind: "video", metaId: "x", title: "x", url })).status, 400);
});

test("a chapter: pages from an address, pages from the browser, and a page that fails", async (t) => {
  const other = await shop(t);
  const s = await start(t, { env: other.env });
  const body = { kind: "manga", metaId: "m", title: "Manga", mangaId: "m", chapterId: "../../c1", chapter: "1", pages: [{ url: `${other.url}/0.png`, headers: { Referer: "http://site/" } }, null, { url: `${other.url}/2.png` }] };
  const { json: { id } } = await post(s, "add", body);
  const half = await until(s, id, (i) => i.done === 2);
  assert.deepEqual([half.total, half.missing, half.status], [3, [1], "downloading"]);
  assert.equal(other.log.find((l) => l.path === "/0.png").headers.referer, "http://site/");
  assert.equal((await put(s, `${id}/page/1`, "<html>")).status, 400);
  assert.equal((await put(s, `${id}/page/7`, PNG)).status, 404);
  assert.equal((await put(s, `${id}/page/1`, PNG)).status, 200);
  const item = await until(s, id, (i) => i.status === "done");
  assert.equal(item.receivedBytes, PNG.length * 3);
  const page = await bytesOf(s, `/files/saved/${id}/page/1`);
  assert.deepEqual(page.bytes, PNG);
  assert.equal(page.answer.headers.get("content-type"), "image/png");
  assert.equal((await s.call(`/files/saved/${id}/page/3`)).status, 404);
  assert.equal((await fetch(`${s.base}/api/saved/${id}/page/1`, { method: "PUT", headers: { "x-harbor": "1" }, body: PNG })).status, 401);
});

test("books by address and from the browser", async (t) => {
  const other = await shop(t);
  const s = await start(t, { env: other.env });
  const one = (await post(s, "add", { kind: "ebook", metaId: "b1", title: "Book", format: "epub", author: "Someone", url: `${other.url}/book.epub` })).json;
  await until(s, one.id, (i) => i.status === "done");
  assert.equal((await bytesOf(s, `/files/saved/${one.id}/file`)).answer.headers.get("content-type"), "application/epub+zip");
  const two = (await post(s, "add", { kind: "ebook", metaId: "b2", title: "Text", format: "txt" })).json;
  assert.equal((await put(s, `${two.id}/file`, "Once upon a time")).status, 200);
  const item = await until(s, two.id, (i) => i.status === "done");
  assert.equal(item.receivedBytes, 16);
  assert.equal((await bytesOf(s, `/files/saved/${two.id}/file`)).bytes.toString(), "Once upon a time");
  assert.equal((await post(s, "add", { kind: "ebook", metaId: "b3", title: "Bad", format: "exe" })).status, 400);
});

test("the space limit stops a download, and saving can be switched off", async (t) => {
  const other = await shop(t);
  const data = await folder(t);
  const s = await start(t, { env: { ...other.env, HARBOR_TEST_SAVED_BYTES: "2000000" }, data });
  const { json: { id } } = await post(s, "add", { kind: "video", metaId: "a", title: "a", url: `${other.url}/a.mkv` });
  assert.match((await until(s, id, (i) => i.status === "error")).error, /larger than the space/);
  await s.close();
  const off = await start(t, { env: { HARBOR_SAVED: "0" }, data });
  assert.equal((await off.call("/api/state")).json.can.saved, false);
  assert.equal((await post(off, "add", { kind: "video", metaId: "b", title: "b", url: `${other.url}/b.mkv` })).status, 503);
});

test("pictures are known by their bytes", () => {
  assert.equal(pictureType(PNG), "image/png");
  assert.equal(pictureType(Buffer.from("<svg onload=alert(1)>")), null);
  assert.equal(pictureType(Buffer.from("....ftypavif....")), "image/avif");
});

test("a damaged list is put aside and the server still starts", async (t) => {
  const data = await folder(t);
  const one = await start(t, { data });
  await one.close();
  await mkdir(data, { recursive: true });
  await writeFile(join(data, "saved.bin"), "nonsense");
  const two = await start(t, { data });
  assert.deepEqual((await list(two)).items, []);
  assert.ok((await readdir(data)).includes("saved.bin.damaged"));
});

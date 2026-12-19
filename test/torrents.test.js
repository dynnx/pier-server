import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { pickFile, readEpisode } from "../src/torrents/pick.js";
import { readHash, readTrackers } from "../src/torrents/index.js";
import { WebTorrent } from "../src/torrents/library.js";
import { folder, serve, site } from "./help.js";

const run = promisify(execFile);
let ready = true;
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  ready = false;
}
const needs = { skip: ready ? false : "ffmpeg is not here" };

let home;
let seeder;
let tracker;
let batch; // a season: two episodes, an extra and a text
let peers = () => [];

const compact = (list) => {
  const bytes = Buffer.alloc(list.length * 6);
  list.forEach(([ip, port], n) => {
    ip.split(".").forEach((part, i) => bytes.writeUInt8(Number(part), n * 6 + i));
    bytes.writeUInt16BE(port, n * 6 + 4);
  });
  return Buffer.concat([Buffer.from(`d8:intervali60e5:peers${bytes.length}:`), bytes, Buffer.from("e")]);
};

before(async () => {
  if (!ready) return;
  home = await mkdtemp(join(tmpdir(), "harbor-seed-"));
  const show = join(home, "Show S01");
  await mkdir(join(show, "Extras"), { recursive: true });
  const film = (seconds, path, hz) =>
    run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=640x360:rate=24:duration=${seconds}`, "-f", "lavfi", "-i", `sine=${hz}:duration=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "2M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "ac3", path]);
  await film(30, join(show, "Show.S01E01.mkv"), 440);
  await film(40, join(show, "Show.S01E02.mkv"), 880);
  await film(60, join(show, "Extras", "Show S01E02 trailer.mkv"), 220);
  await writeFile(join(show, "read me.txt"), "hello");
  tracker = http.createServer((_, response) => response.end(compact(peers())));
  tracker.hits = 0;
  tracker.on("request", () => (tracker.hits += 1));
  tracker.listen(0, "127.0.0.1");
  await once(tracker, "listening");
  seeder = new WebTorrent({ utp: false, lsd: false, dht: false, natUpnp: false, natPmp: false, tracker: false });
  batch = await new Promise((resolve) => seeder.seed(show, { name: "Show S01", pieceLength: 65_536, announceList: [[`http://127.0.0.1:${tracker.address().port}/announce`]] }, resolve));
  peers = () => [["127.0.0.1", seeder.torrentPort]];
});
after(async () => {
  if (!ready) return;
  await new Promise((resolve) => seeder.destroy(resolve));
  tracker.close();
  tracker.closeAllConnections();
  await rm(home, { recursive: true, force: true });
});

const LOOP = { HARBOR_TEST_TORRENT_LOOPBACK: "1" };
const post = (s, path, body) => s.call(path, { method: "POST", body });
const asFile = () => Buffer.from(batch.torrentFile).toString("base64");

test("the right file of a batch is chosen", () => {
  const files = ["Show/Show.S01E01.1080p.mkv", "Show/Show.S01E02-E03.mkv", "Show/Sample/show s01e01 sample.mkv", "Show/info.nfo"].map((path, idx) => ({ idx, path, name: path.split("/").at(-1), length: 1000 - idx }));
  assert.equal(pickFile(files, { season: 1, episode: 1 }), 0);
  assert.equal(pickFile(files, { season: 1, episode: 3 }), 1);
  assert.equal(pickFile(files, { season: 2, episode: 1 }), -1);
  assert.equal(pickFile(files, { filename: "show.s01e02-e03.MKV" }), 1);
  assert.equal(pickFile(files, { idx: 2, episode: 1 }), 2);
  assert.equal(pickFile(files, { idx: 3 }), 0, "a text file is never played");
  assert.equal(pickFile([files[3]]), -1);
  const said = (name) => readEpisode(name);
  assert.deepEqual(said("[Group] Some Show - 07 [1080p][ABCD1234].mkv"), { season: null, from: 7, to: 7 });
  assert.deepEqual(said("[Group] Some Show 2 - 11v2 (BD 1080p x265).mkv"), { season: null, from: 11, to: 11 });
  assert.deepEqual(said("Season 2/Episode 04 - A Title.mkv"), { season: 2, from: 4, to: 4 });
  assert.deepEqual(said("Show.1x09.720p.mkv"), { season: 1, from: 9, to: 9 });
  assert.deepEqual(said("Show.S02E05.1080p.WEB.x264.mkv"), { season: 2, from: 5, to: 5 });
  assert.equal(said("Some Film 2019 1080p.mkv"), null);
});

test("names of torrents and lists of trackers are read strictly", () => {
  assert.equal(readHash("08ADA5A7A6183AAE1E09D831DF6748D566095A10"), "08ada5a7a6183aae1e09d831df6748d566095a10");
  assert.equal(readHash("BCW2LJ5GDA5K4HQJ3AY56Z2I2VTASWQQ"), "08ada5a7a6183aae1e09d831df6748d566095a10");
  for (const bad of ["../../etc/passwd", "08ada5", null, "0".repeat(41)]) assert.equal(readHash(bad), null);
  assert.deepEqual(readTrackers(["tracker:udp://a.example:1/announce", "dht:08ada5", "file:///etc/passwd", "udp://a.example:1/announce"]), ["udp://a.example:1/announce"]);
});

test("an episode out of a batch plays, with a jump, from other people's pieces", needs, async (t) => {
  const s = await serve(t, { env: LOOP });
  for (const path of ["/api/torrents"]) assert.equal((await s.call(path, { cookie: "" })).status, 401);
  await s.enter();
  assert.equal((await s.call("/api/state")).json.can.torrents, true);
  const none = await post(s, "/api/torrents/add", { torrentFile: asFile(), season: 1, episode: 9 });
  assert.equal(none.status, 409);
  const { status, json } = await post(s, "/api/torrents/add", { torrentFile: asFile(), season: 1, episode: 2 });
  assert.equal(status, 200, json.error);
  assert.equal(json.files[json.idx].name, "Show.S01E02.mkv");
  assert.equal(json.url, `torrent://${batch.infoHash}/${json.idx}`);
  const video = await post(s, "/api/media", { url: json.url });
  assert.equal(video.json?.kind, "hls", video.json?.error);
  assert.ok(Math.abs(video.json.duration - 40) < 0.5);
  assert.equal(video.json.video.converted, false, "the picture is copied, so the index at the end was found");
  const base = video.json.src.replace("master.m3u8", "");
  const count = (await (await s.call(`${base}v.m3u8`, { raw: true })).text()).match(/\.ts/g).length;
  for (const n of [count - 1, 0]) {
    const bytes = Buffer.from(await (await s.call(`${base}v${n}.ts`, { raw: true })).arrayBuffer());
    assert.equal(bytes[0], 0x47);
  }
  const stats = (await post(s, "/api/torrents/stats", { hash: json.info_hash, idx: json.idx })).json;
  assert.equal(stats.state, "live");
  assert.ok(stats.streamProgress > 0 && stats.streamLen === json.files[json.idx].length);
  const list = (await s.call("/api/torrents")).json;
  assert.equal(list.items[0].name, "Show S01");
  assert.ok(list.usedBytes > 0);
  // An add-on's own code can't ask for what the server has itself.
  assert.equal((await post(s, "/api/media", { url: json.url, addon: true })).status, 404);

  // Only numbered pieces and two lists are on the disk, and only in the folder of torrents.
  const files = await readdir(join(s.data, "files", "torrents", json.info_hash));
  assert.ok(files.every((name) => /^(\d+\.p|about\.json|meta\.torrent)$/.test(name)), files.join());
  assert.equal((await post(s, "/api/torrents/remove", { hash: json.info_hash })).status, 200);
  assert.deepEqual(await readdir(join(s.data, "files", "torrents")), []);
});

test("the bytes are the right ones, pieces survive a restart, and pausing stops them", needs, async (t) => {
  const data = await folder(t);
  const one = await serve(t, { env: LOOP, data });
  await one.enter();
  const { json } = await post(one, "/api/torrents/add", { torrentFile: asFile(), filename: "Show.S01E01.mkv" });
  const real = await readFile(join(home, "Show S01", "Show.S01E01.mkv"));
  const way = one.app.torrents.source(json.url);
  assert.deepEqual(await way.read(1000, 200_000), real.subarray(1000, 201_000));
  assert.deepEqual(await way.read(real.length - 5000, 9000), real.subarray(-5000));
  await one.close();
  const kept = peers;
  peers = () => [];
  t.after(() => (peers = kept));
  const two = await serve(t, { env: { ...LOOP, HARBOR_TEST_TORRENT_WAIT: "1500" }, data });
  await two.enter();
  const again = two.app.torrents.source(json.url);
  assert.deepEqual(await again.read(1000, 100_000), real.subarray(1000, 101_000), "without anybody else");
  const missing = Math.floor(real.length / 2);
  await assert.rejects(again.read(missing, 10), "nobody has it");
  assert.equal((await post(two, "/api/torrents/pause", { hash: json.info_hash })).status, 200);
  assert.equal((await two.call("/api/torrents")).json.items[0].state, "paused");
  assert.equal((await post(two, "/api/torrents/resume", { hash: json.info_hash })).status, 200);
});

test("the space limit holds while a longer file is read", needs, async (t) => {
  const most = 2_000_000;
  const s = await serve(t, { env: { ...LOOP, HARBOR_TEST_TORRENT_BYTES: String(most) } });
  await s.enter();
  const { json } = await post(s, "/api/torrents/add", { torrentFile: asFile(), season: 1, episode: 2 });
  const real = await readFile(join(home, "Show S01", "Show.S01E02.mkv"));
  assert.ok(real.length > most * 2);
  const way = s.app.torrents.source(json.url);
  let highest = 0;
  for (let at = 0; at < real.length; at += 400_000) {
    assert.deepEqual(await way.read(at, 400_000), real.subarray(at, at + 400_000));
    highest = Math.max(highest, (await s.call("/api/torrents")).json.usedBytes);
  }
  assert.ok(highest <= most, `${highest}`);
  assert.deepEqual(await way.read(0, 100_000), real.subarray(0, 100_000), "a piece that was thrown away comes again");
});

test("a torrent never reaches an address at home", needs, async (t) => {
  const hits = [];
  const other = await site(t, (request, response) => {
    hits.push(request.url);
    response.end("x");
  });
  const lan = Object.values(networkInterfaces()).flat().find((n) => n.family === "IPv4" && !n.internal)?.address;
  const listener = net.createServer((socket) => {
    hits.push("a connection");
    socket.destroy();
  });
  listener.listen(0, "0.0.0.0");
  await once(listener, "listening");
  t.after(() => listener.close());
  const { port } = listener.address();
  const kept = peers;
  peers = () => [["127.0.0.1", port], ...(lan ? [[lan, port]] : [])];
  t.after(() => (peers = kept));
  const seen = tracker.hits;

  // Not even the tracker on this computer is asked, and neither is a website the torrent names.
  const bad = await new Promise((resolve) =>
    seeder.seed(Buffer.alloc(300_000, 1), { name: "x.mkv", announceList: [[`http://127.0.0.1:${tracker.address().port}/announce`], [`http://localhost:${tracker.address().port}/announce`], [`udp://127.0.0.1:${port}`]], urlList: [`${other.url}/seed`, `http://localhost:${other.port}/seed`] }, resolve),
  );
  const s = await serve(t, { env: { HARBOR_TEST_TORRENT_WAIT: "3000" } });
  await s.enter();
  const { json, status } = await post(s, "/api/torrents/add", { torrentFile: Buffer.from(bad.torrentFile).toString("base64") });
  assert.equal(status, 200, json.error);
  await assert.rejects(s.app.torrents.source(json.url).read(0, 100));
  assert.equal(tracker.hits, seen);
  assert.deepEqual(hits, []);
  // The address of a .torrent file follows the same rules as every other address.
  assert.equal((await post(s, "/api/torrents/add", { torrentUrl: `${other.url}/a.torrent` })).status, 502);
  assert.deepEqual(hits, []);

  // With a tracker that answers, a peer in the same house is still not called.
  if (!lan) return;
  peers = () => [[lan, port]];
  const two = await serve(t, { env: { ...LOOP, HARBOR_TEST_TORRENT_WAIT: "3000" } });
  await two.enter();
  const added = await post(two, "/api/torrents/add", { torrentFile: asFile() });
  await assert.rejects(two.app.torrents.source(added.json.url).read(0, 100));
  assert.ok(tracker.hits > seen);
  assert.deepEqual(hits, []);
});

test("the engine is locked in its folder", needs, async (t) => {
  const s = await serve(t, { env: LOOP });
  await s.enter();
  await post(s, "/api/torrents/add", { torrentFile: asFile() });
  if (process.platform === "win32") return;
  const { stdout: line } = await run("ps", ["-ww", "-o", "args=", "-p", String(s.app.torrents.pid)]);
  assert.match(line, /--permission/);
  assert.equal(line.match(/--allow-fs-write=/g).length, 1);
  assert.doesNotMatch(line, /allow-child-process|allow-worker|allow-addons/);
});

test("a torrent nobody watches is left, and the pieces stay", needs, async (t) => {
  const s = await serve(t, { env: { ...LOOP, HARBOR_TEST_TORRENT_IDLE: "400" } });
  await s.enter();
  const { json } = await post(s, "/api/torrents/add", { torrentFile: asFile() });
  await s.app.torrents.source(json.url).read(0, 1000);
  let item;
  for (let n = 0; n < 40 && item?.state !== "stored"; n += 1) {
    await wait(200);
    [item] = (await s.call("/api/torrents")).json.items;
  }
  assert.equal(item.state, "stored");
  assert.equal(item.peers, 0);
  assert.ok(item.downloaded > 0);
});

test("torrents can be switched off", async (t) => {
  const s = await serve(t, { env: { HARBOR_TORRENTS: "0" } });
  await s.enter();
  assert.equal((await s.call("/api/state")).json.can.torrents, false);
  const list = (await s.call("/api/torrents")).json;
  assert.equal(list.on, false);
  assert.match(list.reason, /HARBOR_TORRENTS/);
  assert.equal((await post(s, "/api/torrents/add", { infoHash: "0".repeat(40) })).status, 503);
  assert.equal((await post(s, "/api/media", { url: `torrent://${"0".repeat(40)}/0` })).status, 503);
  assert.equal((await post(s, "/api/torrents/add", { infoHash: "nonsense" })).status, 400);
});

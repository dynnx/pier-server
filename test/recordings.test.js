import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { bestOf } from "../src/recordings/capture.js";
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
let pieces;

before(async () => {
  if (!ready) return;
  home = await mkdtemp(join(tmpdir(), "harbor-live-"));
  // Ten pieces of two seconds, locked with a key like many channels.
  await writeFile(join(home, "key.bin"), createHash("md5").update("k").digest());
  await writeFile(join(home, "key.txt"), `key.bin\n${join(home, "key.bin")}\n`);
  await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=20", "-f", "lavfi", "-i", "sine=440:duration=20", "-c:v", "libx264", "-preset", "ultrafast", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "hls", "-hls_time", "2", "-hls_list_size", "0", "-hls_key_info_file", join(home, "key.txt"), join(home, "list.m3u8")]);
  pieces = (await readdir(home)).filter((n) => n.endsWith(".ts")).length;
});
after(() => home && rm(home, { recursive: true, force: true }));

/** A channel that is sent at the speed of real time: /live.ts. Every viewer gets a stream of his own. */
async function channel(t, log = []) {
  const children = new Set();
  t.after(() => children.forEach((c) => c.kill("SIGKILL")));
  const at = Date.now();
  const other = await site(t, async (request, response) => {
    const { pathname } = new URL(request.url, "http://x");
    log.push({ path: pathname, headers: request.headers });
    if (pathname === "/live.ts" || pathname === "/short.ts") {
      const child = spawn("ffmpeg", ["-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24", "-f", "lavfi", "-i", "sine=440", ...(pathname === "/short.ts" ? ["-t", "2"] : []), "-c:v", "libx264", "-preset", "ultrafast", "-g", "24", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "mpegts", "pipe:1"], { stdio: ["ignore", "pipe", "ignore"] });
      children.add(child);
      response.once("close", () => child.kill("SIGKILL"));
      response.writeHead(200, { "content-type": "video/mp2t" });
      return child.stdout.pipe(response);
    }
    if (pathname === "/page") return response.writeHead(200, { "content-type": "text/html" }).end("<html>no</html>");
    if (pathname === "/master.m3u8")
      return response.end('#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="x",URI="/subs.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=64x36\n/low.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=900,RESOLUTION=320x180,SUBTITLES="s"\n/window.m3u8\n');
    if (pathname === "/window.m3u8") {
      // A window of three pieces that moves on, and an unquoted address that leads nowhere good.
      const first = Math.min(Math.floor((Date.now() - at) / 2000), pieces - 3);
      const list = Array.from({ length: 3 }, (_, n) => `#EXTINF:2.0,\nlist${first + n}.ts`);
      return response.end(`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${first}\n#EXT-X-KEY:METHOD=AES-128,URI=key.bin\n${list.join("\n")}\n`);
    }
    if (pathname === "/trap.m3u8") return response.end("#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\nhttp://192.168.77.77:9/a.ts\n#EXTINF:2.0,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n");
    const file = /^\/(list\d+\.ts|list\.m3u8|key\.bin)$/.exec(pathname);
    if (file) return response.end(await readFile(join(home, file[1])));
    response.writeHead(404).end();
  });
  return { ...other, env: { HARBOR_ALLOW_HOSTS: `127.0.0.1:${other.port}` } };
}

const post = (s, path, body) => s.call(`/api/recordings/${path}`, { method: "POST", body });
const list = async (s) => (await s.call("/api/recordings")).json;
async function until(s, good, seconds = 30) {
  for (const ends = Date.now() + seconds * 1000; ; await wait(150)) {
    const now = await list(s);
    if (good(now)) return now;
    if (Date.now() > ends) assert.fail(JSON.stringify(now, null, 1));
  }
}
async function look(s, id) {
  const bytes = Buffer.from(await (await s.call(`/files/recordings/${id}/file?download=1`, { raw: true })).arrayBuffer());
  const path = join(home, `${id}.out`);
  await writeFile(path, bytes);
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name:format=duration", "-of", "json", path]);
  const info = JSON.parse(stdout);
  return { codecs: info.streams.map((x) => x.codec_name).sort(), seconds: Number(info.format.duration) };
}

test("only the best picture of a playlist is recorded, with its own sound", () => {
  const text = bestOf('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="en",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="b",NAME="en",URI="b.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=5,AVERAGE-BANDWIDTH=9,RESOLUTION=640x360,AUDIO="b"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3,RESOLUTION=1920x1080,AUDIO="a",SUBTITLES="s"\nhigh.m3u8\n');
  assert.match(text, /high\.m3u8/);
  assert.match(text, /URI="en\.m3u8"/);
  assert.doesNotMatch(text, /low|b\.m3u8|SUBTITLES/);
  assert.equal(bestOf("#EXTM3U\n#EXTINF:2,\na.ts\n"), "#EXTM3U\n#EXTINF:2,\na.ts\n");
});

test("a channel is recorded, stopped, played with seeking, downloaded and deleted", needs, async (t) => {
  const log = [];
  const live = await channel(t, log);
  const s = await serve(t, { env: live.env });
  assert.equal((await s.call("/api/recordings")).status, 401);
  await s.enter();
  assert.equal((await post(s, "start", { url: "/media/abc", channelName: "x", durationSec: 5 })).status, 400);
  const { json: { id } } = await post(s, "start", { url: `${live.url}/live.ts`, headers: { Authorization: "Basic abc" }, channelName: "News / One", programTitle: "Evening", durationSec: 0, poster: "http://x/y.png" });
  const now = await until(s, (l) => l.sessions[0]?.bytesWritten > 100_000 && l.sessions[0].elapsedSec >= 4);
  assert.equal(now.sessions[0].state, "recording");
  assert.match(now.sessions[0].outputPath, /^News One - Evening - \d{4}-\d\d-\d\d \d\d-\d\d\.ts$/);
  assert.equal(log[0].headers.authorization, "Basic abc");
  assert.match(log[0].headers["user-agent"], /VLC/);
  assert.equal(log.length, 1, "one connection to the channel");
  // What is there so far can be watched already.
  assert.equal((await s.call("/api/media", { method: "POST", body: { url: `recording://${id}` } })).json.kind, "hls");
  assert.equal((await post(s, "stop", { id })).status, 200);
  const { finished, sessions, usedBytes } = await list(s);
  assert.deepEqual(sessions, []);
  const [file] = finished;
  assert.equal(file.title, "Evening");
  assert.equal(file.channel, "News / One");
  assert.equal(file.note, null);
  assert.equal(usedBytes, file.bytes);
  assert.ok(file.seconds >= 3);
  const inside = await look(s, id);
  assert.deepEqual(inside.codecs, ["aac", "h264"]);
  const video = (await s.call("/api/media", { method: "POST", body: { url: file.url } })).json;
  assert.equal(video.kind, "hls");
  assert.equal(video.video.converted, false, "the copy with an index can be cut without converting");
  const part = await s.call(video.src.replace("master.m3u8", "v0.ts"), { raw: true });
  assert.equal(Buffer.from(await part.arrayBuffer())[0], 0x47);
  assert.equal((await s.call(`/files/recordings/${id}/file`, { cookie: "" })).status, 401);
  assert.equal((await post(s, "remove", { id })).status, 200);
  assert.deepEqual((await list(s)).finished, []);
  assert.deepEqual(await readdir(join(s.data, "files", "recordings")), []);
});

test("a locked playlist with a moving window is recorded, and nothing it names at home is opened", needs, async (t) => {
  const log = [];
  const live = await channel(t, log);
  const s = await serve(t, { env: live.env });
  await s.enter();
  const { json: { id } } = await post(s, "start", { url: `${live.url}/master.m3u8`, channelName: "Two", durationSec: 9 });
  const { finished: [file] } = await until(s, (l) => l.finished.length === 1, 40);
  assert.equal(file.id, id);
  const inside = await look(s, id);
  assert.deepEqual(inside.codecs, ["aac", "h264"]);
  assert.ok(inside.seconds > 5, `${inside.seconds}`);
  assert.ok(log.some((l) => l.path === "/key.bin"));
  assert.ok(!log.some((l) => l.path === "/low.m3u8" || l.path === "/subs.m3u8"));
  const { json } = await post(s, "start", { url: `${live.url}/trap.m3u8`, channelName: "Trap", durationSec: 3 });
  const { sessions } = await until(s, (l) => l.sessions[0]?.state === "error", 30);
  assert.equal(sessions[0].id, json.id);
  assert.equal((await post(s, "remove", { id: json.id })).status, 200);
  assert.deepEqual((await list(s)).sessions, []);
});

test("a dropped line is picked up again in the same recording", needs, async (t) => {
  const log = [];
  const live = await channel(t, log);
  const s = await serve(t, { env: live.env });
  await s.enter();
  const { json: { id } } = await post(s, "start", { url: `${live.url}/short.ts`, channelName: "Short", durationSec: 9 });
  await until(s, (l) => l.finished.length === 1);
  assert.ok(log.length >= 2);
  const inside = await look(s, id);
  assert.ok(inside.seconds > 3.5 && inside.seconds < 11.5, `${inside.seconds}`);
});

test("a plan records at its time, survives a restart, and goes on in the same file", needs, async (t) => {
  const live = await channel(t);
  const data = await folder(t);
  const one = await serve(t, { env: live.env, data });
  await one.enter();
  const now = Date.now();
  const plan = { url: `${live.url}/live.ts`, headers: { Cookie: "secret-of-mine" }, channelName: "One", channelId: "c1", programTitle: "Match", padBeforeMin: 0, padAfterMin: 0 };
  assert.equal((await post(one, "plan", { ...plan, startsAtMs: now - 9000, endsAtMs: now - 5000 })).status, 400);
  const first = (await post(one, "plan", { ...plan, startsAtMs: now + 1500, endsAtMs: now + 16_000 })).json;
  assert.equal(first.warning, null);
  assert.equal((await post(one, "plan", { ...plan, startsAtMs: now + 1500, endsAtMs: now + 16_000 })).json.id, first.id, "not twice");
  const later = (await post(one, "plan", { ...plan, programTitle: "Other", startsAtMs: now + 3_600_000, endsAtMs: now + 7_200_000 })).json;
  assert.ok(!(await readFile(join(data, "recordings.bin"))).includes("secret-of-mine"));
  await until(one, (l) => l.planned[0].state === "recording" && l.sessions[0]?.bytesWritten > 50_000);
  await one.close();
  const size = (await stat(join(data, "files", "recordings", `${first.id}.ts`))).size;
  assert.ok(size > 50_000);

  const two = await serve(t, { env: live.env, data });
  await two.enter();
  const back = await list(two);
  assert.deepEqual(back.planned.map((p) => [p.id, p.state]), [[first.id, "recording"], [later.id, "waiting"]]);
  assert.ok(back.sessions[0].bytesWritten >= size - 188);
  const { finished, planned } = await until(two, (l) => l.finished.length === 1);
  assert.equal(finished[0].title, "Match");
  assert.deepEqual(planned.map((p) => p.id), [later.id]);
  const inside = await look(two, first.id);
  assert.ok(inside.seconds > 7 && inside.seconds < 16, `${inside.seconds}`);
  assert.equal((await post(two, "unplan", { id: later.id })).status, 200);
  assert.deepEqual((await list(two)).planned, []);
});

test("limits: how many at once, a channel that is no channel, and a missed plan", needs, async (t) => {
  const live = await channel(t);
  const data = await folder(t);
  const s = await serve(t, { env: { ...live.env, HARBOR_RECORDINGS_PARALLEL: "1" }, data });
  await s.enter();
  const { json: { id } } = await post(s, "start", { url: `${live.url}/live.ts`, channelName: "One", durationSec: 60 });
  const second = await post(s, "start", { url: `${live.url}/live.ts`, channelName: "Two", durationSec: 60 });
  assert.equal(second.status, 409);
  const now = Date.now();
  await post(s, "plan", { url: `${live.url}/live.ts`, channelName: "Two", startsAtMs: now - 1000, endsAtMs: now + 2000, padBeforeMin: 0, padAfterMin: 0 });
  assert.match((await until(s, (l) => l.planned[0].note)).planned[0].note, /another recording/);
  const { planned } = await until(s, (l) => l.planned[0].state === "missed");
  assert.equal((await post(s, "unplan", { id: planned[0].id })).status, 200);
  await until(s, (l) => l.sessions[0]?.bytesWritten > 0);
  await post(s, "stop", { id });
  await post(s, "start", { url: `${live.url}/page`, channelName: "Page", durationSec: 3 });
  const { sessions } = await until(s, (l) => l.sessions[0]?.state === "error");
  assert.match(sessions[0].error, /web page/);
});

test("the recorder can be switched off", async (t) => {
  const s = await serve(t, { env: { HARBOR_RECORDINGS: "0" } });
  await s.enter();
  assert.equal((await s.call("/api/state")).json.can.recordings, false);
  assert.match((await list(s)).reason, /HARBOR_RECORDINGS/);
  assert.equal((await post(s, "start", { url: "http://example.com/a", channelName: "x", durationSec: 5 })).status, 503);
  assert.equal((await post(s, "other", {})).status, 404);
});

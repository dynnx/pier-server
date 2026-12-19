// Copies a live channel into one .ts file. ffmpeg only ever talks to the small web server below,
// on this computer, and that one opens the real addresses with the server's own address rules.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import http from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { FORMATS, start as run } from "../ffmpeg.js";
import { isPlaylist, rewritePlaylist } from "../playlist.js";
import { createSource } from "../relay.js";
import { drain } from "../upstream.js";

const MAX_PLAYLIST = 16 * 1024 * 1024;
const SILENT_MS = 45_000;
const GIVE_UP_MS = 120_000;

/** Only the best picture of a playlist with many, with the sound that belongs to it. */
export function bestOf(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const variants = [];
  lines.forEach((line, n) => {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) return;
    const address = lines.slice(n + 1).find((l) => l && !l.startsWith("#"));
    const height = Number(/RESOLUTION=\d+x(\d+)/i.exec(line)?.[1] ?? 0);
    const rate = Number(/(?:^|[,:])BANDWIDTH=(\d+)/i.exec(line)?.[1] ?? 0);
    if (address) variants.push({ line, address, height, rate });
  });
  if (!variants.length) return text;
  const best = variants.reduce((a, b) => (b.height - a.height || b.rate - a.rate) > 0 ? b : a);
  const group = /AUDIO="([^"]*)"/i.exec(best.line)?.[1];
  const sound = group === undefined ? [] : lines.filter((l) => /^#EXT-X-MEDIA:/.test(l) && /TYPE=AUDIO/i.test(l) && l.includes(`GROUP-ID="${group}"`));
  const keys = lines.filter((l) => l.startsWith("#EXT-X-SESSION-KEY"));
  return ["#EXTM3U", ...keys, ...sound, best.line.replace(/,?(SUBTITLES|CLOSED-CAPTIONS|VIDEO)=("[^"]*"|NONE)/gi, ""), best.address, ""].join("\n");
}

/** ffmpeg also reads addresses without quotes, so those get quotes and are rewritten like the others. */
const quoted = (text) => text.replace(/\bURI=(?!")([^,\r\n]*)/g, 'URI="$1"');

export async function createCapture({ ffmpeg, log = console, silent = SILENT_MS, giveUp = GIVE_UP_MS }) {
  const jobs = new Map();
  let picky = null;

  /** Newer versions refuse pieces without a known ending unless they are told not to. */
  async function hlsOptions() {
    picky ??= new Promise((resolve) => {
      const child = run(ffmpeg, ["-hide_banner", "-h", "demuxer=hls"], { stdio: ["ignore", "pipe", "ignore"] });
      let text = "";
      child.stdout.on("data", (chunk) => (text += chunk));
      child.once("error", () => resolve([]));
      child.once("close", () => resolve(text.includes("extension_picky") ? ["-extension_picky", "0"] : []));
    });
    return ["-allowed_extensions", "ALL", ...(await picky)];
  }

  async function serve(request, response) {
    // ffmpeg is told to use this server as its proxy too, so every address it finds lands here, and
    // the ones that are not from here are refused.
    const url = new URL(request.url, `http://127.0.0.1:${port}`);
    const [, name, signature, packed] = url.pathname.split("/");
    const job = jobs.get(name);
    if (!job || url.host !== `127.0.0.1:${port}` || request.method !== "GET") return response.writeHead(404).end();
    let address = job.url;
    if (signature) {
      address = Buffer.from(packed ?? "", "base64url").toString("utf8");
      const want = Buffer.from(job.sign(address));
      const got = Buffer.from(signature);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return response.writeHead(404).end();
    }
    const stop = new AbortController();
    response.once("close", () => stop.abort());
    const range = /^bytes=\d+-\d*$/.test(request.headers.range ?? "") && request.headers.range !== "bytes=0-" ? request.headers.range : undefined;
    // The look at the start was not for nothing: many channels allow one connection.
    const held = signature || range ? null : job.held;
    if (held) job.held = null;
    let answer = held?.answer;
    try {
      answer ??= signature
        ? await job.way.open(address, { headers: { ...job.source.headersFor(address), ...(range ? { range } : {}) }, given: true, raw: true, signal: stop.signal })
        : await job.source.open(range, stop.signal);
    } catch (error) {
      if (!stop.signal.aborted) job.trouble = error.code === "EBLOCKED" ? error.message : "The channel did not answer.";
      return response.headersSent ? response.destroy() : response.writeHead(502).end();
    }
    if (answer.status >= 400) {
      job.trouble = `The channel answered with an error (${answer.status}).`;
      answer.close();
      return response.writeHead(answer.status).end();
    }
    response.once("close", () => answer.close());
    const iterator = held?.iterator ?? answer.stream[Symbol.asyncIterator]();
    const first = held?.first ?? (await iterator.next()).value ?? Buffer.alloc(0);
    if (isPlaylist(first.subarray(0, 64).toString("utf8"))) {
      const rest = await drain({ stream: { [Symbol.asyncIterator]: () => iterator }, close: answer.close }, MAX_PLAYLIST);
      const text = quoted(bestOf(Buffer.concat([first, rest]).toString("utf8")));
      if (/^#EXT-X-ENDLIST/m.test(text)) job.ends = true;
      const link = (to) => `http://127.0.0.1:${port}/${name}/${job.sign(to)}/${Buffer.from(to).toString("base64url")}`;
      return response.writeHead(200, { "content-type": "application/vnd.apple.mpegurl" }).end(rewritePlaylist(text, answer.url, link));
    }
    if (!signature && /^\s*(<!doctype|<html|\{)/i.test(first.subarray(0, 64).toString("utf8"))) {
      job.trouble = "That address sent a web page, not a channel.";
      answer.close();
      return response.writeHead(502).end();
    }
    const length = answer.headers["content-length"];
    if (!signature && length && answer.status === 200) job.ends = true;
    response.writeHead(answer.status, {
      "content-type": "application/octet-stream",
      ...(length ? { "content-length": length } : {}),
      ...(answer.headers["content-range"] ? { "content-range": answer.headers["content-range"], "accept-ranges": "bytes" } : {}),
    });
    response.write(first);
    for (;;) {
      const { value, done } = await iterator.next();
      if (done || stop.signal.aborted) break;
      if (!response.write(value)) await once(response, "drain", { signal: stop.signal });
    }
    response.end();
  }

  const server = http.createServer((request, response) => serve(request, response).catch(() => response.destroy()));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  /**
   * Records until `stop()` or until the channel ends, and starts again when the line drops.
   * `seconds` is what the file has already, after a restart of the server. `grew(bytes, seconds)`
   * is told of everything that was written; when it throws, the recording ends with that message.
   * `done` gives { seconds, error, lost }: lost is how long nothing came, in milliseconds.
   */
  function start({ way, url, headers, path, seconds = 0, grew }) {
    const name = randomBytes(24).toString("hex");
    const secret = randomBytes(32);
    const job = {
      url,
      way,
      source: createSource(way, url, { "user-agent": "VLC/3.0.20 LibVLC/3.0.20", ...headers }),
      sign: (address) => createHmac("sha256", secret).update(address).digest("base64url").slice(0, 22),
      trouble: "",
      ends: false,
    };
    jobs.set(name, job);
    const stopping = new AbortController();
    const file = createWriteStream(path, { flags: "a", mode: 0o600 });
    let child = null;
    let failed = "";
    let lost = 0;
    let last = Date.now();
    let got = false;
    file.on("error", (error) => {
      failed ||= error.code === "ENOSPC" ? "The disk of the server is full." : "The recording could not be written.";
      stop();
    });

    function stop() {
      stopping.abort();
      const mine = child;
      if (!mine) return;
      mine.stdin.write("q", () => {});
      setTimeout(() => mine.kill("SIGKILL"), 4000).unref();
    }

    async function once_() {
      const from = seconds;
      child = run(
        ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-progress", "pipe:3", "-nostats",
          "-protocol_whitelist", "http,tcp,crypto,data", "-format_whitelist", `${FORMATS},hls,webvtt`,
          ...(job.playlist ? await hlsOptions() : []),
          "-fflags", "+genpts+discardcorrupt", "-rw_timeout", String(silent * 1000),
          "-i", `http://127.0.0.1:${port}/${name}`,
          "-map", "0:v:0?", "-map", "0:a?", "-c", "copy", "-dn", "-sn",
          "-output_ts_offset", from.toFixed(3), "-muxdelay", "0", "-muxpreload", "0", "-mpegts_flags", "+resend_headers",
          "-f", "mpegts", "pipe:1",
        ],
        { stdio: ["pipe", "pipe", "pipe", "pipe"], env: { ...process.env, http_proxy: `http://127.0.0.1:${port}`, no_proxy: "", NO_PROXY: "" } },
      );
      const mine = child;
      if (stopping.signal.aborted) stop();
      mine.stdin.on("error", () => {});
      let said = "";
      mine.stderr.on("data", (chunk) => (said = (said + chunk).slice(-2000)));
      mine.stdio[3].on("data", (chunk) => {
        const at = [...chunk.toString().matchAll(/out_time_us=(\d+)/g)].at(-1);
        if (at) seconds = Math.max(seconds, from + Number(at[1]) / 1e6);
      });
      const quiet = setInterval(() => {
        if (Date.now() - last > silent) mine.kill("SIGKILL");
      }, Math.min(1000, silent));
      const closed = new Promise((resolve) => {
        mine.once("error", () => resolve(-1));
        mine.once("close", resolve);
      });
      try {
        for await (const chunk of mine.stdout) {
          lost += Math.max(0, Date.now() - last - 15_000);
          last = Date.now();
          got = true;
          if (!file.write(chunk)) await once(file, "drain");
          try {
            grew(chunk.length, seconds);
          } catch (error) {
            if (!failed) stop();
            failed ||= error.message;
          }
        }
      } catch {
        // The stream was cut. What happens next is decided below.
      }
      const code = await closed;
      clearInterval(quiet);
      child = null;
      if (code && said && !stopping.signal.aborted) log.warn(`Recording: ${said.trim().split("\n").at(-1).replaceAll(`http://127.0.0.1:${port}/${name}`, "(channel)").slice(0, 300)}`);
      return code;
    }

    const done = (async () => {
      let pause = 500;
      // Is it a playlist? Only then ffmpeg knows the options for playlists.
      while (!stopping.signal.aborted && !failed) {
        const look = await job.source.open(undefined, stopping.signal).catch((error) => ((job.trouble = error.code === "EBLOCKED" ? error.message : "The channel did not answer."), null));
        if (look) {
          const iterator = look.stream[Symbol.asyncIterator]();
          const first = (await iterator.next().catch(() => ({}))).value ?? Buffer.alloc(0);
          job.playlist = isPlaylist(first.subarray(0, 64).toString("utf8"));
          job.held = { answer: look, iterator, first };
          job.ends = false;
          const had = last;
          const code = await once_();
          job.held?.answer.close();
          job.held = null;
          if (stopping.signal.aborted || (code === 0 && job.ends)) break;
          if (last !== had) pause = 500;
        }
        if (!got && Date.now() - last > giveUp) {
          failed ||= job.trouble || "The channel did not send anything.";
          break;
        }
        await wait(pause, null, { signal: stopping.signal }).catch(() => {});
        pause = Math.min(pause * 2, 30_000);
      }
      if (got) lost += Math.max(0, Date.now() - last - 15_000);
      jobs.delete(name);
      await new Promise((resolve) => (file.closed || file.errored ? resolve() : file.end(resolve)));
      return { seconds, error: failed || (got ? "" : job.trouble || "The channel did not send anything."), lost };
    })();

    return { stop, done };
  }

  return {
    start,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Puts a finished recording into a file that knows its own length, so jumping around is quick. */
export function repack(ffmpeg, from, to) {
  return new Promise((resolve) => {
    const child = run(
      ffmpeg,
      ["-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-protocol_whitelist", "file", "-format_whitelist", "mpegts", "-fflags", "+genpts", "-i", from, "-map", "0", "-c", "copy", "-f", "matroska", to],
      { stdio: "ignore" },
    );
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
}

/** Length of a file of this server in seconds, 0 when it can't be read. */
export function lengthOf(ffprobe, path) {
  return new Promise((resolve) => {
    const child = run(ffprobe, ["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mpegts,matroska", "-show_entries", "format=start_time,duration", "-of", "json", path], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.stdout.on("data", (chunk) => (text += chunk));
    child.once("error", () => resolve(0));
    child.once("close", () => {
      clearTimeout(timer);
      try {
        const { format } = JSON.parse(text);
        resolve((Number(format.duration) || 0) + Math.max(0, Number(format.start_time) || 0));
      } catch {
        resolve(0);
      }
    });
  });
}

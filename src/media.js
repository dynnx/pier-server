// Turns "play this address" into something a browser can play: the file as it is, a live playlist
// with its addresses rewritten, or small pieces made by ffmpeg while the person watches.
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { access, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { killAll, probe, segmentRun, works } from "./ffmpeg.js";
import { makeFolder, remove } from "./files.js";
import { HttpError } from "./http.js";
import { cutsFrom, evenCuts, keyframeTimes } from "./keyframes.js";
import { createMoments } from "./moments.js";
import { isPlaylist, pieceFor, readPiece, rewritePlaylist } from "./playlist.js";
import { createGate, createRelay, createSource } from "./relay.js";
import { cleanRequestHeaders, cleanResponseHeaders, drain } from "./upstream.js";

const MAX_SESSIONS = 60;
const SESSION_IDLE_MS = 6 * 3_600_000;
const RUN_IDLE_MS = 90_000;
const AHEAD = 8; // pieces made before ffmpeg is held back
const KEEP_BEHIND = 4;
const KEEP_SOUND = 40; // small, and needed again when another audio track is chosen
const MAX_AUDIO = 12;
const MAX_SUBS = 40;
const MAX_COMMAND = 22_000; // Windows allows about 32,000 characters
const COPY_GAP = 6;
const ENCODE_GAP = 4;

export class MediaError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const TEXT_SUBS = new Set(["subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text", "hdmv_text_subtitle"]);
const clean = (text, length = 120) =>
  String(text ?? "")
    .replace(/["\r\n\0]/g, " ")
    .trim()
    .slice(0, length);

/** Goes by the bytes: many servers give videos a wrong content type. */
function kindOf(bytes) {
  const text = bytes.subarray(0, 2048).toString("utf8");
  if (isPlaylist(text)) return "playlist";
  if (bytes.length > 12 && /^(ftyp|moov|styp|mdat|free|skip|wide)$/.test(bytes.toString("latin1", 4, 8))) return "mp4";
  if (bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return "mkv";
  for (const at of [0, 4])
    if (bytes.length > at + 377 && bytes[at] === 0x47 && bytes[at + 188 + (at ? 4 : 0)] === 0x47) return "ts";
  if (text.startsWith("ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)) return "mp3";
  if (/^\s*(<!doctype|<html|<\?xml|<mpd|\{|\[)/i.test(text)) return "text";
  return "other";
}

/** Reads WebVTT made by ffmpeg. The last cue may still be half written, so it needs a blank line after it. */
export function readCues(text) {
  const cues = [];
  const time = (t) => {
    const parts = t.split(":").map(Number);
    return parts.reduce((sum, part) => sum * 60 + part, 0);
  };
  const blocks = text.replace(/\r/g, "").split("\n\n");
  blocks.pop();
  for (const block of blocks) {
    const lines = block.split("\n").filter((line, i) => line || i > 0);
    const at = lines.findIndex((line) => line.includes("-->"));
    if (at < 0) continue;
    const match = /([\d:.]+)\s+-->\s+([\d:.]+)/.exec(lines[at]);
    const body = lines.slice(at + 1).join("\n").trim();
    if (match && body) cues.push({ start: time(match[1]), end: time(match[2]), text: body });
  }
  return cues;
}

const stamp = (seconds) => new Date(Math.max(0, Math.round(seconds * 1000))).toISOString().slice(11, 23);

/** Cues as WebVTT. `head` is an extra line for the top. */
export const writeCues = (cues, head = "") =>
  `WEBVTT\n${head}\n${cues.map((cue) => `${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text.replace(/-->/g, "->").replace(/\n{2,}/g, "\n")}\n\n`).join("")}`;

/** What the browser told us it can play, as plain yes or no. */
const readCaps = (caps) => ({
  hevc: caps?.hevc === true,
  hevc10: caps?.hevc10 === true,
  h26410: caps?.h26410 === true,
});

function canCopy(video, caps) {
  const tenBit = /10/.test(video.pix_fmt ?? "") || /10/.test(video.profile ?? "");
  const plain = /^yuvj?420p(10(le|be))?$/.test(video.pix_fmt ?? "");
  if (!plain) return false;
  if (video.codec_name === "h264") return !tenBit || caps.h26410;
  if (video.codec_name === "hevc") return tenBit ? caps.hevc10 : caps.hevc;
  return false;
}

/** What this server has itself: a torrent, a recording, or something that was saved. */
const OWN = /^(torrent|recording|saved):\/\//;

/**
 * `addons` opens what an add-on's code chose: public addresses only.
 * `own` gives the source for an address of this server itself (see OWN).
 */
export async function createMedia({ config, upstream, addons = upstream, own = () => null, log = console }) {
  const temp = join(config.data, "tmp");
  await remove(temp);
  await makeFolder(temp);
  const relay = await createRelay();
  const hasFfmpeg = (await works(config.ffmpeg)) && (await works(config.ffprobe));
  const sessions = new Map();
  const runs = new Set();
  let encoder = config.encoder;

  // --- opening ---

  /** The start of a file, and its size when the other side lets us jump around in it. */
  async function look(source) {
    let first;
    try {
      first = await source.open("bytes=0-65535");
    } catch (error) {
      if (error.code === "EBLOCKED" || error instanceof HttpError) throw new MediaError(error.message, error.status);
      throw new MediaError("The video's server did not answer.");
    }
    if (first.status >= 400) {
      first.close();
      throw new MediaError(`The video's server answered with an error (${first.status}).`);
    }
    const chunks = [];
    let got = 0;
    try {
      const stop = setTimeout(() => first.close(), source.patience ?? 15_000);
      for await (const chunk of first.stream) {
        chunks.push(chunk);
        got += chunk.length;
        if (got >= 65_536) break;
      }
      clearTimeout(stop);
    } catch {
      // Whatever came is enough to look at.
    }
    first.close();
    const bytes = Buffer.concat(chunks);
    if (!bytes.length) throw new MediaError(source.silent ?? "The video's server sent nothing.");
    const total = Number(/\/(\d+)$/.exec(first.headers["content-range"] ?? "")?.[1] ?? 0);
    return { bytes, size: first.status === 206 ? total : 0 };
  }

  /**
   * `tv` is only given by the casting code, never by a browser: what the receiver plays
   * ({ file, pieces }: caps for a whole file and for pieces, webm, height) and the chosen audio and
   * subtitle track. A TV gets one stream with picture and sound together.
   */
  async function open({ url, headers, live, caps, force, addon, audio }, owner, tv = null) {
    const way = addon === true ? addons : upstream;
    const sourceOf = (address, named) => {
      if (typeof address !== "string" || address.length > 16_384) throw new MediaError("That is not a web address.", 400);
      if (OWN.test(address)) {
        const mine = addon === true ? null : own(address);
        if (!mine) throw new MediaError("That is not here.", 404);
        return mine;
      }
      try {
        return createSource(way, address, cleanRequestHeaders(named, true));
      } catch {
        throw new MediaError("That is not a web address.", 400);
      }
    };
    const source = sourceOf(url, headers);
    const sound = audio ? { source: sourceOf(audio.url, audio.headers) } : null;
    const [{ bytes, size }, heard] = await Promise.all([look(source), sound && look(sound.source)]);
    if (sound) sound.size = heard.size;
    const kind = kindOf(bytes);

    const session = {
      id: randomBytes(16).toString("hex"),
      owner,
      way,
      source,
      sound,
      secret: randomBytes(32),
      size,
      used: Date.now(),
      closed: false,
      run: null,
      ready: new Map(),
      wanted: 0,
      webm: kind === "mkv" && bytes.subarray(0, 64).includes("webm"),
      cues: [],
      tv,
    };
    const answer = await decide(session, kind, { live: live === true, caps: readCaps(caps), force: force === "convert" });
    if (sessions.size >= MAX_SESSIONS) {
      const oldest = [...sessions.values()].sort((a, b) => a.used - b.used)[0];
      await close(oldest);
    }
    sessions.set(session.id, session);
    return { id: session.id, ...answer };
  }

  async function decide(session, kind, { live, caps, force }) {
    const path = (name) => `/media/${session.id}/${name}`;
    const { sound, tv } = session;
    if (kind === "text") throw new MediaError("That address sent a web page, not a video.");
    if (sound && (!hasFfmpeg || !session.size || !sound.size))
      throw new MediaError(
        hasFfmpeg
          ? "The picture and the sound of this video are apart, and they can't be joined."
          : "The picture and the sound of this video are apart. Joining them needs ffmpeg, and it isn't installed on the server.",
      );
    // The player goes by the name, and the packed address has none.
    if (kind === "playlist") return { kind: "playlist", src: `${path(pieceFor(session.secret, session.source.url))}?list.m3u8` };
    if (kind === "ts" && (live || !session.size)) return { kind: "ts", src: path("live.ts") };
    const whole = { kind: "file", src: path("file") };
    session.type = kind === "mkv" ? "video/webm" : kind === "mp3" ? "audio/mpeg" : "video/mp4";
    if (!session.size) {
      if (kind === "mp4" || kind === "mkv" || kind === "mp3") return whole;
      throw new MediaError("This source can't be played in a browser: it doesn't let the server jump around in the file.");
    }
    if (!hasFfmpeg) {
      if (kind === "mp3") return whole;
      if (kind === "mp4") return { ...whole, note: "ffmpeg is missing on the server, so some videos won't play." };
      throw new MediaError("This video needs ffmpeg, and it isn't installed on the server.");
    }

    session.gate = createGate();
    session.route = relay.add(session.source, session.size, session.gate);
    if (sound) sound.route = relay.add(sound.source, sound.size, session.gate);
    let info;
    let heard;
    try {
      [info, heard] = await Promise.all([
        probe(config.ffprobe, session.route.address, session.source.patience && 180_000),
        sound && probe(config.ffprobe, sound.route.address),
      ]);
    } catch (error) {
      dropRoutes(session);
      throw new MediaError(error.message);
    }
    const streams = info.streams ?? [];
    const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
    const spoken = (sound ? (heard.streams ?? []) : streams).filter((s) => s.codec_type === "audio" && s.codec_name);
    let audio = spoken.slice(0, MAX_AUDIO);
    const subs = streams.filter((s) => s.codec_type === "subtitle");
    let text = subs.filter((s) => TEXT_SUBS.has(s.codec_name)).slice(0, MAX_SUBS);
    if (tv) text = text.filter((_, n) => n === tv.sub);
    const words = text.length > 0 || Boolean(tv?.cues);
    const fits = !tv || !((video?.height ?? 0) > tv.height);
    const duration = Number(info.format?.duration ?? 0);
    if (!video && !audio.length) {
      dropRoutes(session);
      throw new MediaError("There is no video in this file.");
    }

    const simple =
      !force &&
      !sound &&
      audio.length <= 1 &&
      !words &&
      audio.every((a) => ["aac", "mp3"].includes(a.codec_name)) &&
      (kind === "mp4" || (kind === "mp3" && !video && audio[0].codec_name === "mp3")) &&
      fits &&
      (!video || (canCopy(video, tv?.file ?? caps) && (video.codec_name !== "hevc" || video.codec_tag_string === "hvc1")));
    const webm =
      !force && !sound && session.webm && fits && (tv?.webm ?? true) && audio.length <= 1 && !words &&
      ["vp8", "vp9", "av1"].includes(video?.codec_name) && audio.every((a) => ["opus", "vorbis"].includes(a.codec_name));
    if (simple || webm) {
      dropRoutes(session);
      return { ...whole, duration };
    }
    if (!(duration > 0)) {
      dropRoutes(session);
      throw new MediaError("The length of this video is unknown, so it can't be converted.");
    }

    if (tv) audio = [audio[tv.audio] ?? audio.find((a) => a.disposition?.default === 1) ?? audio[0]].filter(Boolean);
    let copy = Boolean(video) && !force && fits && canCopy(video, tv?.pieces ?? caps);
    let cuts = null;
    if (copy && (kind === "mkv" || kind === "mp4")) {
      const times = await keyframeTimes(session.source.read, session.size, kind);
      if (times) cuts = cutsFrom(times, duration, COPY_GAP);
      // A cut only every half minute would make every jump slow.
      if (cuts && duration / cuts.length > 30) cuts = null;
    }
    if (!cuts) {
      copy = false;
      cuts = evenCuts(duration, video ? ENCODE_GAP : COPY_GAP);
    }
    session.duration = duration;
    session.plan = {
      video: video ? { index: video.index, copy, first: Number(video.start_time) || 0 } : null,
      audio: audio.map((a) => ({ index: a.index, channels: a.channels, input: sound ? 1 : 0 })),
      subs: text.map((s) => ({ index: s.index })),
      cuts,
      gap: ENCODE_GAP,
      joined: Boolean(tv && video),
    };
    session.audio = audio.map((a, n) => ({
      id: n,
      label: clean(a.tags?.title),
      lang: clean(a.tags?.language, 16),
      codec: clean(a.codec_name, 32),
      channels: a.channels ?? 2,
      default: a.disposition?.default === 1,
    }));
    session.cues = tv?.cues ? [{ list: tv.cues, seen: new Set() }] : text.map(() => ({ list: [], seen: new Set(), size: 0 }));
    session.folder = join(temp, session.id);
    await makeFolder(session.folder);
    return {
      kind: "hls",
      src: path("master.m3u8"),
      duration,
      video: video && {
        codec: clean(video.codec_name, 32),
        width: video.width,
        height: video.height,
        hdr: /^(smpte2084|arib-std-b67)$/.test(video.color_transfer ?? ""),
        converted: !copy,
      },
      audio: session.audio,
      subtitles: text.map((s, n) => ({
        id: n,
        label: clean(s.tags?.title),
        lang: clean(s.tags?.language, 16),
        codec: clean(s.codec_name, 32),
        forced: s.disposition?.forced === 1,
        default: s.disposition?.default === 1,
      })),
      pictureSubtitles: subs.length - text.length,
    };
  }

  function dropRoutes(session) {
    session.route?.remove();
    session.sound?.route?.remove();
  }

  // --- making pieces ---

  /** The last piece whose cut times still fit into one command. */
  function lastFor(plan, from) {
    const outputs = (plan.video ? 1 : 0) + plan.audio.length;
    const room = Math.floor((MAX_COMMAND - 400 * outputs - 60 * plan.subs.length) / outputs / 9);
    return Math.min(plan.cuts.length, from + Math.max(AHEAD * 2, Math.min(room, 600)));
  }

  async function startRun(session, from) {
    await stopRun(session);
    if (session.closed) throw new MediaError("This video was closed.", 410);
    if (runs.size >= config.maxStreams) {
      const idle = [...runs].filter((r) => Date.now() - r.session.used > 20_000).sort((a, b) => a.session.used - b.session.used)[0];
      if (!idle) throw new MediaError("The server is already converting as many videos as it can.", 503);
      await stopRun(idle.session);
    }
    const folder = join(session.folder, randomBytes(4).toString("hex"));
    const to = lastFor(session.plan, from);
    const run = { session, folder, from, to, done: from, failed: "", subs: session.plan.subs.map(() => 0) };
    runs.add(run);
    session.run = run;
    session.gate.go();
    await makeFolder(folder);
    const { child, complaint } = segmentRun({
      command: config.ffmpeg,
      address: session.route.address,
      sound: session.sound?.route.address,
      folder,
      plan: session.plan,
      from,
      to,
      encoder,
    });
    run.child = child;
    run.closed = new Promise((resolve) => {
      child.once("error", (error) => {
        run.failed ||= error.message;
        resolve();
      });
      child.once("close", (code) => {
        if (code !== 0 && !run.stopped) run.failed ||= complaint().split("\n")[0] || `ffmpeg stopped (${code})`;
        resolve();
      });
    });
    run.watcher = watch(run).catch((error) => log.warn(`Making video pieces stopped: ${error.message}`));
    return run;
  }

  const names = (plan) => plan.joined ? ["v"] : [...(plan.video ? ["v"] : []), ...plan.audio.map((_, n) => `a${n}_`)];
  const there = (path) => access(path).then(() => true, () => false);

  /** Marks a piece of every track as complete. A track that ended before the film has none. */
  async function keep(session, folder, n) {
    for (const track of names(session.plan)) {
      const path = join(folder, `${track}${n}.ts`);
      session.ready.set(`${track}${n}`, (await there(path)) ? path : null);
    }
  }

  async function watch(run) {
    const { session, folder } = run;
    const tracks = names(session.plan);
    const has = (track, n) => there(join(folder, `${track}${n}.ts`));
    let ended = false;
    run.closed.then(() => (ended = true));
    while (!run.stopped) {
      const last = ended;
      while (run.done < run.to) {
        const next = run.done + 1;
        // Complete: every track has started the next piece, the main track is far past it, or ffmpeg finished well.
        const complete =
          (last && !run.failed) ||
          (await Promise.all(tracks.map((t) => has(t, next)))).every(Boolean) ||
          (await has(tracks[0], next + 1));
        if (!complete) break;
        await keep(session, folder, run.done);
        run.done = next;
      }
      if (run.done >= run.to || last) break;
      if (run.done > session.wanted + AHEAD) session.gate.hold();
      else session.gate.go();
      if (Date.now() - session.used > RUN_IDLE_MS) break;
      await wait(120);
    }
    if (run.failed) {
      const told = run.failed.replaceAll(session.route.address, "(video)");
      log.warn(`ffmpeg: ${session.sound ? told.replaceAll(session.sound.route.address, "(sound)") : told}`);
    }
    if (!run.stopped) await finish(run);
  }

  /** Ends ffmpeg but keeps the pieces that are complete. */
  async function finish(run) {
    run.stopped = true;
    run.session.gate.go();
    run.child?.kill("SIGKILL");
    runs.delete(run);
    if (run.session.run === run) run.session.run = null;
    if (run.failed) run.session.failed = { at: run.done, message: run.failed, from: run.from };
    await run.closed;
    await readSubs(run.session, run).catch(() => {});
  }

  async function stopRun(session) {
    const run = session.run;
    if (!run) return;
    run.stopped = true;
    await finish(run);
    await run.watcher;
  }

  function tidy(session) {
    for (const [name, path] of session.ready) {
      const [, track, n] = /^(v|a\d+_)(\d+)$/.exec(name);
      const behind = track === "v" ? KEEP_BEHIND : KEEP_SOUND;
      if (n >= session.wanted - behind && n <= session.wanted + 60) continue;
      session.ready.delete(name);
      if (path) remove(path).catch(() => {});
    }
  }

  /** Gives the path of one piece, making it first when needed. */
  async function piece(session, track, n, signal) {
    const { plan } = session;
    if (!names(plan).includes(track) || !(n >= 0 && n < plan.cuts.length)) throw new MediaError("No such piece.", 404);
    let tries = 0;
    const main = track === names(plan)[0];
    if (main || n > session.wanted) session.wanted = n;
    for (;;) {
      if (session.closed) throw new MediaError("This video was closed.", 410);
      if (signal.aborted) throw new MediaError("Nobody is waiting.", 499);
      session.used = Date.now();
      const path = session.ready.get(`${track}${n}`);
      if (path !== undefined) {
        if (main) tidy(session);
        return path;
      }
      const run = session.run;
      const coming = run && n >= run.done && n <= Math.min(run.to - 1, run.done + AHEAD);
      if (!coming && !session.starting) {
        if (session.failed && n >= session.failed.from && n <= session.failed.at) {
          tries += 1;
          if (tries > 1) throw new MediaError("ffmpeg could not convert this video.");
          if (encoder !== "libx264" && !plan.video?.copy) {
            log.warn(`${encoder} did not work here. Using libx264 from now on.`);
            encoder = "libx264";
          }
          session.failed = null;
        }
        session.starting = startRun(session, n).finally(() => (session.starting = null));
      }
      if (session.starting) await session.starting;
      else await wait(60);
    }
  }

  // --- subtitles ---

  async function readSubs(session, run = session.run) {
    if (!run) return;
    await Promise.all(
      session.cues.map(async (track, n) => {
        const path = join(run.folder, `s${n}.vtt`);
        const size = (await stat(path).catch(() => null))?.size ?? 0;
        // Read once more when ffmpeg has stopped: only then is the last cue known to be whole.
        const state = `${size} ${Boolean(run.stopped)}`;
        if (!size || state === run.subs[n]) return;
        run.subs[n] = state;
        const text = await readFile(path, "utf8");
        // ffmpeg ends the file without the blank line once it is finished.
        for (const cue of readCues(run.stopped || session.tv ? `${text}\n\n` : text)) {
          const name = `${cue.start.toFixed(2)}|${cue.text}`;
          if (track.seen.has(name)) continue;
          track.seen.add(name);
          track.list.push(cue);
        }
      }),
    );
  }

  // --- answering the browser ---

  const headersFor = (type, extra = {}) => ({
    "content-type": type,
    "cache-control": "no-store",
    "content-security-policy": "sandbox; default-src 'none'",
    ...extra,
  });

  function text(response, type, body) {
    response.writeHead(200, headersFor(type, { "content-length": Buffer.byteLength(body) })).end(body);
  }

  function master(session) {
    const lines = ["#EXTM3U", "#EXT-X-VERSION:6"];
    const { plan } = session;
    if (!plan.video) return playlist(session, "a0_");
    if (plan.joined) return tvMaster(session);
    const main = Math.max(0, session.audio.findIndex((a) => a.default));
    const used = new Set();
    session.audio.forEach((a, n) => {
      let name = a.label || a.lang || `Audio ${n + 1}`;
      if (used.has(name)) name = `${name} (${n + 1})`;
      used.add(name);
      lines.push(
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="${name}",${a.lang ? `LANGUAGE="${a.lang}",` : ""}` +
          `DEFAULT=${n === main ? "YES" : "NO"},AUTOSELECT=${n === main ? "YES" : "NO"},CHANNELS="${Math.min(a.channels, 6)}",URI="a${n}_.m3u8"`,
      );
    });
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${rateOf(session)}${session.audio.length ? ',AUDIO="audio"' : ""}`, "v.m3u8");
    return `${lines.join("\n")}\n`;
  }

  const rateOf = (session) => Math.max(500_000, Math.round((session.size * 8) / session.duration));

  function tvMaster(session) {
    const subs = session.cues.length > 0;
    return [
      "#EXTM3U",
      "#EXT-X-VERSION:6",
      ...(subs ? ['#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Subtitles",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="s.m3u8"'] : []),
      `#EXT-X-STREAM-INF:BANDWIDTH=${rateOf(session)}${subs ? ',SUBTITLES="subs"' : ""}`,
      "v.m3u8",
      "",
    ].join("\n");
  }

  /** The subtitles of one piece. They are read while ffmpeg goes past them, so wait for that. */
  async function subtitlePiece(session, n, signal) {
    const { cuts } = session.plan;
    if (n >= cuts.length) throw new MediaError("No such piece.", 404);
    const past = () => session.ready.has(`v${n}`) || (session.run && n >= session.run.from && n < session.run.done);
    if (!session.tv.cues) {
      // The picture of the same moment is normally asked for too. Only when it isn't, make it here.
      for (const ends = Date.now() + 3000; !past() && session.run && Date.now() < ends && !signal.aborted; ) await wait(100);
      if (!past()) await piece(session, "v", n, signal);
    }
    await readSubs(session);
    const ends = cuts[n + 1] ?? Infinity;
    const cues = session.cues[0].list.filter((cue) => cue.start < ends && cue.end > cuts[n]).sort((a, b) => a.start - b.start);
    return writeCues(cues, "X-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n");
  }

  /** Everything from one piece on as a single stream, for televisions that can't read playlists. */
  async function pour(session, request, response, n, signal) {
    const [track] = names(session.plan);
    if (n >= session.plan.cuts.length) throw new MediaError("No such piece.", 404);
    const first = request.method === "HEAD" ? null : await piece(session, track, n, signal);
    response.writeHead(200, headersFor("video/mpeg"));
    if (request.method === "HEAD") return response.end();
    for (let path = first; ; path = await piece(session, track, n, signal)) {
      if (path && !response.write(await readFile(path))) {
        // A paused television stops reading. That is not the same as nobody watching.
        const alive = setInterval(() => (session.used = Date.now()), 20_000);
        await once(response, "drain", { signal }).finally(() => clearInterval(alive));
      }
      n += 1;
      if (n >= session.plan.cuts.length) return response.end();
    }
  }

  function playlist(session, track) {
    const { cuts } = session.plan;
    const lengths = cuts.map((cut, n) => (cuts[n + 1] ?? session.duration) - cut);
    return [
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...lengths))}`,
      "#EXT-X-MEDIA-SEQUENCE:0",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      ...lengths.flatMap((length, n) => [`#EXTINF:${length.toFixed(6)},`, `${track}${n}.${track === "s" ? "vtt" : "ts"}`]),
      "#EXT-X-ENDLIST",
      "",
    ].join("\n");
  }

  async function passOn(request, response, answer, type) {
    const out = headersFor(type);
    const from = cleanResponseHeaders(answer.headers);
    for (const name of ["content-range", "accept-ranges", "etag", "last-modified"]) if (from[name]) out[name] = from[name];
    if (answer.headers["content-length"]) out["content-length"] = answer.headers["content-length"];
    response.writeHead(answer.status, out);
    response.once("close", () => answer.close());
    if (request.method === "HEAD") {
      answer.close();
      return response.end();
    }
    answer.stream.on("error", () => response.destroy());
    answer.stream.pipe(response);
  }

  const stopSignal = (response) => {
    const stop = new AbortController();
    response.once("close", () => stop.abort());
    return stop.signal;
  };

  async function handle(request, response, id, rest, query, owner, base = `/media/${id}/`) {
    const session = sessions.get(id);
    if (!session || session.owner !== owner) throw new MediaError("This video is no longer open.", 404);
    session.used = Date.now();
    const signal = stopSignal(response);

    if (rest === "file" && session.type && !session.plan) {
      const range = /^bytes=\d*-\d*$/.test(request.headers.range ?? "") ? request.headers.range : undefined;
      return passOn(request, response, await session.source.open(range, signal), session.type);
    }
    if (rest === "live.ts") return passOn(request, response, await session.source.open(undefined, signal), "video/mp2t");
    if (rest.startsWith("u/")) return piece_(session, request, response, rest, query, signal, base);
    if (!session.plan) throw new MediaError("Not found.", 404);

    if (rest === "master.m3u8") return text(response, "application/vnd.apple.mpegurl", master(session));
    const list = /^(v|a\d+_)\.m3u8$/.exec(rest);
    if (list && names(session.plan).includes(list[1]))
      return text(response, "application/vnd.apple.mpegurl", playlist(session, list[1]));
    const asked = /^(v|a\d+_)(\d{1,6})\.ts$/.exec(rest);
    if (asked) {
      const path = await piece(session, asked[1], Number(asked[2]), signal);
      const bytes = path ? await readFile(path) : Buffer.alloc(0);
      response.writeHead(200, headersFor("video/mp2t", { "content-length": bytes.length }));
      return response.end(bytes);
    }
    if (session.tv) {
      if (rest === "s.m3u8" && session.cues.length) return text(response, "application/vnd.apple.mpegurl", playlist(session, "s"));
      const words = /^s(\d{1,6})\.vtt$/.exec(rest);
      if (words && session.cues.length) return text(response, "text/vtt; charset=utf-8", await subtitlePiece(session, Number(words[1]), signal));
      const whole = /^from(\d{1,6})\.ts$/.exec(rest);
      if (whole) return pour(session, request, response, Number(whole[1]), signal);
    }
    const subs = /^subs\/(\d{1,3})$/.exec(rest);
    if (subs && session.cues[Number(subs[1])]) {
      await readSubs(session);
      const { list: cues } = session.cues[Number(subs[1])];
      const after = Math.max(0, Number.parseInt(query.get("after") ?? "0", 10) || 0);
      return text(response, "application/json", JSON.stringify({ cues: cues.slice(after, after + 5000), next: Math.min(cues.length, after + 5000) }));
    }
    throw new MediaError("Not found.", 404);
  }

  /** One address out of a playlist. */
  async function piece_(session, request, response, rest, query, signal, base) {
    const [, signature, packed] = rest.split("/");
    const url = signature && packed ? readPiece(session.secret, signature, packed) : null;
    if (!url) throw new MediaError("Not found.", 404);
    const target = new URL(url);
    // Low-latency playlists are asked for with these.
    for (const name of ["_HLS_msn", "_HLS_part", "_HLS_skip"]) if (query.has(name)) target.searchParams.set(name, query.get(name));
    const headers = session.source.headersFor(target.href);
    const range = /^bytes=\d*-\d*$/.test(request.headers.range ?? "") ? request.headers.range : undefined;
    if (range) headers.range = range;
    let answer;
    try {
      answer = await session.way.open(target.href, { headers, given: true, signal, raw: Boolean(range) });
    } catch (error) {
      throw new MediaError(error.code === "EBLOCKED" ? error.message : "The video's server did not answer.");
    }
    const type = String(answer.headers["content-type"] ?? "").toLowerCase();
    const looksLike = /mpegurl/.test(type) || /\.m3u8?$/i.test(new URL(answer.url).pathname) || /^(text\/plain|application\/octet-stream|text\/html|)(;|$)/.test(type);
    if (looksLike && answer.status === 200 && Number(answer.headers["content-length"] ?? 0) < 16 * 1024 * 1024) {
      const iterator = answer.stream[Symbol.asyncIterator]();
      const { value: start = Buffer.alloc(0), done } = await iterator.next();
      if (isPlaylist(start.subarray(0, 64).toString("utf8")) || (start.length < 8 && !done)) {
        const rest_ = { stream: { [Symbol.asyncIterator]: () => iterator }, close: answer.close };
        const body = Buffer.concat([start, await drain(rest_, 16 * 1024 * 1024)]).toString("utf8");
        const link = (address) => `${base}${pieceFor(session.secret, address)}`;
        return text(response, "application/vnd.apple.mpegurl", rewritePlaylist(body, answer.url, link));
      }
      response.writeHead(200, headersFor("application/octet-stream"));
      response.once("close", () => answer.close());
      response.write(start);
      for (;;) {
        const next = await iterator.next();
        if (next.done || signal.aborted) break;
        if (!response.write(next.value)) await once(response, "drain", { signal }).catch(() => {});
      }
      return response.end();
    }
    const safe = /^(video|audio)\/[\w.+-]+$/.test(type.split(";")[0]) || /^text\/vtt/.test(type) ? type : "application/octet-stream";
    if (answer.headers["content-encoding"]) delete answer.headers["content-length"];
    return passOn(request, response, answer, safe);
  }

  async function close(session) {
    if (session.closed) return;
    session.closed = true;
    sessions.delete(session.id);
    session.gate?.go();
    await stopRun(session);
    dropRoutes(session);
    if (session.folder) await remove(session.folder).catch(() => {});
  }

  const sweeper = setInterval(() => {
    for (const session of sessions.values())
      if (Date.now() - session.used > SESSION_IDLE_MS) close(session).catch(() => {});
  }, 60_000);
  sweeper.unref();

  const moments = createMoments({
    ffmpeg: hasFfmpeg ? config.ffmpeg : null,
    relay,
    fail: (message, status) => new MediaError(message, status),
    find: (url, owner) =>
      [...sessions.values()].filter((s) => s.owner === owner && s.source.url === url).sort((a, b) => b.used - a.used)[0],
    cuesOf: async (session, track) => {
      if (!session.cues[track]) return [];
      await readSubs(session);
      return session.cues[track].list;
    },
  });

  return {
    hasFfmpeg,
    moments,
    open,
    handle,
    /** The piece a time falls in, for a stream that has to begin there. */
    pieceAt(id, at) {
      const { cuts } = sessions.get(id).plan;
      const n = Math.max(0, cuts.findLastIndex((cut) => cut <= at + 0.05));
      return { n, start: cuts[n] };
    },
    /** The type of a file that is handed on as it is. */
    typeOf: (id) => sessions.get(id)?.type,
    /** A cast goes on while the TV is paused. */
    touch(id) {
      const session = sessions.get(id);
      if (session) session.used = Date.now();
      return Boolean(session);
    },
    renew({ id, headers }, owner) {
      const session = sessions.get(String(id));
      if (!session || session.owner !== owner) throw new MediaError("This video is no longer open.", 404);
      session.source.renew(cleanRequestHeaders(headers, true));
    },
    async end(id, owner) {
      const session = sessions.get(id);
      if (session?.owner === owner) await close(session);
    },
    async endAll(owner) {
      await Promise.all([...sessions.values()].filter((s) => !owner || s.owner === owner).map(close));
    },
    stats: () => ({ open: sessions.size, converting: runs.size }),
    async stop() {
      clearInterval(sweeper);
      await Promise.all([...sessions.values()].map(close));
      killAll();
      relay.close();
      await remove(temp).catch(() => {});
    },
  };
}

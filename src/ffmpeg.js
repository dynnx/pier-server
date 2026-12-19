// Starts ffprobe and ffmpeg. Both only ever read from the relay inside this server, arguments are
// always a list (never a shell line), and nothing a browser sends is put into that list as text.
import { spawn } from "node:child_process";

// No playlist formats (hls, dash, concat): those would let a file name other addresses to open.
export const FORMATS = "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,mpegts,mpeg,flv,live_flv,asf,ogg,mp3,aac,flac,wav,ac3,eac3";
const SAFE_INPUT = ["-protocol_whitelist", "http,tcp", "-format_whitelist", FORMATS];

const running = new Set();

export function start(command, args, options) {
  const child = spawn(command, args, { windowsHide: true, shell: false, ...options });
  running.add(child);
  const done = () => running.delete(child);
  child.once("error", done);
  child.once("close", done);
  return child;
}

export function killAll() {
  for (const child of running) child.kill("SIGKILL");
}

/** True when the program answers. */
export function works(command) {
  return new Promise((resolve) => {
    const child = start(command, ["-hide_banner", "-version"], { stdio: "ignore" });
    const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

/** What is inside a file. `time` is longer for a torrent, whose people may be slow. */
export function probe(command, address, time = 60_000) {
  return new Promise((resolve, reject) => {
    const child = start(
      command,
      [
        "-hide_banner", "-v", "error", ...SAFE_INPUT,
        "-probesize", "12M", "-analyzeduration", "12M",
        "-print_format", "json", "-show_format", "-show_streams", "-i", address,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), time);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("This file could not be read as a video."));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("This file could not be read as a video."));
      }
    });
  });
}

/** What ffmpeg writes for one moment of a file, as bytes. Empty when it found nothing there. */
export function grab(command, address, { before, after }, { time, space }) {
  return new Promise((resolve, reject) => {
    const child = start(
      command,
      ["-hide_banner", "-nostdin", "-v", "error", ...SAFE_INPUT, "-seek_timestamp", "1", ...before, "-i", address, ...after, "pipe:1"],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), time);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > space) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? Buffer.concat(chunks) : Buffer.alloc(0));
    });
  });
}

function encoderArgs(encoder, gap) {
  const keys = ["-force_key_frames", `expr:gte(t,n_forced*${gap})`];
  const limit = ["-maxrate", "12M", "-bufsize", "24M"];
  switch (encoder) {
    case "h264_nvenc":
      return ["-c:v", encoder, "-preset", "p4", "-cq", "23", ...limit, "-forced-idr", "1", ...keys];
    case "h264_qsv":
      return ["-c:v", encoder, "-global_quality", "23", ...limit, "-forced_idr", "1", ...keys];
    case "h264_amf":
      return ["-c:v", encoder, "-quality", "balanced", "-b:v", "8M", ...limit, "-forced_idr", "1", ...keys];
    case "h264_videotoolbox":
      return ["-c:v", encoder, "-b:v", "8M", ...limit, ...keys];
    default:
      return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", ...limit, ...keys];
  }
}

/** Seconds ffmpeg steps back from the asked time before it looks for a keyframe (3 frames at 23 a second). */
const STEP_BACK = 0.135;
/** Added to every timestamp, so frames that are decoded before they are shown never go below zero. */
const LIFT = "10";

/**
 * plan: { video: {index, copy, scale, first} | null, audio: [{index, channels, input}], subs: [{index}], cuts, gap }
 * `sound` is a second address, for a video whose sound is a file of its own. Its tracks have input 1.
 * Writes segments `from` up to (not including) `to` into the folder: v12.ts, a0_12.ts, s0.vtt.
 */
export function segmentRun({ command, address, sound, folder, plan, from, to, encoder }) {
  const start_ = plan.cuts[from];
  // One more cut after the last segment is what tells the server that segment is complete. ffmpeg
  // counts the cuts from the first picture it writes, and in some files that is not at 0.
  const cutsAfter = (first) => plan.cuts.slice(from + 1, to + 1).map((t) => String(Math.round((t - first) * 1e3) / 1e3));
  const split = (first, times = cutsAfter(first)) => [
    "-output_ts_offset", LIFT, "-muxdelay", "0", "-muxpreload", "0",
    "-f", "segment", "-segment_format", "mpegts",
    ...(times.length ? ["-segment_times", times.join(",")] : ["-segment_time", "100000"]),
    "-segment_time_delta", "0.02", "-segment_start_number", String(from),
  ];
  const copy = plan.video?.copy;
  const args = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y", ...SAFE_INPUT, "-rw_timeout", "0"];
  if (start_ > 0) {
    if (copy) args.push("-noaccurate_seek", "-seek_timestamp", "1", "-ss", (start_ + STEP_BACK).toFixed(3));
    else args.push("-seek_timestamp", "1", "-ss", start_.toFixed(3));
  }
  args.push("-copyts", "-i", address);
  if (sound) {
    args.push(...SAFE_INPUT, "-rw_timeout", "0");
    // The sound is always made new, so it can start at the cut itself.
    if (start_ > 0) args.push("-seek_timestamp", "1", "-ss", start_.toFixed(3));
    args.push("-i", sound);
  }
  if (plan.video) {
    args.push("-map", `0:${plan.video.index}`);
    if (copy) args.push("-c:v", "copy");
    else {
      args.push("-vf", "scale=w=-2:h='min(1080,ih)',format=yuv420p", ...encoderArgs(encoder, plan.gap));
    }
    // A TV gets picture and sound in one piece.
    if (plan.joined)
      for (const track of plan.audio) args.push("-map", `${track.input ?? 0}:${track.index}`, "-c:a", "aac", "-ac", "2", "-b:a", "192k");
    args.push(...split(from === 0 ? (plan.video.first ?? 0) : start_), "v%d.ts");
  }
  if (!plan.joined) plan.audio.forEach((track, n) => {
    const channels = Math.min(track.channels || 2, 6);
    args.push("-map", `${track.input ?? 0}:${track.index}`, "-c:a", "aac", "-ac", String(channels));
    args.push("-b:a", channels > 2 ? "384k" : "192k", ...split(start_), `a${n}_%d.ts`);
  });
  plan.subs.forEach((track, n) => {
    args.push("-map", `0:${track.index}`, "-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt", `s${n}.vtt`);
  });
  const child = start(command, args, { cwd: folder, stdio: ["ignore", "ignore", "pipe"] });
  let complaint = "";
  child.stderr.on("data", (chunk) => {
    complaint = (complaint + chunk.toString("utf8")).slice(-2000);
  });
  return { child, complaint: () => complaint };
}

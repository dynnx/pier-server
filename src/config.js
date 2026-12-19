import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const list = (text) =>
  String(text ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);

const whole = (text, fallback, min, max) => {
  const n = Number.parseInt(text ?? "", 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

const ENCODERS = ["libx264", "h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox"];

export function readConfig(env = process.env) {
  const encoder = env.HARBOR_ENCODER || "libx264";
  if (!ENCODERS.includes(encoder))
    throw new Error(`HARBOR_ENCODER must be one of: ${ENCODERS.join(", ")}`);
  const inContainer = Boolean(env.HARBOR_IN_CONTAINER);
  const host = env.HARBOR_HOST || "0.0.0.0";
  const data = resolve(env.HARBOR_DATA || join(ROOT, "data"));
  const size = (name, fallback) => whole(env[name], fallback, 0, 1_000_000) * 1024 ** 3;
  // Docker keeps these calls inside unless it shares the network of the computer.
  const announced = env.HARBOR_ANNOUNCE ? env.HARBOR_ANNOUNCE === "1" : !inContainer;
  return {
    host,
    port: whole(env.HARBOR_PORT, 8787, 0, 65535),
    data,
    /** Recordings, saved videos and pieces of torrents: what can get large. */
    files: resolve(env.HARBOR_FILES || join(data, "files")),
    web: resolve(env.HARBOR_WEB || join(ROOT, "web")),
    password: env.HARBOR_PASSWORD || "",
    /** Home addresses the server may call, like 192.168.1.5:7000 or nas.local. */
    allowHosts: list(env.HARBOR_ALLOW_HOSTS),
    /** Extra names this server is opened under, like harbor.example.com. */
    hosts: list(env.HARBOR_HOSTS).map((h) => h.toLowerCase()),
    trustProxy: env.HARBOR_TRUST_PROXY === "1",
    /** Looking for TVs on the home network. Screens can still be added by their address. */
    castDiscovery: env.HARBOR_CAST_DISCOVERY !== "0",
    /** Only for the tests: receivers on this computer itself. */
    castLoopback: env.HARBOR_TEST_CAST_LOOPBACK === "1",
    ffmpeg: env.HARBOR_FFMPEG || "ffmpeg",
    ffprobe: env.HARBOR_FFPROBE || "ffprobe",
    encoder,
    /** Read-only GitHub token, only needed while dynnx/pier-server is private. Never logged. */
    updateToken: (env.HARBOR_UPDATE_TOKEN || "").trim(),
    /** What an iPhone calls this server in its list of screens. */
    name: env.HARBOR_NAME || "",
    /** Playing torrents without a debrid service. The pieces are thrown away, the oldest first, at the limit. */
    torrents: env.HARBOR_TORRENTS !== "0",
    torrentBytes: whole(env.HARBOR_TEST_TORRENT_BYTES, 0, 1, 2 ** 40) || size("HARBOR_TORRENT_GB", 30),
    /** Only for the tests: people on this computer itself, and shorter waits. */
    torrentLoopback: env.HARBOR_TEST_TORRENT_LOOPBACK === "1",
    torrentIdle: whole(env.HARBOR_TEST_TORRENT_IDLE, 5 * 60_000, 100, 3_600_000),
    torrentWait: whole(env.HARBOR_TEST_TORRENT_WAIT, 60_000, 100, 600_000),
    /** Recording live TV. 0 GB means that only the space on the disk counts. */
    recordings: env.HARBOR_RECORDINGS !== "0",
    recordingBytes: size("HARBOR_RECORDINGS_GB", 50),
    recordingsParallel: whole(env.HARBOR_RECORDINGS_PARALLEL, 2, 1, 16),
    /** Videos, books and manga saved on the server. */
    saved: env.HARBOR_SAVED !== "0",
    savedBytes: whole(env.HARBOR_TEST_SAVED_BYTES, 0, 1, 2 ** 40) || size("HARBOR_SAVED_GB", 100),
    inContainer,
    /** Lets iPhones at home find this server by themselves. Pointless when only this computer can open it. */
    announce: announced && !/^(127\.|::1$|localhost$)/.test(host),
    maxStreams: whole(env.HARBOR_MAX_STREAMS, Math.max(2, Math.ceil(availableParallelism() / 4)), 1, 64),
  };
}

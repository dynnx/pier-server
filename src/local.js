// Files this server made itself: as a source for the player, and as an answer for the browser.
import { createReadStream } from "node:fs";
import { stat, statfs } from "node:fs/promises";
import { pipeline, Readable } from "node:stream";
import { HttpError } from "./http.js";
import { drain } from "./upstream.js";

/** Always left free on the disk. */
export const SPARE = 1024 ** 3;

export async function freeBytes(folder) {
  const disk = await statfs(folder);
  return disk.bavail * disk.bsize;
}

/** "bytes=5-" for a file of `size`: { start, end }, null when no range was asked for, false when it can't be. */
function readRange(text, size) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(text ?? "");
  if (!range || (!range[1] && !range[2])) return null;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : false;
}

/** A file with the same shape as a video on a website (relay.js). */
export function fileSource(url, path) {
  async function open(range, signal) {
    const { size } = await stat(path).catch(() => {
      throw new HttpError(404, "That file is not here any more.");
    });
    const part = readRange(range, size);
    if (part === false) {
      return { status: 416, headers: { "content-range": `bytes */${size}` }, url, stream: Readable.from([]), close() {} };
    }
    const { start, end } = part ?? { start: 0, end: size - 1 };
    const stream = createReadStream(path, size ? { start, end } : {});
    stream.on("error", () => {});
    const stop = () => stream.destroy();
    signal?.addEventListener("abort", stop, { once: true });
    stream.once("close", () => signal?.removeEventListener("abort", stop));
    return {
      status: part ? 206 : 200,
      headers: { "content-length": String(size ? end - start + 1 : 0), "accept-ranges": "bytes", ...(part ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) },
      url,
      stream,
      close: stop,
    };
  }
  const read = async (start, length) => (await drain(await open(`bytes=${start}-${start + length - 1}`), length + 1)).subarray(0, length);
  return { url, headersFor: () => ({}), renew() {}, open, read };
}

/** A name every system can save a file under. */
export const fileName = (text, fallback = "file") =>
  String(text ?? "")
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, 150) || fallback;

/** Sends a file to the browser. `name` is what it is called when it is saved there. */
export async function sendFile(request, response, path, { type, name, download = false }) {
  const { size } = await stat(path).catch(() => {
    throw new HttpError(404, "That file is not here any more.");
  });
  const part = readRange(request.headers.range, size);
  if (part === false) return response.writeHead(416, { "content-range": `bytes */${size}` }).end();
  const { start, end } = part ?? { start: 0, end: size - 1 };
  response.writeHead(part ? 206 : 200, {
    "content-type": type,
    "content-length": size ? end - start + 1 : 0,
    "accept-ranges": "bytes",
    "cache-control": "private, no-cache",
    // Nothing that was downloaded may act as a page of this server.
    "content-security-policy": "sandbox; default-src 'none'",
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    ...(part ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
  });
  if (request.method === "HEAD" || !size) return response.end();
  pipeline(createReadStream(path, { start, end }), response, () => {});
}

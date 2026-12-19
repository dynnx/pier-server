// Videos, books and manga chapters kept on the server, for when the internet is down. One folder for
// each, two downloads at a time, and everything goes on where it stopped.
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { open as openFile, readdir, rename, stat, truncate } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { drained, makeFolder, remove } from "./files.js";
import { HttpError } from "./http.js";
import { fileName, fileSource, freeBytes, sendFile, SPARE } from "./local.js";
import { isPlaylist } from "./playlist.js";
import { createSource } from "./relay.js";
import { openSealed } from "./sealed.js";
import { cleanRequestHeaders, drain } from "./upstream.js";

const AT_ONCE = 2;
const PAGES_AT_ONCE = 3;
const TRIES = 6;
const MAX_ITEMS = 20_000;
const MAX_PAGES = 2000;
const PAGE = 40 * 1024 * 1024;
const BOOK = 600 * 1024 * 1024;
const COVER = 10 * 1024 * 1024;
const TORRENT_SILENT = 15 * 60_000;
const SMALLEST_VIDEO = 512 * 1024;
const FORMATS = new Set(["epub", "pdf", "cbz", "txt", "mobi", "azw3", "fb2"]);
const BOOK_TYPES = {
  epub: "application/epub+zip", pdf: "application/pdf", cbz: "application/vnd.comicbook+zip", txt: "text/plain; charset=utf-8",
  mobi: "application/x-mobipocket-ebook", azw3: "application/vnd.amazon.ebook", fb2: "application/octet-stream",
};
const VIDEO_TYPES = { mkv: "video/x-matroska", webm: "video/webm", mp4: "video/mp4", ts: "video/mp2t", avi: "video/x-msvideo" };

/** An error that trying again does not help. */
class Final extends Error {}

const words = (value, length = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, length) : null);
const whole = (value) => (Number.isInteger(value) ? value : null);

/** The type of a picture by its bytes, or null. */
export function pictureType(bytes) {
  const head = bytes.toString("latin1", 0, 16);
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  if (head.slice(4, 8) === "ftyp" && /^(avif|avis|mif1|msf1)/.test(head.slice(8))) return "image/avif";
  return null;
}

function videoEnding(bytes) {
  const head = bytes.toString("latin1", 0, 16);
  if (bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return bytes.subarray(0, 64).includes("webm") ? "webm" : "mkv";
  if (head.startsWith("RIFF") && head.slice(8, 11) === "AVI") return "avi";
  if (bytes[0] === 0x47 && bytes[188] === 0x47) return "ts";
  return "mp4";
}

const isPage = (bytes) => /^﻿?\s*(<!doctype html|<html)/i.test(bytes.subarray(0, 512).toString("utf8"));

export async function createSaved({ config, upstream, addons, own = () => null, tell = () => {}, log = console, patience = 500 }) {
  const reason = config.saved ? "" : "Saving is switched off on this server (HARBOR_SAVED).";
  const root = join(config.files, "saved");
  if (!reason) await makeFolder(root);
  const state = await openSealed(config.data, "saved.bin", { items: [] }, log);
  const { items } = state.value;
  const limit = config.savedBytes;
  /** id -> { stop, done } for what is being fetched now */
  const jobs = new Map();
  const speeds = new Map();
  const toldAt = new Map();
  let closing = false;
  let free = Infinity;

  const folderOf = (item) => join(root, item.id);
  const used = () => items.reduce((sum, i) => sum + i.receivedBytes, 0);
  const wayOf = (item) => (item.addon ? addons : upstream);

  function shown(item) {
    const bytesPerSec = jobs.has(item.id) ? Math.round(speeds.get(item.id)?.rate ?? 0) : 0;
    const left = item.totalBytes ? Math.max(0, item.totalBytes - item.receivedBytes) : null;
    const pages = item.kind === "manga" ? item.pages : [];
    const done = pages.filter((p) => p.type).length;
    const ratio = item.status === "done" ? 1 : item.kind === "manga" ? (pages.length ? done / pages.length : 0) : item.totalBytes ? Math.min(1, item.receivedBytes / item.totalBytes) : 0;
    return {
      id: item.id, kind: item.kind, metaId: item.metaId, title: item.title, subtitle: item.subtitle, poster: item.poster, hasPoster: Boolean(item.posterType),
      season: item.season, episode: item.episode, streamLabel: item.streamLabel, status: item.status, receivedBytes: item.receivedBytes, totalBytes: item.totalBytes,
      ratio, bytesPerSec, etaSeconds: left !== null && bytesPerSec > 0 ? Math.round(left / bytesPerSec) : null, error: item.error, startedAt: item.startedAt, doneAt: item.doneAt,
      url: item.kind === "video" && item.status === "done" ? `saved://${item.id}` : null,
      format: item.format, author: item.author, mangaId: item.mangaId, chapterId: item.chapterId, chapter: item.chapter,
      done, total: pages.length, missing: item.status === "done" ? [] : pages.flatMap((p, n) => (p.type || p.url ? [] : [n])), extra: item.extra,
    };
  }

  const notice = (event, item) => tell({ t: "saved", event, ...(item ? { item: shown(item) } : {}) });

  function grew(item, bytes) {
    item.receivedBytes += bytes;
    const now = Date.now();
    const speed = speeds.get(item.id) ?? { rate: 0, bytes: 0, at: now };
    speeds.set(item.id, speed);
    speed.bytes += bytes;
    if (now - speed.at >= 1000) {
      const fresh = (speed.bytes * 1000) / (now - speed.at);
      speed.rate = speed.rate ? speed.rate * 0.6 + fresh * 0.4 : fresh;
      speed.bytes = 0;
      speed.at = now;
      freeBytes(root).then((n) => (free = n), () => {});
    }
    if (limit > 0 && used() > limit) throw new Final("The space for saved files is full.");
    if (free < SPARE) throw new Final("The disk of the server is full.");
    if (now - (toldAt.get(item.id) ?? 0) >= 2000) {
      toldAt.set(item.id, now);
      notice("progress", item);
    }
  }

  function finish(item, status, error = null) {
    Object.assign(item, { status, error, doneAt: status === "done" ? Date.now() : null });
    state.save();
    notice(status === "done" ? "done" : status === "error" ? "error" : "changed", item);
  }

  // --- fetching ---

  function refuse(answer) {
    const { status } = answer;
    const gone = [401, 403, 404, 410, 451].includes(status);
    answer.close();
    if (gone) throw new Final(`The address does not work any more (${status}). Start it again from the title's page.`);
    throw new Error(`The other side answered with an error (${status}).`);
  }

  /** One try at the rest of a large file. Resolves when it is whole. */
  async function fetchRest(item, path, signal) {
    let source;
    if (/^torrent:/.test(item.url)) source = own(item.url);
    else source = createSource(wayOf(item), item.url, item.headers);
    if (!source) throw new Final("That address can't be saved.");
    const have = (await stat(path).catch(() => ({ size: 0 }))).size;
    item.receivedBytes = have;
    const answer = await source.open(`bytes=${have}-`, signal);
    const range = /^bytes (?:(\d+)-\d+|\*)\/(\d+|\*)$/.exec(answer.headers["content-range"] ?? "");
    if (answer.status === 416) {
      answer.close();
      if (have && Number(range?.[2]) === have) return;
      await remove(path);
      throw new Error("The file on the other side is another one now.");
    }
    if (answer.status !== 200 && answer.status !== 206) refuse(answer);
    const onward = answer.status === 206 && Number(range?.[1]) === have;
    if (have && !onward) {
      if (answer.status === 206) {
        answer.close();
        throw new Error("The other side sent the wrong part.");
      }
      item.receivedBytes = 0; // it can't go on in the middle, so it begins again
    }
    const total = answer.status === 206 ? Number(range?.[2]) : Number(answer.headers["content-length"]);
    // The same address, but not the same file.
    if (have && onward && item.totalBytes && total && total !== item.totalBytes) {
      answer.close();
      await remove(path);
      throw new Error("The file on the other side is another one now.");
    }
    item.totalBytes = Number.isFinite(total) && total > 0 && !answer.headers["content-encoding"] ? total : null;
    const isVideo = item.kind === "video";
    if (isVideo && item.totalBytes && item.totalBytes < 65_536) {
      answer.close();
      throw new Final("The source sent a page, not the video.");
    }
    const room = item.totalBytes ? item.totalBytes - item.receivedBytes : 0;
    if (limit > 0 && used() + room > limit) {
      answer.close();
      throw new Final("This is larger than the space left for saved files.");
    }
    if ((await freeBytes(root)) < room + SPARE) {
      answer.close();
      throw new Final("The disk of the server has no room for this.");
    }
    if (!isVideo && (item.totalBytes ?? 0) > BOOK) {
      answer.close();
      throw new Final("This file is too large for a book.");
    }
    const file = createWriteStream(path, { flags: onward && have ? "a" : "w", mode: 0o600 });
    let broken = null;
    file.on("error", (error) => (broken = error));
    let first = item.receivedBytes === 0 ? Buffer.alloc(0) : null;
    // Websites have a limit of their own for this. In a torrent people come and go, so it is longer.
    const slow = setTimeout(() => ((broken = new Error("Nobody in this torrent is sending right now.")), answer.close()), TORRENT_SILENT);
    const checkStart = () => {
      if (isPlaylist(first.subarray(0, 512).toString("utf8"))) throw new Final("This source comes in pieces (HLS) and can't be saved. Choose another one.");
      // By the bytes: many servers give videos a wrong content type.
      if (isPage(first) || (isVideo && /^\s*[<{[]/.test(first.subarray(0, 64).toString("latin1")))) throw new Final(isVideo ? "The source sent a page, not the video." : "The source sent a page, not the book.");
      if (isVideo) item.ending = videoEnding(first);
      first = null;
    };
    try {
      for await (const chunk of answer.stream) {
        if (signal.aborted) break;
        slow.refresh();
        if (broken) throw new Final(broken.code === "ENOSPC" ? "The disk of the server is full." : "The file could not be written.");
        if (first) {
          first = Buffer.concat([first, chunk]);
          if (first.length >= 1024) checkStart();
        }
        if (!file.write(chunk)) await drained(file);
        grew(item, chunk.length);
        if (!isVideo && item.receivedBytes > BOOK) throw new Final("This file is too large for a book.");
      }
      if (signal.aborted) throw signal.reason;
      if (first) checkStart();
    } catch (error) {
      if (broken?.message.startsWith("Nobody")) throw new Final(broken.message);
      throw error;
    } finally {
      clearTimeout(slow);
      answer.close();
      await new Promise((resolve) => (file.closed || file.errored ? resolve() : file.end(resolve)));
    }
    if (item.totalBytes && item.receivedBytes !== item.totalBytes) throw new Error("The connection was lost.");
    if (isVideo && item.receivedBytes < SMALLEST_VIDEO) throw new Final("The source sent a page, not the video.");
  }

  /** Tries again after trouble, longer apart each time. Anything that arrived starts the count anew. */
  async function patiently(signal, size, work) {
    let pause = patience;
    for (let left = TRIES; ; ) {
      const before = size();
      try {
        return await work();
      } catch (error) {
        if (signal.aborted || error instanceof Final) throw error;
        if (error.code === "EBLOCKED") throw new Final(error.message);
        if (size() > before) {
          left = TRIES;
          pause = patience;
        }
        left -= 1;
        if (left <= 0) throw error instanceof HttpError ? error : new Error(/^The /.test(error.message) ? error.message : "The other side did not answer.");
        await wait(pause, null, { signal });
        pause = Math.min(pause * 2, 30_000);
      }
    }
  }

  async function fetchLarge(item, signal) {
    const path = join(folderOf(item), "file.part");
    await patiently(signal, () => item.receivedBytes, () => fetchRest(item, path, signal));
    await rename(path, join(folderOf(item), "file"));
    item.totalBytes = item.receivedBytes;
  }

  async function picture(way, { url, headers }, most, signal) {
    const answer = await way.open(url, { headers: cleanRequestHeaders(headers, true), given: true, signal });
    if (answer.status !== 200) refuse(answer);
    const bytes = await drain(answer, most);
    const type = pictureType(bytes);
    if (!type) throw new Error("The page is not a picture.");
    return { bytes, type };
  }

  async function write(path, bytes) {
    const file = await openFile(`${path}.part`, "w", 0o600);
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    await rename(`${path}.part`, path);
  }

  async function keepPage(item, n, { bytes, type }) {
    const page = item.pages[n];
    await write(join(folderOf(item), `${n}.page`), bytes);
    const before = page.type ? page.bytes : 0;
    Object.assign(page, { type, bytes: bytes.length });
    grew(item, bytes.length - before);
  }

  const missing = (item) => item.pages.some((p) => !p.type);

  async function fetchPages(item, signal) {
    const list = item.pages.map((page, n) => ({ page, n })).filter(({ page }) => page.url && !page.type);
    const worker = async () => {
      for (let next = list.shift(); next && !signal.aborted; next = list.shift()) {
        const { page, n } = next;
        await keepPage(item, n, await patiently(signal, () => 0, () => picture(wayOf(item), page, PAGE, signal)));
      }
    };
    const results = await Promise.allSettled(Array.from({ length: PAGES_AT_ONCE }, worker));
    const bad = results.find((r) => r.status === "rejected");
    if (bad) throw bad.reason;
  }

  async function fetchCover(item, signal) {
    if (item.posterType || !item.poster || !/^https?:/i.test(item.poster)) return;
    const found = await picture(wayOf(item), { url: item.poster, headers: item.posterHeaders }, COVER, signal).catch(() => null);
    if (!found || signal.aborted) return;
    await write(join(folderOf(item), "poster"), found.bytes);
    item.posterType = found.type;
  }

  // --- the queue ---

  /** Something the server can do for it now. What only waits for a page from the browser is not in the queue. */
  const hasWork = (item) => (item.kind === "manga" ? item.pages.some((p) => p.url && !p.type) : Boolean(item.url));

  function next() {
    if (closing || reason) return;
    for (const item of [...items].sort((a, b) => a.startedAt - b.startedAt)) {
      if (jobs.size >= AT_ONCE) return;
      if (item.status === "queued" && !jobs.has(item.id)) begin(item);
    }
  }

  function begin(item) {
    const stop = new AbortController();
    const job = { stop: () => stop.abort(new Error("stopped")) };
    jobs.set(item.id, job);
    Object.assign(item, { status: "downloading", error: null });
    notice("changed", item);
    job.done = (async () => {
      try {
        await makeFolder(folderOf(item));
        await fetchCover(item, stop.signal);
        if (hasWork(item)) await (item.kind === "manga" ? fetchPages : fetchLarge)(item, stop.signal);
        if (stop.signal.aborted) return;
        settle(item);
      } catch (error) {
        if (stop.signal.aborted) return;
        if (!(error instanceof Final) && !error.message) log.warn(`Saving stopped: ${error.code ?? error.name}`);
        finish(item, "error", error.message || "That did not work.");
      } finally {
        jobs.delete(item.id);
        speeds.delete(item.id);
        toldAt.delete(item.id);
        queueMicrotask(next);
      }
    })();
  }

  /** Done when everything is there. Otherwise it waits for what the browser still has to send. */
  function settle(item) {
    if (item.kind === "manga" ? missing(item) : !item.url && !item.receivedBytes) return state.save();
    if (item.kind === "manga") item.totalBytes = item.receivedBytes;
    finish(item, "done");
  }

  async function halt(item) {
    const job = jobs.get(item.id);
    job?.stop();
    await job?.done;
  }

  const need = (id) => {
    const item = items.find((i) => i.id === id);
    if (!item) throw new HttpError(404, "That is not here any more.");
    return item;
  };

  function readSource(body, item) {
    if (body.url === undefined || body.url === null) return;
    if (typeof body.url !== "string" || body.url.length > 16_384) throw new HttpError(400, "That is not a web address.");
    const torrent = /^torrent:\/\/[0-9a-f]{40}\/\d{1,6}$/.test(body.url) && item.kind === "video" && body.addon !== true;
    if (!torrent && !/^https?:\/\/[^/]/i.test(body.url)) throw new HttpError(400, "That is not a web address.");
    Object.assign(item, { url: body.url, headers: cleanRequestHeaders(body.headers, true), addon: body.addon === true });
  }

  function readPages(body, item) {
    if (!Array.isArray(body.pages)) return;
    if (!body.pages.length || body.pages.length > MAX_PAGES) throw new HttpError(400, "That chapter has no pages.");
    const old = item.pages?.length === body.pages.length ? item.pages : [];
    item.pages = body.pages.map((page, n) => {
      if (old[n]?.type) return old[n];
      if (!page) return { url: null };
      if (typeof page.url !== "string" || !/^https?:\/\/[^/]/i.test(page.url) || page.url.length > 16_384) throw new HttpError(400, "A page has no web address.");
      return { url: page.url, headers: cleanRequestHeaders(page.headers, true) };
    });
  }

  function add(body) {
    if (!["video", "ebook", "manga"].includes(body.kind)) throw new HttpError(400, "What should be saved?");
    const { kind } = body;
    const metaId = words(body.metaId, 500);
    const title = words(body.title);
    if (!metaId || !title) throw new HttpError(400, "It needs a name.");
    const format = kind === "ebook" ? String(body.format ?? "").toLowerCase() : null;
    if (format !== null && !FORMATS.has(format)) throw new HttpError(400, "That kind of book can't be saved.");
    const mine = { season: whole(body.season), episode: whole(body.episode), mangaId: words(body.mangaId, 500), chapterId: words(body.chapterId, 1000) };
    if (kind === "manga" && (!mine.mangaId || !mine.chapterId)) throw new HttpError(400, "Which chapter?");
    const same = items.find(
      (i) => i.kind === kind && (kind === "manga" ? i.mangaId === mine.mangaId && i.chapterId === mine.chapterId : i.metaId === metaId && i.season === mine.season && i.episode === mine.episode && i.format === format),
    );
    if (same) {
      // Asked for again after it stopped: go on, with the fresh addresses.
      if (same.status === "error" || same.status === "paused") {
        readSource(body, same);
        if (kind === "manga") readPages(body, same);
        queue(same);
      }
      return same;
    }
    if (items.length >= MAX_ITEMS) throw new HttpError(409, "There are too many saved things.");
    if (limit > 0 && used() >= limit) throw new HttpError(507, "The space for saved files is full.");
    const extra = body.extra ?? null;
    if (JSON.stringify(extra).length > 16_384) throw new HttpError(413, "That is too big.");
    const item = {
      id: randomBytes(8).toString("hex"), kind, metaId, title, subtitle: words(body.subtitle), poster: words(body.poster, 4000), posterHeaders: cleanRequestHeaders(body.posterHeaders, true), posterType: null,
      ...mine, streamLabel: words(body.streamLabel), status: "queued", receivedBytes: 0, totalBytes: null, error: null, startedAt: Date.now(), doneAt: null,
      format, author: kind === "ebook" ? words(body.author) : null, chapter: kind === "manga" ? words(String(body.chapter ?? "")) : null, extra, url: null, headers: {}, addon: body.addon === true, pages: null, ending: null,
    };
    readSource(body, item);
    if (kind === "video" && !item.url) throw new HttpError(400, "That is not a web address.");
    if (kind === "manga") {
      readPages(body, item);
      if (!item.pages) throw new HttpError(400, "That chapter has no pages.");
    }
    items.push(item);
    queue(item);
    return item;
  }

  function queue(item) {
    Object.assign(item, { status: "queued", error: null });
    state.save();
    notice("changed", item);
    next();
  }

  // --- what the browser sends ---

  /** Writes a body to a file, at most `most` bytes. */
  async function take(request, path, most, signal) {
    if (Number(request.headers["content-length"] ?? 0) > most) throw new HttpError(413, "That is too big.");
    const file = createWriteStream(path, { mode: 0o600 });
    let broken = null;
    let size = 0;
    file.on("error", (error) => (broken = error));
    try {
      for await (const chunk of request) {
        size += chunk.length;
        if (size > most) throw new HttpError(413, "That is too big.");
        if (limit > 0 && used() + size > limit) throw new HttpError(507, "The space for saved files is full.");
        if (broken) throw new HttpError(507, "The disk of the server is full.");
        if (!file.write(chunk)) await drained(file);
      }
    } catch (error) {
      file.destroy();
      await remove(path);
      throw error;
    }
    await new Promise((resolve) => (file.errored ? resolve() : file.end(resolve)));
    if (broken || signal?.aborted) throw new HttpError(507, "The file could not be written.");
    return size;
  }

  async function upload(request, id, what, n) {
    if (reason) throw new HttpError(503, reason);
    const item = need(id);
    await makeFolder(folderOf(item));
    if ((await freeBytes(root)) < SPARE) throw new HttpError(507, "The disk of the server is full.");
    const temp = join(folderOf(item), `${randomBytes(6).toString("hex")}.up`);
    try {
      if (what === "file") {
        if (item.kind !== "ebook") throw new HttpError(400, "Only books are sent like this.");
        if (item.status === "done") return;
        await halt(item);
        const size = await take(request, temp, BOOK);
        if (!size) throw new HttpError(400, "That file is empty.");
        await rename(temp, join(folderOf(item), "file"));
        item.receivedBytes = item.totalBytes = size;
        return finish(item, "done");
      }
      await take(request, temp, what === "page" ? PAGE : COVER);
      const file = await openFile(temp, "r");
      const { buffer, bytesRead } = await file.read(Buffer.alloc(64), 0, 64, 0).finally(() => file.close());
      const type = pictureType(buffer.subarray(0, bytesRead));
      if (!type) throw new HttpError(400, "That is not a picture.");
      const { size } = await stat(temp);
      if (what === "poster") {
        await rename(temp, join(folderOf(item), "poster"));
        item.posterType = type;
        state.save();
        return notice("changed", item);
      }
      const page = item.pages?.[n];
      if (!page) throw new HttpError(404, "That chapter has no such page.");
      const before = page.type ? page.bytes : 0;
      await rename(temp, join(folderOf(item), `${n}.page`));
      Object.assign(page, { type, bytes: size });
      item.receivedBytes += size - before;
      if (item.status !== "done" && !missing(item) && !jobs.has(item.id)) settle(item);
      else {
        state.save();
        notice("progress", item);
      }
    } finally {
      await remove(temp);
    }
  }

  // --- at the start ---

  if (!reason)
    for (const item of items) {
      const part = join(folderOf(item), "file.part");
      for (const name of await readdir(folderOf(item)).catch(() => [])) if (name.endsWith(".up")) await remove(join(folderOf(item), name));
      if (item.kind === "manga") item.receivedBytes = item.pages.reduce((sum, p) => sum + (p.type ? p.bytes : 0), 0);
      else if (item.status !== "done") {
        item.receivedBytes = (await stat(part).catch(() => ({ size: 0 }))).size;
        if (item.totalBytes && item.receivedBytes > item.totalBytes) {
          await truncate(part, 0);
          item.receivedBytes = 0;
        }
      }
      if (item.status === "downloading") item.status = "queued";
    }
  next();

  return {
    on: !reason,
    source(address) {
      const item = items.find((i) => `saved://${i.id}` === address && i.kind === "video" && i.status === "done");
      return item ? fileSource(address, join(folderOf(item), "file")) : null;
    },
    upload,
    async serve(request, response, id, what, n, download) {
      const item = need(id);
      if (what === "poster") {
        if (!item.posterType) throw new HttpError(404, "There is no cover.");
        return sendFile(request, response, join(folderOf(item), "poster"), { type: item.posterType, name: "cover" });
      }
      if (what === "page") {
        const page = item.pages?.[n];
        if (!page?.type) throw new HttpError(404, "That page is not here.");
        return sendFile(request, response, join(folderOf(item), `${n}.page`), { type: page.type, name: `page ${n + 1}` });
      }
      if (item.kind === "manga" || item.status !== "done") throw new HttpError(404, "That file is not here.");
      const ending = item.kind === "video" ? (item.ending ?? "mp4") : item.format;
      const type = item.kind === "video" ? (VIDEO_TYPES[ending] ?? "video/mp4") : BOOK_TYPES[ending];
      const part = item.episode === null ? null : `S${String(item.season ?? 1).padStart(2, "0")}E${String(item.episode).padStart(2, "0")}`;
      return sendFile(request, response, join(folderOf(item), "file"), { type, name: `${fileName([item.title, part].filter(Boolean).join(" "))}.${ending}`, download });
    },
    async route(method, path, body) {
      if (method === "GET" && path === "/api/saved")
        return { on: !reason, reason, limitBytes: limit, usedBytes: used(), freeBytes: reason ? 0 : await freeBytes(root), items: [...items].sort((a, b) => b.startedAt - a.startedAt).map(shown) };
      if (method !== "POST") return null;
      if (path === "/api/saved/add") {
        if (reason) throw new HttpError(503, reason);
        return shown(add(body));
      }
      if (!["/api/saved/pause", "/api/saved/resume", "/api/saved/remove"].includes(path)) return null;
      if (reason && !path.endsWith("remove")) throw new HttpError(503, reason);
      const ids = Array.isArray(body.ids) ? body.ids : [body.id];
      if (ids.length > MAX_ITEMS) throw new HttpError(400, "Those are too many.");
      const chosen = [...new Set(ids)].map(need);
      for (const item of chosen) {
        if (path.endsWith("/resume")) {
          if (item.status === "done") continue;
          if (ids.length === 1) readSource(body, item);
          if (item.status !== "downloading" || !jobs.has(item.id)) queue(item);
        } else if (path.endsWith("/pause")) {
          if (item.status === "done") continue;
          item.status = "paused";
          await halt(item);
          finish(item, "paused");
        } else {
          items.splice(items.indexOf(item), 1);
          await halt(item);
          await state.save();
          await remove(folderOf(item));
        }
      }
      if (path.endsWith("/remove")) {
        tell({ t: "saved", event: "changed" });
        next();
      }
      return { ok: true };
    },
    async stop() {
      closing = true;
      const all = [...jobs.values()];
      for (const job of all) job.stop();
      await Promise.all(all.map((job) => job.done));
      await state.save();
    },
  };
}

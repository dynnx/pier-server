// The torrent engine. It runs as a process of its own, started by index.js with Node's permission
// switch: it can write in the torrent folder and nowhere else, it can't start programs, and every
// connection goes through the rules below, which know public addresses only. The server asks for
// things with messages and reads the bytes from a small web server on this computer.
import dgram from "node:dgram";
import dns from "node:dns";
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile, open as openFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { join } from "node:path";
import { drained } from "../files.js";
import { addressKind } from "../guard.js";

const { folder, token, limit, loopback, upload, idle } = JSON.parse(process.env.HARBOR_ENGINE);

// --- addresses ---

// `loopback` is only for the tests, where the other side of a torrent runs on this computer.
const fits = (ip) => addressKind(ip) === "public" || (loopback && ip === "127.0.0.1");
const refusal = (host) => Object.assign(new Error(`${host} is not on the public internet.`), { code: "EBLOCKED" });

/** Names are looked up here, so the address that was checked is the one that is used. */
function lookup(host, options, done) {
  if (typeof options === "function") [options, done] = [{}, options];
  const opts = typeof options === "object" && options ? options : { family: options };
  dns.lookup(host, { family: opts.family ?? 0, hints: opts.hints, all: true }, (error, found) => {
    if (error) return done(error);
    const good = found.filter(({ address }) => fits(address));
    if (!good.length) return done(refusal(host));
    if (opts.all) done(null, good);
    else done(null, good[0].address, good[0].family);
  });
}

// Every TCP connection of this process ends up in this one function: peers, trackers, web seeds.
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guarded(...args) {
  // net.connect hands over its arguments already sorted, as one list.
  const sorted = Array.isArray(args[0]) ? args[0] : args;
  const options = typeof sorted[0] === "object" && sorted[0] ? { ...sorted[0] } : { port: sorted[0], host: typeof sorted[1] === "string" ? sorted[1] : "localhost" };
  const done = sorted.findLast((a) => typeof a === "function");
  const host = String(options.host || "localhost");
  if (options.path || options.fd !== undefined || (net.isIP(host) && !fits(host))) {
    process.nextTick(() => this.destroy(refusal(options.path ? "That" : host)));
    return this;
  }
  options.lookup = lookup;
  return connect.call(this, options, ...(done ? [done] : []));
};

// The same for UDP: trackers and the DHT.
const sendTo = dgram.Socket.prototype.send;
dgram.Socket.prototype.send = function guarded(...args) {
  const done = typeof args.at(-1) === "function" ? args.pop() : () => {};
  const at = typeof args.at(-1) === "string" ? args.length - 1 : -1;
  if (at < 0) return process.nextTick(done, refusal("localhost"));
  const go = (error, ip) => {
    if (error || !fits(ip)) return done(error ?? refusal(args[at]));
    args[at] = ip;
    try {
      sendTo.call(this, ...args, done);
    } catch (problem) {
      done(problem); // closed in the meantime, or port 0
    }
  };
  if (net.isIP(args[at])) process.nextTick(go, null, args[at]);
  else lookup(args[at], { family: 4 }, go);
};
dgram.Socket.prototype.connect = () => {
  throw refusal("That");
};
dgram.Socket.prototype.addMembership = () => {
  throw refusal("That");
};

// --- the library ---

const { WebTorrent, parseTorrent } = await import("./library.js");

// Nobody outside can call this process. Other people are called from here, which is how it is
// behind nearly every home router anyway.
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function inside(port, ...rest) {
  const done = rest.findLast((a) => typeof a === "function");
  return listen.call(this, Number(port) || 0, "127.0.0.1", ...(done ? [done] : []));
};

const client = new WebTorrent({
  utp: false,
  lsd: false,
  natUpnp: false,
  natPmp: false,
  maxConns: 60,
  uploadLimit: upload,
  dht: loopback ? false : {},
  // Where this computer is on the home network is nobody's business.
  tracker: { wrtc: false },
});
client.on("error", (error) => {
  // One bad torrent ends here too, and it has told its own story already.
  if (client.destroyed) {
    process.send({ t: "gone", message: error.message });
    process.exit(1);
  }
});

// --- pieces on disk ---

const SAFE_FREE = 1024 ** 3; // always left free on the disk
/** hash -> what is known of a torrent, also when it is not running */
const known = new Map();
let clock = Date.now();
const now = () => (clock = Math.max(clock + 1, Date.now())); // so two things never happened at the same time

const folderOf = (hash) => join(folder, hash);
const pieceName = (index) => `${index}.p`;

async function readPieces(hash) {
  const sizes = new Map();
  for (const name of await readdir(folderOf(hash)).catch(() => [])) {
    const index = /^(\d{1,7})\.p$/.exec(name);
    if (index) sizes.set(Number(index[1]), (await stat(join(folderOf(hash), name)).catch(() => ({ size: 0 }))).size);
    else if (name.endsWith(".tmp")) await rm(join(folderOf(hash), name), { force: true });
  }
  return sizes;
}

/** Bytes that were let in and are still being written. */
let coming = 0;
const total = () => {
  let sum = coming;
  for (const entry of known.values()) sum += entry.bytes;
  return sum;
};

/** One file for each piece, named by its number. The names inside a torrent never touch the disk. */
class Pieces {
  constructor(chunkLength, { entry }) {
    this.chunkLength = chunkLength;
    this.entry = entry;
  }
  put(index, bytes, done = () => {}) {
    const { entry } = this;
    const path = join(folderOf(entry.hash), pieceName(index));
    (async () => {
      await makeRoom(bytes.length, entry);
      try {
        await writeFile(`${path}.tmp`, bytes, { mode: 0o600 });
        await rename(`${path}.tmp`, path);
      } finally {
        coming -= bytes.length;
      }
      entry.bytes += bytes.length - (entry.pieces.get(index)?.size ?? 0);
      entry.pieces.set(index, { size: bytes.length, used: now() });
    })().then(
      () => done(null),
      (error) => {
        entry.error = error.code === "ENOSPC" ? "The disk of the server is full." : error.message;
        done(error);
      },
    );
  }
  get(index, options, done) {
    if (typeof options === "function") [options, done] = [null, options];
    const piece = this.entry.pieces.get(index);
    if (!piece) return queueMicrotask(() => done(new Error("not here")));
    piece.used = now();
    const offset = options?.offset ?? 0;
    const length = options?.length ?? piece.size - offset;
    (async () => {
      const file = await openFile(join(folderOf(this.entry.hash), pieceName(index)), "r");
      try {
        const bytes = Buffer.allocUnsafe(length);
        const { bytesRead } = await file.read(bytes, 0, length, offset);
        if (bytesRead !== length) throw new Error("not whole");
        return bytes;
      } finally {
        await file.close();
      }
    })().then((bytes) => done(null, bytes), done);
  }
  close(done = () => {}) {
    queueMicrotask(() => done(null));
  }
  destroy(done = () => {}) {
    queueMicrotask(() => done(null));
  }
}

let making = Promise.resolve();
/** Waits its turn, then throws away what was used longest ago until `bytes` fit. */
function makeRoom(bytes, entry) {
  const turn = making.then(async () => {
    const free = async () => {
      const disk = await statfs(folder);
      return disk.bavail * disk.bsize - SAFE_FREE;
    };
    const tight = async () => (limit > 0 && total() + bytes > limit) || (await free()) < bytes;
    while (await tight()) {
      const stored = [...known.values()].filter((e) => !e.torrent && e !== entry && e.bytes).sort((a, b) => a.used - b.used)[0];
      if (stored) {
        await drop(stored);
        continue;
      }
      // Only torrents in use are left: pieces nobody is near.
      let oldest = null;
      for (const e of known.values())
        for (const [index, piece] of e.pieces)
          if ((!oldest || piece.used < oldest.piece.used) && !near(e, index)) oldest = { e, index, piece };
      if (!oldest) throw Object.assign(new Error("no room"), { code: "ENOSPC" });
      await forget(oldest.e, oldest.index);
    }
    coming += bytes;
  });
  making = turn.catch(() => {});
  return turn;
}

async function forget(entry, index) {
  const { torrent } = entry;
  entry.bytes -= entry.pieces.get(index).size;
  entry.pieces.delete(index);
  if (torrent && !torrent.destroyed && torrent.bitfield?.get(index)) {
    torrent._markUnverified(index);
    torrent._reservations[index] = [];
  }
  await rm(join(folderOf(entry.hash), pieceName(index)), { force: true });
}

const leaving = new Map();
function drop(entry) {
  known.delete(entry.hash);
  const work = stop(entry)
    .then(() => rm(folderOf(entry.hash), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    .finally(() => leaving.delete(entry.hash));
  leaving.set(entry.hash, work);
  return work;
}

/** Ends the connections and keeps the pieces. */
async function stop(entry) {
  const { torrent } = entry;
  entry.torrent = null;
  entry.paused = false;
  for (const reader of entry.readers) reader.wake();
  if (torrent && !torrent.destroyed) await new Promise((resolve) => torrent.destroy({}, resolve));
}

// --- what to fetch ---

const AHEAD = 48 * 1024 * 1024;
const windowOf = (entry) => (limit > 0 ? Math.min(AHEAD, Math.max(limit / 4, entry.pieceLength)) : AHEAD);

/** The pieces that are wanted: what is being read, then what comes after, then the rest of a file. */
function wanted(entry) {
  const list = [];
  for (const reader of entry.readers) {
    const ahead = Math.max(1, Math.ceil(windowOf(entry) / entry.pieceLength));
    list.push({ from: reader.piece, to: Math.min(reader.last, reader.piece + ahead), priority: 2 });
  }
  for (const idx of entry.whole) {
    const file = entry.files[idx];
    if (limit > 0 && file.length > limit * 0.9) continue;
    list.push({ ...span(entry, file), priority: 0 });
  }
  return list;
}
const span = (entry, file) => ({
  from: Math.floor(file.offset / entry.pieceLength),
  to: Math.floor((file.offset + Math.max(1, file.length) - 1) / entry.pieceLength),
});
const near = (entry, index) => entry.torrent && wanted(entry).some((w) => index >= w.from && index <= w.to);

function choose(entry) {
  const { torrent } = entry;
  if (!torrent?.ready || torrent.destroyed) return;
  torrent._selections.clear();
  for (const { from, to, priority } of wanted(entry)) torrent._select(from, to, priority, null, true);
  torrent._updateSelections();
}

class Reader {
  constructor(entry, start, end) {
    this.entry = entry;
    this.at = start;
    this.end = end;
    this.last = Math.floor(end / entry.pieceLength);
    this.open = true;
    this.wake = () => {};
    entry.readers.add(this);
    this.piece = -1;
    this.move();
  }
  move() {
    const piece = Math.floor(this.at / this.entry.pieceLength);
    if (piece === this.piece) return;
    this.piece = piece;
    const { torrent } = this.entry;
    choose(this.entry);
    if (torrent?.ready && !torrent.destroyed && !torrent.bitfield.get(piece)) torrent.critical(piece, piece);
  }
  /** The next bytes, at most 1 MB, or null when there are no more. Waits for the people who have them. */
  async next() {
    const { entry } = this;
    while (this.open && this.at <= this.end) {
      this.move();
      const { torrent } = entry;
      if (!torrent || torrent.destroyed) throw new Error(entry.error || "stopped");
      if (torrent.bitfield.get(this.piece)) {
        const offset = this.at - this.piece * entry.pieceLength;
        const length = Math.min(this.end - this.at + 1, entry.pieceLength - offset, 1024 * 1024);
        const bytes = await new Promise((resolve, reject) => torrent.store.get(this.piece, { offset, length }, (error, b) => (error ? reject(error) : resolve(b))));
        this.at += length;
        entry.used = now();
        return bytes;
      }
      // Told by the torrent, and looked at again now and then in case it was told too early.
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    return null;
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.wake();
    this.entry.readers.delete(this);
    this.entry.used = now();
    choose(this.entry);
  }
}

// --- torrents ---

const text = (value, length = 300) => String(value ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, length);

/** Refuses lists that can't be real before anything is made from them. */
function checkList(torrent) {
  const whole = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!whole(torrent.pieceLength) || torrent.pieceLength < 1024 || torrent.pieceLength > 128 * 1024 * 1024) throw new Error("This torrent is damaged.");
  if (!torrent.files?.length || torrent.files.length > 50_000 || !torrent.files.every((f) => whole(f.length)) || !whole(torrent.length)) throw new Error("This torrent is damaged.");
  if (torrent.pieces.length !== Math.ceil(torrent.length / torrent.pieceLength)) throw new Error("This torrent is damaged.");
}

function listOf(torrent) {
  const root = `${torrent.name}`;
  return torrent.files.map((file, idx) => {
    const path = file.path.split(/[\\/]+/).filter((part) => part && part !== "." && part !== "..");
    if (path.length > 1 && path[0] === root) path.shift();
    return { idx, name: text(path.at(-1) ?? `file ${idx}`), path: text(path.join("/"), 1000), length: file.length, offset: file.offset };
  });
}

const aboutOf = (entry) =>
  JSON.stringify({ name: entry.name, total: entry.total, pieceLength: entry.pieceLength, files: entry.files, used: entry.used });
const saveAbout = (entry) => writeFile(join(folderOf(entry.hash), "about.json"), aboutOf(entry), { mode: 0o600 }).catch(() => {});

const newEntry = (hash) => ({
  hash, name: "", total: 0, pieceLength: 0, files: [], used: now(), bytes: 0,
  pieces: new Map(), readers: new Set(), whole: new Set(), torrent: null, paused: false, error: "",
});

for (const hash of await readdir(folder)) {
  if (!/^[0-9a-f]{40}$/.test(hash)) continue;
  try {
    const about = JSON.parse(await readFile(join(folderOf(hash), "about.json"), "utf8"));
    const entry = { ...newEntry(hash), name: about.name, total: about.total, pieceLength: about.pieceLength, files: about.files, used: about.used };
    for (const [index, size] of await readPieces(hash)) {
      entry.pieces.set(index, { size, used: about.used });
      entry.bytes += size;
    }
    known.set(hash, entry);
  } catch {
    await rm(folderOf(hash), { recursive: true, force: true });
  }
}

const starting = new Map();

/** Connects to the people of a torrent. Ends when its list of files is known. */
function run(hash, source) {
  if (leaving.has(hash)) return leaving.get(hash).then(() => run(hash, source));
  const entry = known.get(hash) ?? newEntry(hash);
  if (entry.torrent?.ready) return Promise.resolve(entry);
  if (starting.has(hash)) return starting.get(hash);
  const work = (async () => {
    const meta = join(folderOf(hash), "meta.torrent");
    const saved = await readFile(meta).catch(() => null);
    entry.error = "";
    const bits = new Uint8Array(Math.ceil(Math.ceil(entry.total / (entry.pieceLength || 1)) / 8));
    for (const [index, { size }] of entry.pieces) {
      const full = Math.min(entry.pieceLength, entry.total - index * entry.pieceLength);
      if (size === full) bits[index >> 3] |= 128 >> (index & 7);
    }
    if (!saved && !source) throw new Error("This torrent is not here any more.");
    await mkdir(folderOf(hash), { recursive: true, mode: 0o700 });
    const torrent = client.add(saved ?? source.torrent ?? source.magnet, {
      deselect: true,
      store: Pieces,
      storeOpts: { entry },
      storeCacheSlots: 0,
      announce: source?.trackers ?? [],
      uploads: 4,
      ...(saved && entry.total ? { bitfield: bits } : {}),
    });
    entry.torrent = torrent;
    torrent.on("warning", () => {});
    torrent.on("verified", () => {
      for (const reader of entry.readers) reader.wake();
    });
    torrent.on("close", () => {
      if (entry.torrent === torrent) entry.torrent = null;
      for (const reader of entry.readers) reader.wake();
    });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Object.assign(new Error("Nobody who has this torrent answered. Try another source."), { late: true })), source?.wait ?? 60_000);
        const done = (how) => (value) => {
          clearTimeout(timer);
          how(value);
        };
        torrent.once("error", done(reject));
        torrent.once("close", done(() => reject(new Error("stopped"))));
        torrent.once("metadata", () => {
          try {
            checkList(torrent);
          } catch (error) {
            done(reject)(error);
          }
        });
        torrent.once("ready", done(resolve));
      });
      torrent.on("error", (error) => (entry.error ||= error.message));
      entry.name = text(torrent.name);
      entry.total = torrent.length;
      entry.pieceLength = torrent.pieceLength;
      entry.files = listOf(torrent);
      known.set(hash, entry);
      if (!saved) await writeFile(meta, torrent.torrentFile, { mode: 0o600 });
      entry.used = now();
      await saveAbout(entry);
      choose(entry);
      return entry;
    } catch (error) {
      await stop(entry);
      if (!known.has(hash)) await rm(folderOf(hash), { recursive: true, force: true });
      throw error;
    }
  })().finally(() => starting.delete(hash));
  starting.set(hash, work);
  return work;
}

// Nobody is watching any more: leave the torrent, keep the pieces.
setInterval(() => {
  for (const entry of known.values())
    if (entry.torrent?.ready && !entry.readers.size && Date.now() - entry.used > idle && !busy(entry)) {
      saveAbout(entry);
      stop(entry).catch(() => {});
    }
}, Math.min(10_000, idle)).unref();

/** A file that has to come completely is still coming. */
function busy(entry) {
  if (entry.paused) return false;
  if (!entry.torrent?.downloadSpeed) return false;
  return [...entry.whole].some((idx) => progress(entry, idx) < 1);
}

/** How much of one file is here, 0 to 1. */
function progress(entry, idx) {
  const file = entry.files[idx];
  if (!file?.length) return 1;
  const { from, to } = span(entry, file);
  let have = 0;
  for (let i = from; i <= to; i += 1) {
    if (!entry.pieces.has(i)) continue;
    const start = Math.max(i * entry.pieceLength, file.offset);
    have += Math.min((i + 1) * entry.pieceLength, file.offset + file.length) - start;
  }
  return have / file.length;
}

const stateOf = (entry) => (entry.error ? "error" : entry.paused ? "paused" : entry.torrent?.ready ? "live" : starting.has(entry.hash) ? "initializing" : "stored");
const need = (hash) => {
  const entry = known.get(hash);
  if (!entry) throw new Error("This torrent is not here any more.");
  return entry;
};
const shown = (entry) => ({ info_hash: entry.hash, name: entry.name, files: entry.files.map(({ idx, name, path, length }) => ({ idx, name, path, length })) });

const orders = {
  async add({ magnet, torrent, trackers, wait }) {
    const parsed = await parseTorrent(torrent ? Buffer.from(torrent, "base64") : magnet);
    const hash = parsed?.infoHash;
    if (!/^[0-9a-f]{40}$/.test(hash ?? "")) throw new Error("This torrent has no valid name.");
    const before = known.has(hash);
    return { ...shown(await run(hash, { magnet, torrent: torrent && Buffer.from(torrent, "base64"), trackers, wait })), already_managed: before };
  },
  async select({ hash, idx, full }) {
    const entry = await run(hash);
    if (!entry.files[idx]) throw new Error("That file is not in this torrent.");
    entry.whole = new Set(full ? [idx] : []);
    entry.used = now();
    choose(entry);
  },
  list: () => ({
    used: total(),
    dht: client.dht ? (client.dht.nodes?.count?.() ?? 0) : 0,
    items: [...known.values()].sort((a, b) => b.used - a.used).map((entry) => ({
      infoHash: entry.hash,
      name: entry.name,
      downloaded: entry.bytes,
      total: entry.total,
      downloadSpeed: Math.round(entry.torrent?.downloadSpeed ?? 0),
      uploadSpeed: Math.round(entry.torrent?.uploadSpeed ?? 0),
      peers: entry.torrent?.numPeers ?? 0,
      finished: entry.total > 0 && entry.bytes >= entry.total,
      paused: entry.paused,
      state: stateOf(entry),
    })),
  }),
  stats({ hash, idx }) {
    const entry = need(hash);
    const file = entry.files[idx];
    const part = file ? progress(entry, idx) : entry.total ? entry.bytes / entry.total : 0;
    return {
      peers: entry.torrent?.numPeers ?? 0,
      unchoked: entry.torrent?.wires.filter((w) => !w.peerChoking).length ?? 0,
      downloaded: entry.bytes,
      downloadSpeed: Math.round(entry.torrent?.downloadSpeed ?? 0),
      uploadSpeed: Math.round(entry.torrent?.uploadSpeed ?? 0),
      streamProgress: part,
      streamLen: file?.length ?? entry.total,
      peerSearchRunning: Boolean(entry.torrent) && !entry.paused && part < 1,
      finished: part >= 1,
      state: stateOf(entry),
    };
  },
  pause({ hash }) {
    const entry = need(hash);
    entry.paused = true;
    entry.torrent?.pause();
    for (const wire of [...(entry.torrent?.wires ?? [])]) wire.destroy();
  },
  async resume({ hash }) {
    const entry = await run(hash);
    entry.paused = false;
    entry.torrent.resume();
    entry.torrent.discovery?.tracker?.update?.();
    choose(entry);
  },
  async remove({ hash }) {
    if (known.has(hash)) await drop(known.get(hash));
  },
  async clear() {
    for (const entry of [...known.values()]) if (!entry.readers.size) await drop(entry);
  },
  async stop() {
    for (const entry of known.values()) await saveAbout(entry);
    setImmediate(() => process.exit(0));
  },
};

process.on("message", async ({ id, order, ...rest }) => {
  try {
    process.send({ id, value: (await orders[order](rest)) ?? null });
  } catch (error) {
    process.send({ id, error: error.message, late: error.late === true });
  }
});
process.on("disconnect", () => process.exit(0));

// --- bytes ---

const server = http.createServer(async (request, response) => {
  const asked = /^\/([\w-]+)\/([0-9a-f]{40})\/(\d{1,6})$/.exec(request.url);
  if (asked?.[1] !== token) return response.writeHead(404).end();
  let entry;
  try {
    entry = await run(asked[2]);
  } catch {
    return response.writeHead(503).end();
  }
  const file = entry.files[Number(asked[3])];
  if (!file?.length) return response.writeHead(404).end();
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  let start = 0;
  let end = file.length - 1;
  if (range?.[1]) {
    start = Number(range[1]);
    if (range[2]) end = Math.min(end, Number(range[2]));
  } else if (range?.[2]) start = Math.max(0, file.length - Number(range[2]));
  if (start > end) return response.writeHead(416, { "content-range": `bytes */${file.length}` }).end();
  response.writeHead(range ? 206 : 200, {
    "accept-ranges": "bytes",
    "content-type": "application/octet-stream",
    "content-length": end - start + 1,
    ...(range ? { "content-range": `bytes ${start}-${end}/${file.length}` } : {}),
  });
  if (request.method === "HEAD") return response.end();
  response.flushHeaders();
  const reader = new Reader(entry, file.offset + start, file.offset + end);
  response.once("close", () => reader.close());
  response.on("error", () => {});
  try {
    for (let bytes = await reader.next(); bytes; bytes = await reader.next())
      if (!response.write(bytes) && reader.open) await drained(response);
    if (reader.open) response.end();
  } catch {
    response.destroy();
  } finally {
    reader.close();
  }
});
server.listen(0, () => process.send({ t: "ready", port: server.address().port }));

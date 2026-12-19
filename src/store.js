// What the app saves: settings, profiles, library and keys. One encrypted file for each name, with
// a revision, so two browsers can't silently overwrite each other.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { makeFolder, readIfThere, remove, writeSafe } from "./files.js";

const MAGIC = Buffer.from("HBR1");
const MAX_NAME = 1024;
const MAX_VALUE = 12 * 1024 * 1024;
const MAX_TOTAL = 400 * 1024 * 1024;
const MAX_NAMES = 50_000;
const TOMBSTONE_DAYS = 90;

export class LimitError extends Error {}

export async function readKey(data) {
  const path = join(data, "secret.key");
  const saved = await readIfThere(path);
  if (saved) {
    const key = Buffer.from(saved.toString("utf8").trim(), "hex");
    if (key.length !== 32) throw new Error(`${path} is damaged. Put back the copy from your backup.`);
    return key;
  }
  const files = await readdir(join(data, "store")).catch(() => []);
  if (files.some((name) => name.endsWith(".bin")))
    throw new Error(`${path} is missing, so the saved data can't be read. Put it back from your backup.`);
  const key = randomBytes(32);
  await writeSafe(path, `${key.toString("hex")}\n`);
  return key;
}

const fileFor = (name) => `${createHash("sha256").update(name).digest("hex")}.bin`;

export function seal(key, file, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(file));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function unseal(key, file, bytes) {
  if (!bytes.subarray(0, 4).equals(MAGIC)) throw new Error("unknown format");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(4, 16));
  cipher.setAAD(Buffer.from(file));
  cipher.setAuthTag(bytes.subarray(16, 32));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(32)), cipher.final()]).toString("utf8"));
}

export async function openStore(data, { now = Date.now, log = console } = {}) {
  const folder = join(data, "store");
  await makeFolder(folder);
  const key = await readKey(data);
  /** name -> { rev, value (null when removed), at } */
  const items = new Map();
  const events = new EventEmitter();
  events.setMaxListeners(0);
  let rev = 0;
  let total = 0;
  const size = (name, value) => name.length + (value?.length ?? 0);

  for (const file of await readdir(folder)) {
    const path = join(folder, file);
    if (file.endsWith(".tmp")) {
      await remove(path);
      continue;
    }
    if (!file.endsWith(".bin")) continue;
    let item;
    try {
      item = unseal(key, file, await readIfThere(path));
      if (fileFor(item.n) !== file) throw new Error("wrong name");
    } catch {
      // Kept on disk, so a backup of the key can still bring it back.
      log.warn(`A saved item could not be read and was skipped: ${file}`);
      continue;
    }
    rev = Math.max(rev, item.r);
    if (item.v === null && now() - item.t > TOMBSTONE_DAYS * 86_400_000) {
      await remove(path);
      continue;
    }
    items.set(item.n, { rev: item.r, value: item.v, at: item.t });
    total += size(item.n, item.v);
  }

  // One write at a time for each name, and only the newest of the ones that wait.
  const waiting = new Map();
  function save(name) {
    const spot = waiting.get(name);
    if (!spot) {
      const fresh = { now: null, next: null };
      waiting.set(name, fresh);
      return (fresh.now = put(name, fresh));
    }
    spot.next ??= spot.now
      .catch(() => {})
      .then(() => {
        spot.now = spot.next;
        spot.next = null;
        return put(name, spot);
      });
    return spot.next;
  }

  async function put(name, spot) {
    const item = items.get(name);
    const file = fileFor(name);
    try {
      await writeSafe(join(folder, file), seal(key, file, { n: name, r: item.rev, t: item.at, v: item.value }));
    } finally {
      if (!spot.next) waiting.delete(name);
    }
  }

  /**
   * base is the revision the writer last saw (0 for a new name). When something newer is here,
   * nothing is written and the newer value comes back, so the browser can join the two.
   */
  async function write(name, value, base, from) {
    if (typeof name !== "string" || !name || name.length > MAX_NAME) throw new LimitError("That name is too long.");
    if (value !== null && typeof value !== "string") throw new LimitError("Only text can be saved.");
    if ((value?.length ?? 0) > MAX_VALUE) throw new LimitError("That is too big to save.");
    const old = items.get(name);
    if ((old?.rev ?? 0) !== base) {
      // The same text twice is not a conflict.
      if (old && old.value === value) return { ok: true, rev: old.rev };
      // Forgotten after a long time, or never here: nothing to lose.
      if (old) return { ok: false, rev: old.rev, value: old.value };
    }
    if (old && old.value === value) return { ok: true, rev: old.rev };
    if (!old && value === null) return { ok: true, rev: 0 };
    const grown = total + size(name, value) - (old ? size(name, old.value) : 0);
    if (grown > MAX_TOTAL || (!old && items.size >= MAX_NAMES)) throw new LimitError("The server's storage for Pier is full.");
    total = grown;
    rev += 1;
    const mine = rev;
    items.set(name, { rev: mine, value, at: now() });
    events.emit("change", { name, rev: mine, value, from });
    await save(name);
    return { ok: true, rev: mine };
  }

  return {
    events,
    write,
    /** Everything, with removed names left out. */
    all: () =>
      Object.fromEntries([...items].filter(([, i]) => i.value !== null).map(([n, i]) => [n, [i.rev, i.value]])),
    get: (name) => items.get(name) ?? null,
    get rev() {
      return rev;
    },
    /** Waits until everything is on disk. */
    settle: async () => {
      while (waiting.size) await Promise.allSettled([...waiting.values()].flatMap((w) => [w.now, w.next]));
    },
  };
}

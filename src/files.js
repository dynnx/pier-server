import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

/** Windows virus scanners hold files open for a moment, so a rename may need a few tries. */
async function retry(work) {
  for (let left = 8; ; left -= 1) {
    try {
      return await work();
    } catch (error) {
      if (left === 0 || !["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(error.code)) throw error;
      await wait(40 * (9 - left));
    }
  }
}

/** The old file or the new one, never half of one. Only the server's own user may read it. */
export async function writeSafe(path, bytes) {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await retry(() => rename(temp, path));
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export const readIfThere = (path) =>
  readFile(path).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });

export const remove = (path) => retry(() => rm(path, { recursive: true, force: true }));
export const makeFolder = (path) => mkdir(path, { recursive: true, mode: 0o700 });

/** Waits until a stream that is full takes more, or is closed. Leaves no listeners behind. */
export const drained = (stream) =>
  new Promise((resolve) => {
    const done = () => {
      stream.off("drain", done);
      stream.off("close", done);
      resolve();
    };
    stream.on("drain", done);
    stream.on("close", done);
    if (stream.destroyed) done();
  });

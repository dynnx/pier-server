// A small list the server keeps for itself, in one encrypted file. It can hold addresses with a
// sign-in in them, so it is sealed with the same key as the settings.
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { readIfThere, writeSafe } from "./files.js";
import { readKey, seal, unseal } from "./store.js";

export async function openSealed(data, name, empty, log = console) {
  const path = join(data, name);
  const key = await readKey(data);
  let value = empty;
  const bytes = await readIfThere(path);
  if (bytes) {
    try {
      value = { ...empty, ...unseal(key, name, bytes) };
    } catch {
      log.warn(`${name} could not be read and was put aside as ${name}.damaged.`);
      await rename(path, `${path}.damaged`);
    }
  }
  let busy = null;
  let again = false;
  async function write() {
    do {
      again = false;
      await writeSafe(path, seal(key, name, value)).catch((error) => log.error(`Saving ${name} failed: ${error.code ?? error.name}`));
    } while (again);
    busy = null;
  }
  return {
    value,
    /** Writes what is in `value` now. Calls that come while it writes become one more write. */
    save() {
      again = true;
      busy ??= write();
      return busy;
    },
  };
}

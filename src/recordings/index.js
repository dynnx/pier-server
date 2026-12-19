// Live channels recorded on the server: now, or at the time of a program. The plans are kept, so
// a restart of the server changes nothing about them.
import { randomBytes } from "node:crypto";
import { rename, stat, truncate } from "node:fs/promises";
import { join } from "node:path";
import { makeFolder, remove } from "../files.js";
import { HttpError } from "../http.js";
import { fileName, fileSource, freeBytes, sendFile, SPARE } from "../local.js";
import { openSealed } from "../sealed.js";
import { cleanRequestHeaders } from "../upstream.js";
import { createCapture, lengthOf, repack } from "./capture.js";

const LONGEST = 12 * 3600; // seconds
const MINUTE = 60_000;
const KEEP_MISSED = 7 * 24 * 3_600_000;
const MAX_PLANS = 500;

const words = (value, length = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, length) : null);
const number = (value, fallback, min, max) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const two = (n) => String(n).padStart(2, "0");

/** "Channel - Program - 2026-12-19 20-15" */
function nameFor({ channelName, programTitle, startedAtMs }) {
  const d = new Date(startedAtMs);
  const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}`;
  return fileName([channelName, programTitle, when].filter(Boolean).join(" - "), when);
}

export async function createRecordings({ config, upstream, addons, hasFfmpeg, tell = () => {}, log = console, tick = 1000, capture: options = {} }) {
  const reason = !config.recordings
    ? "Recording is switched off on this server (HARBOR_RECORDINGS)."
    : !hasFfmpeg
      ? "Recording needs ffmpeg, and it isn't installed on the server."
      : "";
  const folder = join(config.files, "recordings");
  const state = await openSealed(config.data, "recordings.bin", { plans: [], running: [], finished: [] }, log);
  const { plans, running, finished } = state.value;
  const capture = reason ? null : await createCapture({ ffmpeg: config.ffmpeg, log, ...options });
  if (!reason) await makeFolder(folder);
  /** id -> what is going on right now for something in `running` */
  const live = new Map();
  /** Recordings that ended without anything in them, shown for a while. */
  const failed = [];
  let closing = false;
  let told = 0;

  const parallel = config.recordingsParallel;
  const limit = config.recordingBytes;
  const used = () => finished.reduce((sum, f) => sum + f.bytes, 0) + running.reduce((sum, r) => sum + r.bytes, 0);
  const changed = () => tell({ t: "recordings", event: "changed" });
  const pathOf = (item) => join(folder, `${item.id}.${item.ending ?? "ts"}`);

  const session = (r, as = "recording", error = null) => ({
    id: r.id,
    url: r.url,
    outputPath: `${nameFor(r)}.${r.ending ?? "ts"}`,
    channelName: r.channelName,
    programTitle: r.programTitle,
    startedAtMs: r.startedAtMs,
    plannedDurationSec: r.durationSec,
    bytesWritten: r.bytes,
    elapsedSec: Math.round(((r.endedAtMs ?? Date.now()) - r.startedAtMs) / 1000),
    state: as,
    error,
  });
  const shownPlan = ({ id, channelName, programTitle, startsAtMs, endsAtMs, padBeforeMin, padAfterMin, channelId, poster, state: s, note }) => ({
    id, channelName, programTitle, startsAtMs, endsAtMs, padBeforeMin, padAfterMin, channelId, poster, state: s, note,
  });
  const shownFile = (f) => ({
    id: f.id,
    url: `recording://${f.id}`,
    path: `${nameFor(f)}.${f.ending}`,
    title: f.programTitle ?? f.channelName,
    channel: f.channelName,
    startedAtMs: f.startedAtMs,
    seconds: f.seconds,
    bytes: f.bytes,
    poster: f.poster,
    note: f.note,
  });

  async function roomLeft() {
    if (limit > 0 && used() >= limit) return "The space for recordings is full.";
    if ((await freeBytes(folder)) < SPARE) return "The disk of the server is full.";
    return "";
  }

  /** Reads what a channel is from a request. */
  function readChannel(body) {
    let url;
    try {
      url = new URL(String(body.url));
    } catch {
      throw new HttpError(400, "That channel has no web address.");
    }
    if (!/^https?:$/.test(url.protocol) || url.href.length > 16_384) throw new HttpError(400, "That channel has no web address.");
    return {
      url: String(body.url),
      headers: cleanRequestHeaders(body.headers, true),
      addon: body.addon === true,
      channelName: words(body.channelName) ?? "Channel",
      programTitle: words(body.programTitle),
      channelId: words(body.channelId, 500),
      poster: words(body.poster, 2000),
    };
  }

  function begin(item) {
    let lastSave = Date.now();
    let full = "";
    const job = capture.start({
      way: item.addon ? addons : upstream,
      url: item.url,
      headers: item.headers,
      path: pathOf(item),
      seconds: item.seconds,
      grew(bytes, seconds) {
        item.bytes += bytes;
        item.seconds = seconds;
        if (limit > 0 && used() >= limit) throw new Error("The space for recordings is full.");
        if (full) throw new Error(full);
        if (Date.now() - lastSave > 10_000) {
          lastSave = Date.now();
          state.save();
          freeBytes(folder).then((free) => free < SPARE && (full = "The disk of the server is full."), () => {});
        }
      },
    });
    live.set(item.id, job);
    job.ended = job.done.then((result) => (closing ? null : end(item, result))).catch((error) => log.error(`A recording could not be finished: ${error.code ?? error.message}`));
    changed();
  }

  async function start(channel, { durationSec, plan = null }) {
    const full = await roomLeft();
    if (full) throw new HttpError(507, full);
    const item = { ...channel, id: plan?.id ?? randomBytes(8).toString("hex"), startedAtMs: Date.now(), durationSec, endsAt: Date.now() + (durationSec || LONGEST) * 1000, bytes: 0, seconds: 0, planned: Boolean(plan) };
    running.push(item);
    if (plan) Object.assign(plan, { state: "recording", note: null });
    begin(item);
    await state.save();
    return item.id;
  }

  async function end(item, { error, lost }) {
    const from = join(folder, `${item.id}.ts`);
    item.bytes = (await stat(from).catch(() => ({ size: 0 }))).size;
    const plan = plans.find((p) => p.id === item.id);
    const drop = (list) => list.includes(item) && list.splice(list.indexOf(item), 1);
    if (!item.bytes) {
      drop(running);
      live.delete(item.id);
      await remove(from);
      const why = error || "The channel did not send anything.";
      if (plan) Object.assign(plan, { state: "missed", note: why });
      else if (!item.dropped) failed.unshift({ session: session({ ...item, endedAtMs: Date.now() }, "error", why), at: Date.now() });
      failed.splice(20);
      await state.save();
      tell({ t: "recordings", event: "error", session: session({ ...item, endedAtMs: Date.now() }, "error", why) });
      return;
    }
    item.seconds = (await lengthOf(config.ffprobe, from)) || item.seconds;
    item.ending = "ts";
    // Only with room for both files next to each other.
    if ((await freeBytes(folder)) > item.bytes + SPARE) {
      const to = join(folder, `${item.id}.part`);
      if (!item.dropped && (await repack(config.ffmpeg, from, to))) {
        const seconds = await lengthOf(config.ffprobe, to);
        if (seconds > item.seconds * 0.95) {
          await rename(to, join(folder, `${item.id}.mkv`));
          Object.assign(item, { ending: "mkv", seconds, bytes: (await stat(join(folder, `${item.id}.mkv`))).size });
          await remove(from);
        }
      }
      await remove(to);
    }
    drop(running);
    live.delete(item.id);
    if (plan) plans.splice(plans.indexOf(plan), 1);
    item.endedAtMs = Date.now();
    const gone = Math.round(lost / MINUTE);
    const file = {
      id: item.id, ending: item.ending, channelName: item.channelName, programTitle: item.programTitle, startedAtMs: item.startedAtMs,
      seconds: Math.round(item.seconds), bytes: item.bytes, poster: item.poster,
      note: error ? `Stopped early: ${error}` : gone > 0 ? `The channel was gone for ${gone} min.` : null,
    };
    if (item.dropped) await remove(join(folder, `${item.id}.${item.ending}`));
    else finished.unshift(file);
    await state.save();
    tell({ t: "recordings", event: "done", session: session(item, "done", error || null) });
  }

  async function look() {
    const now = Date.now();
    for (const item of running) if (now >= item.endsAt) live.get(item.id)?.stop();
    const waiting = plans.filter((p) => p.state === "waiting").sort((a, b) => a.startsAtMs - b.startsAtMs);
    let news = false;
    for (const plan of waiting) {
      const until = plan.endsAtMs + plan.padAfterMin * MINUTE;
      if (now >= until) {
        Object.assign(plan, { state: "missed", note: plan.note ?? "The server was off at that time." });
        news = true;
      } else if (now >= plan.startsAtMs - plan.padBeforeMin * MINUTE) {
        if (running.length >= parallel) {
          news ||= !plan.note;
          plan.note ??= "Waiting for another recording to end.";
          continue;
        }
        const full = await roomLeft();
        if (full) {
          news ||= plan.note !== full;
          plan.note = full;
          continue;
        }
        await start(plan.channel, { durationSec: Math.ceil((until - now) / 1000), plan });
      }
    }
    const old = plans.filter((p) => p.state === "missed" && now - p.endsAtMs > KEEP_MISSED);
    for (const plan of old) plans.splice(plans.indexOf(plan), 1);
    for (let n = failed.length - 1; n >= 0; n -= 1) if (now - failed[n].at > 10 * MINUTE) failed.splice(n, 1);
    if (news || old.length) {
      state.save();
      changed();
    }
    if (running.length && now - told >= 2000) {
      told = now;
      for (const item of running) tell({ t: "recordings", event: "progress", session: session(item) });
    }
  }

  let looking = false;
  const clock = setInterval(() => {
    if (looking || closing) return;
    looking = true;
    look()
      .catch((error) => log.error(`The recorder had a problem: ${error.code ?? error.message}`))
      .finally(() => (looking = false));
  }, tick);

  // What was going on when the server stopped goes on, in the same file.
  if (reason) clearInterval(clock);
  else
    for (const item of [...running]) {
      const path = join(folder, `${item.id}.ts`);
      const { size } = await stat(path).catch(() => ({ size: 0 }));
      item.bytes = size - (size % 188);
      if (size !== item.bytes) await truncate(path, item.bytes);
      if (size) item.seconds = Math.max(item.seconds, await lengthOf(config.ffprobe, path));
      if (Date.now() < item.endsAt) begin(item);
      else live.set(item.id, { stop() {}, ended: end(item, { error: "The server was off.", lost: 0 }) });
    }

  const need = (list, id, message) => {
    const item = list.find((i) => i.id === id);
    if (!item) throw new HttpError(404, message);
    return item;
  };

  async function stop(id, dropped = false) {
    const item = need(running, id, "That recording is not running.");
    item.dropped = dropped;
    live.get(id)?.stop();
    await live.get(id)?.ended;
  }

  return {
    on: !reason,
    source(address) {
      const id = /^recording:\/\/([0-9a-f]{16})$/.exec(address)?.[1];
      const item = finished.find((f) => f.id === id) ?? running.find((r) => r.id === id);
      return item ? fileSource(address, pathOf(item)) : null;
    },
    async serve(request, response, id, download) {
      const item = need(finished, id, "That recording is not here any more.");
      return sendFile(request, response, pathOf(item), { type: item.ending === "mkv" ? "video/x-matroska" : "video/mp2t", name: `${nameFor(item)}.${item.ending}`, download });
    },
    async route(method, path, body) {
      if (method === "GET" && path === "/api/recordings")
        return {
          on: !reason, reason, parallel, limitBytes: limit, usedBytes: used(), freeBytes: reason ? 0 : await freeBytes(folder),
          sessions: [...running.map((r) => session(r)), ...failed.map((f) => f.session)],
          planned: [...plans].sort((a, b) => a.startsAtMs - b.startsAtMs).map(shownPlan),
          finished: finished.map(shownFile),
        };
      if (method !== "POST") return null;
      if (path === "/api/recordings/remove") {
        const bad = failed.findIndex((f) => f.session.id === body.id);
        if (bad >= 0) failed.splice(bad, 1);
        else {
          const item = need(finished, body.id, "That recording is not here any more.");
          await remove(pathOf(item));
          finished.splice(finished.indexOf(item), 1);
        }
        await state.save();
        changed();
        return { ok: true };
      }
      if (path === "/api/recordings/unplan") {
        const plan = need(plans, body.id, "That plan is not here any more.");
        if (plan.state === "recording" && running.some((r) => r.id === plan.id)) await stop(plan.id);
        if (plans.includes(plan)) plans.splice(plans.indexOf(plan), 1);
        await state.save();
        changed();
        return { ok: true };
      }
      if (!["start", "stop", "plan"].includes(path.split("/").at(-1)) || path.split("/").length !== 4) return null;
      if (reason) throw new HttpError(503, reason);
      if (path.endsWith("/stop")) {
        await stop(body.id);
        return { ok: true };
      }
      const channel = readChannel(body);
      if (path.endsWith("/start")) {
        if (running.length >= parallel) throw new HttpError(409, `The server records ${parallel === 1 ? "one channel" : `${parallel} channels`} at the same time. Stop one first.`);
        return { id: await start(channel, { durationSec: Math.round(number(body.durationSec, 0, 0, LONGEST)) }) };
      }
      const { startsAtMs, endsAtMs } = body;
      if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs) || endsAtMs <= startsAtMs) throw new HttpError(400, "That program has no start or end.");
      if (endsAtMs - startsAtMs > LONGEST * 1000) throw new HttpError(400, "That is longer than 12 hours.");
      const padBeforeMin = number(body.padBeforeMin, 1, 0, 60);
      const padAfterMin = number(body.padAfterMin, 5, 0, 180);
      if (endsAtMs + padAfterMin * MINUTE <= Date.now()) throw new HttpError(400, "That program is over.");
      const same = plans.find((p) => p.state !== "missed" && p.startsAtMs === startsAtMs && (channel.channelId ? p.channelId === channel.channelId : p.channel.url === channel.url));
      if (same) return { id: same.id, warning: null };
      if (plans.length >= MAX_PLANS) throw new HttpError(409, "There are too many plans.");
      const plan = {
        id: randomBytes(8).toString("hex"), channel, channelName: channel.channelName, programTitle: channel.programTitle, channelId: channel.channelId,
        poster: channel.poster, startsAtMs, endsAtMs, padBeforeMin, padAfterMin, state: "waiting", note: null,
      };
      const overlap = plans.filter((p) => p.state !== "missed" && p.startsAtMs - p.padBeforeMin * MINUTE < endsAtMs + padAfterMin * MINUTE && startsAtMs - padBeforeMin * MINUTE < p.endsAtMs + p.padAfterMin * MINUTE);
      plans.push(plan);
      await state.save();
      changed();
      return { id: plan.id, warning: overlap.length >= parallel ? `The server records ${parallel} at the same time, and ${overlap.length} others are planned around then.` : null };
    },
    /** The recordings go on when the server starts again. */
    async stop() {
      closing = true;
      clearInterval(clock);
      const jobs = [...live.values()];
      for (const job of jobs) job.stop();
      await Promise.all(jobs.map((job) => job.done));
      await Promise.all(jobs.map((job) => job.ended));
      capture?.close();
      await state.save();
    },
  };
}

// Finds the right file in a torrent with many of them.
const VIDEO = /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mts|wmv|flv|mpe?g|ogv|vob|3gp|divx)$/i;
const EXTRA = /\b(sample|trailer|featurette|extras?|ncop|ncED|creditless|bonus|interview|behind the scenes)\b/i;

export const isVideo = (name) => VIDEO.test(name);

const number = (text) => Number.parseInt(text, 10);

/** The season and episodes a file name speaks of: { season, from, to }, or null. */
export function readEpisode(path) {
  const name = path.split("/").at(-1).replace(/\.\w{2,4}$/, "").replace(/_/g, " ");
  const folder = /(?:^|\/|\b)(?:season|s)[ ._-]?(\d{1,2})\b[^/]*\//i.exec(path);
  const seasonOf = folder ? number(folder[1]) : null;
  let found = /\bs(\d{1,2})[ ._-]*e(?:p)?[ ._-]?(\d{1,4})(?:[ ._-]*(?:-|e|-e|to)[ ._-]*e?(\d{1,4})\b(?!p))?/i.exec(name);
  if (found) return { season: number(found[1]), from: number(found[2]), to: number(found[3] ?? found[2]) };
  found = /\b(\d{1,2})x(\d{2,3})\b/i.exec(name);
  if (found) return { season: number(found[1]), from: number(found[2]), to: number(found[2]) };
  found = /\b(?:episode|ep|e)[ ._-]?(\d{1,4})\b/i.exec(name);
  if (found) return { season: seasonOf, from: number(found[1]), to: number(found[1]) };
  // "[Group] Show - 07 [1080p]": a number on its own that is not a year, a size or a codec.
  const bare = name.replace(/\[[^\]]*\]|\([^)]*\)/g, " ");
  found = /(?:^|\s-\s|\s|\.)(\d{1,4})(?:v\d)?(?=$|[ .])(?![ .]*(?:bit|ch)\b)/gi;
  let last = null;
  for (const match of bare.matchAll(found)) {
    const n = number(match[1]);
    if ((n >= 1900 && n <= 2100) || [264, 265, 480, 720, 1080, 2160].includes(n)) continue;
    last = n;
    if (/-\s$/.test(match[0].slice(0, -match[1].length)) || bare[match.index - 1] === "-") break;
  }
  return last === null ? null : { season: seasonOf, from: last, to: last };
}

/**
 * files: [{ idx, name, path, length }]. Gives the index of the file to play, or -1 when an episode
 * was asked for that is not in this torrent.
 */
export function pickFile(files, { idx, filename, season, episode } = {}) {
  const videos = files.filter((f) => f.length > 0 && VIDEO.test(f.name) && !/(^|\/)\.pad\//.test(f.path));
  const largest = (list) => list.reduce((best, f) => (f.length > (best?.length ?? -1) ? f : best), null)?.idx ?? -1;
  if (Number.isInteger(idx) && videos.some((f) => f.idx === idx)) return idx;
  if (filename) {
    const want = String(filename).split(/[\\/]/).at(-1).toLowerCase();
    const same = videos.find((f) => f.name.toLowerCase() === want);
    if (same) return same.idx;
  }
  if (!videos.length) return -1;
  const real = videos.filter((f) => !EXTRA.test(f.path));
  const list = real.length ? real : videos;
  if (Number.isInteger(episode) && list.length > 1) {
    const told = list.map((f) => ({ f, said: readEpisode(f.path) })).filter((x) => x.said);
    const has = ({ said }) => episode >= said.from && episode <= said.to;
    const exact = told.filter((x) => has(x) && x.said.season === (season ?? x.said.season));
    if (exact.length) return largest(exact.map((x) => x.f));
    // Many packs of one season never say which one.
    const open = told.filter((x) => has(x) && x.said.season === null);
    if (open.length) return largest(open.map((x) => x.f));
    return -1;
  }
  return largest(list);
}

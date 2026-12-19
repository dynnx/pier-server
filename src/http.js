// Small helpers for answering the browser, and the checks every request goes through first.
import { isIP } from "node:net";

export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export function send(response, status, value, headers = {}) {
  const body = JSON.stringify(value);
  response
    .writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
      ...headers,
    })
    .end(body);
}

export async function readJson(request, limit) {
  if (!/^application\/json\b/i.test(request.headers["content-type"] ?? "")) throw new HttpError(415, "Send JSON.");
  const chunks = [];
  let size = 0;
  // Uploads of files may take long, these may not.
  const late = setTimeout(() => request.destroy(), 120_000);
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size > limit) throw new HttpError(413, "That is too big.");
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(late);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {
    // Same answer as below.
  }
  throw new HttpError(400, "That is not valid JSON.");
}

export function cookie(request, name) {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function clientAddress(request, trustProxy) {
  if (trustProxy) {
    const last = String(request.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim();
    if (isIP(last)) return last;
  }
  return request.socket.remoteAddress ?? "";
}

export const isSecure = (request, trustProxy) =>
  Boolean(request.socket.encrypted) || (trustProxy && request.headers["x-forwarded-proto"] === "https");

/**
 * Only names that belong to a home network are answered. This stops a web page from pointing its
 * own name at this server and talking to it as if it were the same site (DNS rebinding).
 */
export function hostAllowed(header, extra) {
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(:\d{1,5})?$/i.exec(header ?? "");
  if (!match) return false;
  const host = match[1].toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) return isIP(host.slice(1, -1)) === 6;
  if (isIP(host) === 4) return true;
  if (!host.includes(".")) return !/^\d+$/.test(host);
  if (/\.(localhost|local|lan|home|internal|home\.arpa|ts\.net)$/.test(host)) return true;
  return extra.includes(host) || extra.includes(host + (match[2] ?? ""));
}

/** True when the request comes from this server's own pages, or from no page at all. */
export function sameSite(request) {
  const site = request.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const { origin } = request.headers;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host?.toLowerCase();
  } catch {
    return false;
  }
}

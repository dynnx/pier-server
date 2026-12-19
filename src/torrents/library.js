// The torrent library, without the parts this server does not want.
import { registerHooks } from "node:module";

// Left out on purpose: WebRTC (a program part that has to be built for each system, and only needed
// to talk to browsers), opening ports on the router, and uTP.
const LEFT_OUT = new Map([
  ["@thaunknown/simple-peer/lite.js", "export default class Peer { static WEBRTC_SUPPORT = false }"],
  ["@silentbot1/nat-api", "export default null"],
  ["load-ip-set", "export default null"],
]);
registerHooks({
  resolve: (name, context, next) => {
    if (LEFT_OUT.has(name)) return { url: `left-out:${name}`, shortCircuit: true, format: "module" };
    if (name === "utp-native") return { url: "left-out:utp", shortCircuit: true, format: "commonjs" };
    return next(name, context);
  },
  load: (url, context, next) => {
    if (!url.startsWith("left-out:")) return next(url, context);
    const name = url.slice(9);
    return name === "utp"
      ? { format: "commonjs", source: "module.exports = {}", shortCircuit: true }
      : { format: "module", source: LEFT_OUT.get(name), shortCircuit: true };
  },
});
export const { default: WebTorrent } = await import("webtorrent");
export const { default: parseTorrent } = await import("parse-torrent");

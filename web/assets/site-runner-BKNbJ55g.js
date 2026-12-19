import{xI as u,xJ as l}from"./hub-runtime-D11jpx9i.js";const c=String.raw`
function makeClasses() {
  var K = {};
  var fill = function (self, from) { if (from && typeof from === "object") for (var k of Object.keys(from)) self[k] = from[k]; };

  K.Type = {
    Source: { Dash: "DASH", HLS: "HLS", STATIC: "Static" },
    Feed: {
      Videos: "VIDEOS", Streams: "STREAMS", Mixed: "MIXED", Live: "LIVE", Subscriptions: "SUBSCRIPTIONS",
      Shorts: "SHORTS", Posts: "POSTS", Playlists: "PLAYLISTS", Movies: "MOVIES"
    },
    Order: { Chronological: "CHRONOLOGICAL", Views: "VIEWS", Rating: "RATING" },
    Date: { LastHour: "LAST_HOUR", Today: "TODAY", LastWeek: "LAST_WEEK", LastMonth: "LAST_MONTH", LastYear: "LAST_YEAR" },
    Duration: { Short: "SHORT", Medium: "MEDIUM", Long: "LONG" },
    Text: { RAW: 0, HTML: 1, MARKUP: 2, CODE: 3, Raw: 0, Html: 1, Markup: 2 },
    Chapter: { NORMAL: 0, SKIPPABLE: 5, SKIP: 6, SKIPONCE: 7 }
  };
  K.Language = {
    UNKNOWN: "Unknown", ENGLISH: "en", SPANISH: "es", FRENCH: "fr", GERMAN: "de", ITALIAN: "it", PORTUGUESE: "pt",
    PORTBRAZIL: "pt", RUSSIAN: "ru", TURKISH: "tr", THAI: "th", VIETNAMESE: "vi", KOREAN: "ko", JAPANESE: "ja",
    CHINESE: "zh", HINDI: "hi", INDONESIAN: "id", ARABIC: "ar", DUTCH: "nl", POLISH: "pl"
  };

  K.ScriptException = class ScriptException extends Error {
    constructor(type, message) {
      super(message === undefined ? String(type) : String(message));
      this.plugin_type = message === undefined ? "ScriptException" : String(type);
      this.msg = this.message;
    }
  };
  var problem = function (name, type) {
    K[name] = class extends K.ScriptException { constructor(message) { super(type, message == null ? "" : message); } };
    Object.defineProperty(K[name], "name", { value: name });
  };
  problem("CriticalException", "CriticalException");
  problem("UnavailableException", "UnavailableException");
  problem("AgeException", "AgeException");
  problem("TimeoutException", "ScriptTimeoutException");
  problem("LoginRequiredException", "ScriptLoginRequiredException");
  problem("ScriptLoginRequiredException", "ScriptLoginRequiredException");
  problem("ScriptImplementationException", "ScriptImplementationException");
  K.CaptchaRequiredException = class CaptchaRequiredException extends K.ScriptException {
    constructor(url, body) { super("CaptchaRequiredException", "captcha"); this.url = url; this.body = body; }
  };
  K.ReloadRequiredException = class ReloadRequiredException extends K.ScriptException {
    constructor(message, reloadData) { super("ReloadRequiredException", message || ""); this.reloadData = reloadData; }
  };

  K.PlatformID = class PlatformID {
    constructor(platform, id, pluginId, claimType, claimFieldType) {
      this.platform = platform; this.pluginId = pluginId; this.value = id;
      this.claimType = claimType || 0; this.claimFieldType = claimFieldType == null ? -1 : claimFieldType;
    }
  };
  K.PlatformContentID = class PlatformContentID {
    constructor(platform, id, pluginId) { this.platform = platform; this.pluginId = pluginId; this.value = id; }
  };
  K.PlatformAuthorLink = class PlatformAuthorLink {
    constructor(id, name, url, thumbnail, subscribers, membershipUrl) {
      this.id = id; this.name = name; this.url = url; this.thumbnail = thumbnail;
      if (subscribers !== undefined) this.subscribers = subscribers;
      if (membershipUrl !== undefined) this.membershipUrl = membershipUrl;
    }
  };
  K.PlatformAuthorMembershipLink = class PlatformAuthorMembershipLink extends K.PlatformAuthorLink {
    constructor(id, name, url, thumbnail, subscribers, membershipUrl) { super(id, name, url, thumbnail, subscribers, membershipUrl); }
  };
  K.Thumbnail = class Thumbnail { constructor(url, quality) { this.url = url; this.quality = quality || 0; } };
  K.Thumbnails = class Thumbnails { constructor(thumbnails) { this.sources = Array.isArray(thumbnails) ? thumbnails : thumbnails ? [thumbnails] : []; } };

  K.FilterGroup = class FilterGroup {
    constructor(name, filters, isMultiSelect, id) { this.name = name; this.filters = filters || []; this.isMultiSelect = !!isMultiSelect; this.id = id; }
  };
  K.FilterCapability = class FilterCapability {
    constructor(name, value, id) { this.name = name; this.value = value; this.id = id; }
  };
  K.ResultCapabilities = class ResultCapabilities {
    constructor(types, sorts, filters) { this.types = types || []; this.sorts = sorts || []; this.filters = filters || []; }
  };

  var record = function (name, kind, base, also) {
    K[name] = class extends (base || Object) {
      constructor(obj) {
        super(obj); obj = obj || {};
        fill(this, obj);
        if (kind != null) this.contentType = kind;
        this.plugin_type = name;
        if (also) also(this, obj);
      }
    };
    Object.defineProperty(K[name], "name", { value: name });
  };
  var dated = function (self, obj) {
    if (self.datetime == null && obj.uploadDate != null) self.datetime = obj.uploadDate;
  };
  record("PlatformContent", null, null, dated);
  record("PlatformContentDetails", null, null, dated);
  record("PlatformVideo", 1, K.PlatformContent, dated);
  record("PlatformVideoDetails", 1, K.PlatformVideo, function (self, obj) {
    self.video = obj.video || new K.VideoSourceDescriptor([]);
    self.subtitles = obj.subtitles || [];
  });
  record("PlatformShort", 1, K.PlatformVideo);
  record("PlatformPost", 2, K.PlatformContent, dated);
  record("PlatformPostDetails", 2, K.PlatformPost);
  record("PlatformWeb", 7, K.PlatformContent, dated);
  record("PlatformWebDetails", 7, K.PlatformWeb);
  record("PlatformArticle", 3, K.PlatformContent, dated);
  record("PlatformArticleDetails", 3, K.PlatformArticle);
  record("PlatformPlaylist", 4, K.PlatformContent, dated);
  record("PlatformPlaylistDetails", 4, K.PlatformPlaylist);
  record("PlatformNestedMediaContent", 11, K.PlatformContent, dated);
  record("PlatformLockedContent", 70, K.PlatformContent, dated);
  record("PlatformChannel", null);
  record("PlatformChannelContent", 60, K.PlatformContent);
  record("Comment", null);
  record("PlatformComment", null, K.Comment);

  K.RatingLikes = class RatingLikes { constructor(likes) { this.type = 1; this.likes = likes; } };
  K.RatingLikesDislikes = class RatingLikesDislikes { constructor(likes, dislikes) { this.type = 2; this.likes = likes; this.dislikes = dislikes; } };
  K.RatingScaler = class RatingScaler { constructor(value) { this.type = 3; this.value = value; } };

  K.VideoSourceDescriptor = class VideoSourceDescriptor {
    constructor(obj) {
      obj = obj || {};
      this.plugin_type = "MuxVideoSourceDescriptor"; this.isUnMuxed = false;
      if (Array.isArray(obj)) this.videoSources = obj; else { fill(this, obj); this.videoSources = obj.videoSources || []; }
    }
  };
  K.MuxVideoSourceDescriptor = K.VideoSourceDescriptor;
  K.UnMuxVideoSourceDescriptor = class UnMuxVideoSourceDescriptor {
    constructor(videoSources, audioSources) {
      this.plugin_type = "UnMuxVideoSourceDescriptor"; this.isUnMuxed = true;
      if (Array.isArray(videoSources) || audioSources) { this.videoSources = videoSources || []; this.audioSources = audioSources || []; }
      else { var obj = videoSources || {}; fill(this, obj); this.videoSources = obj.videoSources || []; this.audioSources = obj.audioSources || []; }
    }
  };
  K.UnMuxedVideoDescriptor = K.UnMuxVideoSourceDescriptor;
  K.UnMuxVideoDescriptor = K.UnMuxVideoSourceDescriptor;

  var stream = function (name, defaults, base) {
    K[name] = class extends (base || Object) {
      constructor(obj) {
        super(obj); obj = obj || {};
        for (var k of Object.keys(defaults)) if (this[k] === undefined) this[k] = defaults[k];
        fill(this, obj);
        this.plugin_type = name;
      }
    };
    Object.defineProperty(K[name], "name", { value: name });
  };
  stream("VideoUrlSource", { width: 0, height: 0, container: "", codec: "", name: "", bitrate: 0, duration: 0, url: "" });
  stream("VideoUrlWidevineSource", {}, K.VideoUrlSource);
  stream("VideoUrlRangeSource", {}, K.VideoUrlSource);
  stream("AudioUrlSource", { name: "", bitrate: 0, container: "", codec: "", duration: 0, url: "", language: "Unknown" });
  stream("AudioUrlWidevineSource", {}, K.AudioUrlSource);
  stream("AudioUrlRangeSource", {}, K.AudioUrlSource);
  stream("HLSSource", { name: "HLS", duration: 0, url: "", priority: false });
  stream("DashSource", { name: "Dash", duration: 0, url: "" });
  stream("DashWidevineSource", {}, K.DashSource);
  stream("DashManifestRawSource", { name: "", manifest: "", canMerge: false });
  stream("DashManifestRawAudioSource", { name: "", manifest: "" });
  stream("NamedSource", { name: "", url: "" });

  K.RequestModifier = class RequestModifier {
    constructor(obj) { fill(this, obj); if (this.allowByteSkip === undefined) this.allowByteSkip = true; }
    modifyRequest(url, headers) { return { url: url, headers: headers }; }
  };
  K.PlaybackTracker = class PlaybackTracker {
    constructor(interval) { this.nextRequest = interval || 10000; }
    setProgress(seconds) { throw new K.ScriptImplementationException("setProgress is missing"); }
  };

  var pager = function (name) {
    K[name] = class {
      constructor(results, hasMore, context) {
        this.plugin_type = name; this.results = results || []; this.hasMore = !!hasMore; this.context = context || {};
      }
      hasMorePagers() { return this.hasMore; }
      nextPage() { return new K[name]([], false, this.context); }
    };
    Object.defineProperty(K[name], "name", { value: name });
  };
  ["ContentPager", "VideoPager", "ChannelPager", "PlaylistPager", "CommentPager"].forEach(pager);
  K.LiveEventPager = class LiveEventPager {
    constructor(results, hasMore, context) {
      this.plugin_type = "LiveEventPager"; this.results = results || []; this.hasMore = !!hasMore;
      this.context = context || {}; this.nextRequest = 4000;
    }
    hasMorePagers() { return this.hasMore; }
    nextPage() { return new K.LiveEventPager([], false, this.context); }
  };

  K.LiveEvent = class LiveEvent { constructor(type) { this.type = type; } };
  K.LiveEventComment = class LiveEventComment extends K.LiveEvent {
    constructor(name, message, thumbnail, colorName, badges) {
      super(1); this.name = name; this.message = message; this.thumbnail = thumbnail; this.colorName = colorName; this.badges = badges;
    }
  };
  K.LiveEventEmojis = class LiveEventEmojis extends K.LiveEvent { constructor(emojis) { super(4); this.emojis = emojis; } };
  K.LiveEventDonation = class LiveEventDonation extends K.LiveEvent {
    constructor(amount, name, message, thumbnail, expire, colorDonation) {
      super(5); this.amount = amount; this.name = name; this.message = message || ""; this.thumbnail = thumbnail;
      this.expire = expire; this.colorDonation = colorDonation;
    }
  };
  K.LiveEventViewCount = class LiveEventViewCount extends K.LiveEvent { constructor(viewCount) { super(10); this.viewCount = viewCount; } };
  K.LiveEventRaid = class LiveEventRaid extends K.LiveEvent {
    constructor(targetUrl, targetName, targetThumbnail, isOutgoing) {
      super(100); this.targetUrl = targetUrl; this.targetName = targetName; this.targetThumbnail = targetThumbnail; this.isOutgoing = isOutgoing;
    }
  };
  return K;
}
`,d=String.raw`
var BUILTINS = [
  "Object", "Array", "Number", "Boolean", "String", "Symbol", "BigInt", "Promise", "RegExp", "JSON", "Intl", "Reflect", "Proxy",
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "EvalError", "URIError", "AggregateError",
  "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "ArrayBuffer", "DataView", "Int8Array", "Uint8Array", "Uint8ClampedArray",
  "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "parseInt", "parseFloat", "isNaN", "isFinite", "NaN", "Infinity", "encodeURIComponent", "decodeURIComponent", "encodeURI",
  "decodeURI", "escape", "unescape"
];
var FAST = BUILTINS.concat(["Math", "Date", "Function", "URL", "URLSearchParams", "TextEncoder", "TextDecoder"]);
var REAL = (function () {
  var out = {};
  BUILTINS.forEach(function (name) { try { out[name] = new Function("return " + name)(); } catch (e) { out[name] = undefined; } });
  return out;
})();
var RealDate = Date, RealMath = Math, RealFunction = Function;
var realEval = eval;
var SUSPEND = { suspended: true };
var BASE_LIFE_MS = 15 * 60 * 1000;
var MAX_SESSIONS = 16, LIVE_WORLDS = 3;

function makeRandom(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    var t = RealMath.imul(a ^ (a >>> 15), 1 | a);
    t = (t + RealMath.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readSettings(config, given) {
  var out = {};
  var read = function (value) {
    if (typeof value !== "string") return value;
    if (!/^(true|false|null|-?\d+(\.\d+)?)$/.test(value)) return value;
    try { return JSON.parse(value); } catch (e) { return value; }
  };
  (Array.isArray(config.settings) ? config.settings : []).forEach(function (s) {
    if (!s || !s.variable || /^header$/i.test(String(s.type || ""))) return;
    var value = given && given[s.variable] !== undefined ? given[s.variable] : s.default;
    if (value !== undefined) out[s.variable] = read(value);
  });
  return out;
}

function copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function str(value) { return value == null ? "" : String(value); }
function num(value) {
  if (value == null || value === "") return null;
  var n = Number(value);
  return isFinite(n) ? n : null;
}

function createRuntime(host, scriptText, meta) {
  var config = meta.config || {};
  var settings = readSettings(config, meta.settings);
  var savedState = typeof meta.savedState === "string" ? meta.savedState : null;
  var packages = Array.isArray(config.packages) ? config.packages : [];
  var maxRounds = meta.maxRounds || 60, maxRequests = meta.maxRequests || 200;
  var syncHttp = typeof host.httpSync === "function";
  var say = function (args) { try { host.log.apply(null, args.map(function (a) { return typeof a === "string" ? a.slice(0, 2000) : a instanceof Error ? a.message : shorten(a); })); } catch (e) {} };
  var shorten = function (a) { try { var s = JSON.stringify(a); return s === undefined ? String(a) : s.slice(0, 2000); } catch (e) { return String(a); } };
  var compiled = null, base = null, baseWork = null, sessions = new Map(), sessionCount = 0;

  function compile() {
    if (!compiled) compiled = new RealFunction("$scope", "$builtins",
      "with ($scope) { return (function (" + FAST.join(",") + ") { return (function () {\n" + scriptText +
      "\n;return typeof source === 'undefined' ? undefined : source;\n}).call(this); }).apply($scope.globalThis, $builtins); }");
    return compiled;
  }

  // ---- one world -------------------------------------------------------------------------------

  function makeWorld(records) {
    var w = { records: records, seen: Object.create(null), missing: [], suspended: false, dead: false, now: 0, random: makeRandom(1), timers: [], timerId: 0, source: null, K: makeClasses(), described: null };
    var K = w.K;
    var tick = function () { w.now += 1; return w.now; };

    var FakeDate = function Date() {
      var args = Array.prototype.slice.call(arguments);
      if (!new.target) return new RealDate(tick()).toString();
      var made = args.length ? Reflect.construct(RealDate, args) : new RealDate(tick());
      if (new.target !== FakeDate) Object.setPrototypeOf(made, new.target.prototype);
      return made;
    };
    FakeDate.prototype = RealDate.prototype;
    FakeDate.now = tick; FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;

    var FakeMath = {};
    Object.getOwnPropertyNames(RealMath).forEach(function (k) { FakeMath[k] = RealMath[k]; });
    FakeMath.random = function () { return w.random(); };

    // Site scripts that a plugin runs while it works must see this world's clock and names too. Plugins
    // do this whatever their allowEval says, and it reaches nothing the plugin could not reach itself.
    var FakeFunction = function Function() {
      var parts = Array.prototype.slice.call(arguments).map(String), body = parts.pop() || "";
      return new RealFunction("$scope", "with ($scope) { return (function anonymous(" + parts.join(",") + "\n) {\n" + body + "\n}); }")(proxy);
    };
    FakeFunction.prototype = RealFunction.prototype;

    var setTimer = function (fn, ms, every) {
      var id = ++w.timerId, rest = Array.prototype.slice.call(arguments, 3);
      w.timers.push({ id: id, at: w.now + (num(ms) || 0), every: every ? RealMath.max(1, num(ms) || 1) : 0, fn: fn, args: rest });
      return id;
    };
    var clearTimer = function (id) { w.timers = w.timers.filter(function (t) { return t.id !== id; }); };
    w.fireTimer = function () {
      if (!w.timers.length) return false;
      var next = w.timers.reduce(function (a, b) { return b.at < a.at ? b : a; });
      w.now = RealMath.max(w.now, next.at);
      if (next.every) next.at = w.now + next.every; else clearTimer(next.id);
      if (typeof next.fn === "function") next.fn.apply(undefined, next.args);
      return true;
    };

    var uuid = function () {
      return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        var r = (w.random() * 16) | 0;
        return (c === "x" ? r : (r & 3) | 8).toString(16);
      });
    };
    // What a plugin prints after a missing answer is about our own signal, and the replay prints it again.
    var print = function () { if (!w.suspended) say(Array.prototype.slice.call(arguments)); };
    var quiet = function () {};

    var http = makeHttp(w, K);
    var scope = Object.create(null);
    BUILTINS.forEach(function (name) { scope[name] = REAL[name]; });
    Object.keys(K).forEach(function (name) { scope[name] = K[name]; });
    var conf = copy(config);
    Object.assign(scope, {
      source: {}, plugin: { config: conf }, IS_TESTING: false, http: http, log: print,
      console: { log: print, info: print, warn: print, error: print, debug: print, trace: print },
      domParser: { parseFromString: function (html) { return parseHtml(html); } },
      utility: {
        toBase64: function (v) { return base64Encode(toBytes(v)); },
        fromBase64: function (v) { return base64Decode(v); },
        md5: function (v) { return md5(toBytes(v)); },
        md5String: function (v) { return hex(md5(toBytes(v))); },
        sha256: function (v) { return sha256(toBytes(v)); },
        sha256String: function (v) { return hex(sha256(toBytes(v))); },
        randomUUID: uuid
      },
      bridge: {
        buildPlatform: "desktop", buildVersion: 300, buildFlavor: "stable",
        // 1 tells plugins the app has no request executors, so they offer plain stream addresses.
        buildSpecVersion: 1,
        supportedFeatures: ["HttpBatchClient", "Async"],
        isLoggedIn: function () { return false; }, renewAuth: function () { return false; },
        hasPackage: function (name) { return packages.indexOf(String(name)) >= 0; },
        getHardwareCodecs: function () { return []; },
        toast: print, log: print, devSubmit: quiet, dispose: quiet, throwTest: quiet,
        sleep: function (ms) { w.now += RealMath.max(0, num(ms) || 0); },
        setTimeout: function (fn, ms) { return setTimer(fn, ms, false); }, clearTimeout: clearTimer
      },
      Date: FakeDate, Math: FakeMath, Function: FakeFunction, eval: realEval,
      URL: UrlImpl, URLSearchParams: SearchParamsImpl, TextEncoder: TextEncoderImpl, TextDecoder: TextDecoderImpl,
      btoa: function (text) {
        var s = String(text), bytes = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) {
          if (s.charCodeAt(i) > 255) throw new Error("btoa: text holds characters outside Latin-1");
          bytes[i] = s.charCodeAt(i);
        }
        return base64Encode(bytes);
      },
      atob: function (text) { return binaryString(base64Decode(text)); },
      setTimeout: function (fn, ms) { return setTimer.apply(null, [fn, ms, false].concat(Array.prototype.slice.call(arguments, 2))); },
      setInterval: function (fn, ms) { return setTimer.apply(null, [fn, ms, true].concat(Array.prototype.slice.call(arguments, 2))); },
      clearTimeout: clearTimer, clearInterval: clearTimer,
      // Worlds are thrown away whole, so nothing is ever waiting to be told that memory was freed.
      FinalizationRegistry: function FinalizationRegistry() { this.register = quiet; this.unregister = function () { return false; }; },
      queueMicrotask: function (fn) { Promise.resolve().then(fn); }
    });
    // Browser-like networking is only promised to plugins that cannot do without the package: the
    // optional ones have their own plain fallback, which is what they should use here.
    if (packages.indexOf("HttpImp") >= 0) scope.httpimp = http;
    var proxy = new Proxy(scope, {
      has: function (target, key) { return typeof key === "string" && key !== "$scope" && key !== "$builtins"; },
      get: function (target, key) { return target[key]; }
    });
    scope.globalThis = scope.window = scope.self = scope.global = proxy;

    w.start = function () {
      var run = compile();
      w.source = run(proxy, FAST.map(function (name) { return scope[name]; })) || scope.source;
      if (!w.source || typeof w.source !== "object") throw new Error("The script sets up no source.");
      if (typeof w.source.enable === "function") return w.source.enable(conf, copy(settings), savedState);
      return undefined;
    };
    return w;
  }

  // ---- http ------------------------------------------------------------------------------------

  function cleanHeaders(headers) {
    var out = {};
    if (headers && typeof headers === "object") {
      for (var k of Object.keys(headers)) {
        var v = headers[k];
        if (v == null) continue;
        out[k] = Array.isArray(v) ? v.join(", ") : String(v);
      }
    }
    return out;
  }
  function headerName(headers, name) { return Object.keys(headers).find(function (k) { return k.toLowerCase() === name; }); }

  function takeCookies(jar, response, mayAdd) {
    var raw = response.headers["set-cookie"];
    if (!raw) return;
    var fromHost = "";
    try { fromHost = new UrlImpl(response.url).hostname; } catch (e) { return; }
    String(raw).split("\n").forEach(function (line) {
      var bits = line.split(";"), eq = bits[0].indexOf("=");
      if (eq < 1) return;
      var name = bits[0].slice(0, eq).trim(), value = bits[0].slice(eq + 1).trim(), domain = fromHost, wide = false;
      bits.slice(1).forEach(function (b) {
        var m = /^\s*domain\s*=\s*\.?(.+?)\s*$/i.exec(b);
        if (!m) return;
        var d = m[1].toLowerCase();
        // A site may only widen a cookie to a parent of itself.
        if (d.indexOf(".") > 0 && (fromHost === d || fromHost.endsWith("." + d))) { domain = d; wide = true; }
      });
      var at = domain + "|" + name;
      if (!mayAdd && !jar[at]) return;
      jar[at] = { domain: domain, wide: wide, name: name, value: value };
    });
  }
  function cookieLine(jar, url) {
    var name = "";
    try { name = new UrlImpl(url).hostname; } catch (e) { return ""; }
    return Object.keys(jar).map(function (k) { return jar[k]; }).filter(function (c) {
      return c.domain === name || (c.wide && name.endsWith("." + c.domain));
    }).map(function (c) { return c.name + "=" + c.value; }).join("; ");
  }

  function keyOf(q) {
    return [q.method, q.url, Object.keys(q.headers).sort().map(function (k) { return k.toLowerCase() + ":" + q.headers[k]; }).join("\n"), q.body === undefined ? "" : q.body, q.bytes ? "b" : "t"].join("\u0001");
  }

  function toHostOptions(q) {
    var headers = Object.assign({}, q.headers);
    if (q.encoded) headers["X-Harbor-Body-Encoding"] = "base64";
    var opts = { method: q.method, headers: headers, responseType: q.bytes ? "base64" : "text" };
    if (q.body !== undefined) opts.body = q.body;
    if (q.timeout) opts.timeoutMs = q.timeout;
    return opts;
  }

  function fromHost(q, answer) {
    var headers = {};
    for (var k of Object.keys((answer && answer.headers) || {})) headers[k.toLowerCase()] = String(answer.headers[k]);
    return { status: num(answer && answer.status) || 0, headers: headers, body: str(answer && answer.body), url: str(answer && answer.url) || q.url };
  }
  function failed(q, error) {
    return { error: str(error && error.message ? error.message : error) || "no answer", url: q.url, headers: {} };
  }

  function ask(w, list) {
    if (w.dead) throw new Error("This run is over.");
    if (w.suspended) throw SUSPEND;
    var found = [], missing = [];
    list.forEach(function (q) {
      if (!q) { found.push(null); return; }
      var key = keyOf(q), n = w.seen[key] || 0;
      w.seen[key] = n + 1;
      var have = w.records[key] && w.records[key][n];
      if (!have && syncHttp) {
        if (w.budget) spend(w.budget, 1);
        try { have = fromHost(q, host.httpSync(q.url, toHostOptions(q))); } catch (e) { have = failed(q, e); }
        (w.records[key] = w.records[key] || [])[n] = have;
      }
      if (have) found.push(have); else { found.push(null); missing.push({ key: key, n: n, q: q }); }
    });
    if (missing.length) { w.missing = missing; w.suspended = true; throw SUSPEND; }
    return found;
  }

  function spend(budget, count) {
    budget.requests += count;
    if (budget.requests > maxRequests) throw new Error("This site asked for too many pages at once, so Pier stopped it.");
  }

  function fetchMissing(records, missing, budget) {
    spend(budget, missing.length);
    return Promise.all(missing.map(function (m) {
      return Promise.resolve().then(function () { return host.http(m.q.url, toHostOptions(m.q)); }).then(
        function (answer) { return fromHost(m.q, answer); },
        function (error) { return failed(m.q, error); }
      ).then(function (value) { (records[m.key] = records[m.key] || [])[m.n] = value; });
    }));
  }

  function makeHttp(w, K) {
    var ids = 0;
    function makeClient() {
      var jar = {}, defaults = {}, apply = true, update = true, add = true, timeout = 0, id = "client" + (++ids);
      var build = function (method, url, body, headers, bytes) {
        var all = Object.assign({}, defaults, cleanHeaders(headers));
        var q = { method: String(method || "GET").toUpperCase(), url: String(url), headers: all, bytes: bytes === true, timeout: timeout };
        if (body != null) {
          if (typeof body === "string") q.body = body;
          else if (body instanceof ArrayBuffer || ArrayBuffer.isView(body) || Array.isArray(body)) { q.body = base64Encode(toBytes(body)); q.encoded = true; }
          else q.body = typeof body === "object" ? JSON.stringify(body) : String(body);
        }
        if (apply) {
          var line = cookieLine(jar, q.url), own = headerName(all, "cookie");
          if (line) { var mine = own ? all[own] : ""; if (own) delete all[own]; all.Cookie = mine ? mine + "; " + line : line; }
        }
        return q;
      };
      var give = function (q, r) {
        if (!q) return { isOk: false, code: 0, body: "", headers: {}, url: "" };
        if (r.error !== undefined) {
          if (/^not-allowed/.test(r.error)) throw new K.ScriptImplementationException(r.error);
          say(["network: " + r.error]);
          return { isOk: false, code: 504, body: q.bytes ? new Uint8Array(0) : "", headers: {}, url: q.url };
        }
        if (update) takeCookies(jar, r, add);
        var headers = {};
        for (var k of Object.keys(r.headers)) headers[k] = k === "set-cookie" ? r.headers[k].split("\n") : [r.headers[k]];
        return { isOk: r.status >= 200 && r.status < 300, code: r.status, body: q.bytes ? base64Decode(r.body) : r.body, headers: headers, url: r.url };
      };
      var one = function (q) { return give(q, ask(w, [q])[0]); };
      var client = {
        clientId: id,
        GET: function (url, headers, auth, bytes) { return one(build("GET", url, null, headers, bytes)); },
        POST: function (url, body, headers, auth, bytes) { return one(build("POST", url, body == null ? "" : body, headers, bytes)); },
        request: function (method, url, headers, auth, bytes) { return one(build(method, url, null, headers, bytes)); },
        requestWithBody: function (method, url, body, headers, auth, bytes) { return one(build(method, url, body, headers, bytes)); },
        batch: function () {
          var list = [];
          var b = {
            GET: function (url, headers, auth, bytes) { list.push(build("GET", url, null, headers, bytes)); return b; },
            POST: function (url, body, headers, auth, bytes) { list.push(build("POST", url, body == null ? "" : body, headers, bytes)); return b; },
            request: function (method, url, headers, auth, bytes) { list.push(build(method, url, null, headers, bytes)); return b; },
            requestWithBody: function (method, url, body, headers, auth, bytes) { list.push(build(method, url, body, headers, bytes)); return b; },
            DUMMY: function () { list.push(null); return b; },
            execute: function () { var all = ask(w, list); return list.map(function (q, i) { return give(q, all[i]); }); }
          };
          ["clientGET", "clientPOST", "clientRequest", "clientRequestWithBody"].forEach(function (name) {
            b[name] = function (clientId) { return b[{ clientGET: "GET", clientPOST: "POST", clientRequest: "request", clientRequestWithBody: "requestWithBody" }[name]].apply(b, Array.prototype.slice.call(arguments, 1)); };
          });
          return b;
        },
        setDefaultHeaders: function (headers) { Object.assign(defaults, cleanHeaders(headers)); },
        setDoApplyCookies: function (v) { apply = !!v; },
        setDoUpdateCookies: function (v) { update = !!v; },
        setDoAllowNewCookies: function (v) { add = !!v; },
        setTimeout: function (ms) { timeout = num(ms) || 0; },
        // Live chat sockets are not offered. A socket that never opens is the plugin's normal "no chat" case.
        socket: function () { return { isOpen: false, connect: function () {}, send: function () {}, close: function () {} }; },
        dispose: function () {}
      };
      return client;
    }
    var http = makeClient();
    http.newClient = function () { return makeClient(); };
    http.getDefaultClient = function () { return http; };
    http.renewAuth = function () { return false; };
    return http;
  }

  // ---- steps, replay and sessions --------------------------------------------------------------

  async function attempt(w, entry, before, budget) {
    w.now = RealMath.max(w.now, entry.time);
    w.random = makeRandom(entry.seed);
    w.budget = budget;
    try {
      var value = entry.run(w, before);
      if (value && typeof value === "object" && typeof value.then === "function") {
        var state = null;
        value.then(function (v) { state = { value: v }; }, function (e) { state = { error: e }; });
        for (var turns = 1; !state && !w.suspended; turns++) {
          await null;
          if (!state && turns % 40 === 0 && !w.fireTimer() && turns > 20000) throw new Error("The plugin never finished its answer.");
        }
        if (w.suspended) return null;
        if (state.error !== undefined) throw state.error;
        value = state.value;
      }
      if (w.suspended) return null;
      return { value: entry.after ? entry.after(before, value) : value };
    } catch (e) {
      if (w.suspended) return null;
      throw e;
    }
  }

  function step(run, after) {
    return { run: run, after: after || null, time: RealDate.now(), seed: (RealMath.random() * 4294967296) >>> 0 };
  }

  async function advance(session, entry, budget) {
    var w = session.world, done;
    session.world = null;
    if (w) {
      done = await attempt(w, entry, session.value, budget);
      if (!done) { w.dead = true; await fetchMissing(session.records, w.missing, budget); }
    }
    while (!done) {
      if (++budget.rounds > maxRounds) throw new Error("This site asked for too many pages in a row, so Pier stopped it.");
      w = makeWorld(session.records);
      var steps = session.journal.concat([entry]), value;
      for (var i = 0; i < steps.length; i++) {
        done = await attempt(w, steps[i], value, budget);
        if (!done) break;
        value = done.value;
      }
      if (!done) { w.dead = true; await fetchMissing(session.records, w.missing, budget); }
    }
    session.journal.push(entry);
    session.value = done.value;
    session.world = w;
    return done.value;
  }

  function copyRecords(records) {
    var out = Object.create(null);
    for (var k of Object.keys(records)) out[k] = records[k].slice();
    return out;
  }

  async function ensureBase(budget) {
    while (baseWork) { try { await baseWork; } catch (e) {} }
    if (base && !base.stale && RealDate.now() - base.born < BASE_LIFE_MS) return base;
    var old = base && RealDate.now() - base.born < BASE_LIFE_MS ? base : null;
    var entry = step(function (w) { return w.start(); }, function () { return undefined; });
    if (old) { entry.time = old.entry.time; entry.seed = old.entry.seed; }
    var made = { born: old ? old.born : RealDate.now(), entry: entry, journal: [], records: old ? old.records : Object.create(null), world: null, value: undefined, stale: false };
    baseWork = advance(made, entry, budget);
    try { await baseWork; } finally { baseWork = null; }
    base = made;
    return made;
  }

  async function open(run, after) {
    var budget = { rounds: 0, requests: 0 };
    var from = await ensureBase(budget);
    var session = { journal: [from.entry], records: copyRecords(from.records), world: from.world, value: undefined };
    from.world = null;
    await advance(session, step(run, after), budget);
    await keepState(session, budget);
    return session;
  }

  async function keepState(session, budget) {
    var w = session.world;
    if (!w || typeof w.source.saveState !== "function") return;
    try {
      var done = await attempt(w, step(function () { return w.source.saveState(); }), null, budget);
      if (!done) { session.world = null; return; }
      if (typeof done.value === "string" && done.value !== savedState) { savedState = done.value; if (base) base.stale = true; }
    } catch (e) { session.world = null; }
  }

  function hold(session) {
    var id = "s" + (++sessionCount);
    sessions.set(id, session);
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    // An older list keeps its steps and pages, which is enough to carry on, but not its whole world.
    Array.from(sessions.values()).slice(0, -LIVE_WORLDS).forEach(function (s) { s.world = null; });
    return id;
  }
  function held(id) {
    var session = sessions.get(String(id));
    if (!session) throw typed("Expired", "This list is too old to continue.");
    sessions.delete(String(id)); sessions.set(String(id), session);
    return session;
  }
  function typed(type, message) { var e = new Error(message); e.plugin_type = type; return e; }
  function method(w, name) {
    if (typeof w.source[name] !== "function") throw typed("NotSupported", name);
    return w.source[name].bind(w.source);
  }

  // ---- plain answers ---------------------------------------------------------------------------

  function pictures(value) {
    if (!value) return [];
    if (typeof value === "string") return [{ url: value, quality: 0 }];
    var list = Array.isArray(value) ? value : Array.isArray(value.sources) ? value.sources : value.url ? [value] : [];
    return list.map(function (t) { return typeof t === "string" ? { url: t, quality: 0 } : { url: str(t && t.url), quality: num(t && t.quality) || 0 }; }).filter(function (t) { return t.url; });
  }
  /** A title or name as plain words: some sites mark the searched word in it with HTML. */
  function label(v) {
    var marks = /<\/?(?:em|strong|mark|span|font|b|i|u)(?:\s[^<>]*)?>/gi;
    return decodeEntities(str(v).replace(marks, "")).replace(marks, "");
  }
  function person(a) {
    if (!a || typeof a !== "object") return null;
    return { id: str(a.id && a.id.value !== undefined ? a.id.value : a.id), name: label(a.name), url: str(a.url), icon: str(a.thumbnail), subscribers: num(a.subscribers) };
  }
  function seconds(value) {
    if (value == null) return null;
    var n = typeof value === "string" && !/^\d+$/.test(value) ? RealDate.parse(value) : value instanceof RealDate ? value.getTime() : Number(value);
    if (!isFinite(n) || n <= 0) return null;
    return RealMath.floor(n > 1e11 ? n / 1000 : n);
  }
  function score(r) {
    if (!r || typeof r !== "object") return null;
    return { likes: num(r.likes), dislikes: num(r.dislikes), share: num(r.value) };
  }
  function channel(c) {
    return {
      type: "channel", id: str(c.id && c.id.value !== undefined ? c.id.value : c.id), name: label(c.name), url: str(c.url), icon: str(c.thumbnail),
      banner: str(c.banner), subscribers: num(c.subscribers), description: str(c.description).slice(0, 20000)
    };
  }
  var KINDS = { 1: "video", 2: "post", 3: "article", 4: "playlist", 7: "web", 11: "nested", 60: "channel", 70: "locked" };
  function item(v) {
    if (!v || typeof v !== "object") return null;
    var type = KINDS[v.contentType] || (/Channel|AuthorLink/.test(str(v.plugin_type)) || (v.contentType == null && v.subscribers !== undefined) ? "channel" : "video");
    if (type === "channel") return channel(v);
    var nested = type === "nested";
    return {
      type: type, id: str(v.id && v.id.value !== undefined ? v.id.value : v.id), url: str(nested ? v.contentUrl || v.url : v.url), name: label(nested ? v.contentName || v.name : v.name),
      pictures: pictures(v.thumbnails || v.thumbnail || (nested && v.contentThumbnails)), author: person(v.author), date: seconds(v.datetime), duration: num(v.duration),
      views: num(v.viewCount), live: v.isLive === true, count: num(v.videoCount), shareUrl: str(v.shareUrl)
    };
  }
  function comment(c) {
    if (!c || typeof c !== "object") return null;
    return { author: person(c.author), message: str(c.message).slice(0, 5000), date: seconds(c.date), rating: score(c.rating), replies: num(c.replyCount) };
  }

  function listOf(pager) { return pager && Array.isArray(pager.results) ? pager.results : Array.isArray(pager) ? pager : []; }
  function morePages(pager) {
    try { return !!pager && (typeof pager.hasMorePagers === "function" ? !!pager.hasMorePagers() : pager.hasMore === true); } catch (e) { return false; }
  }
  function page(session, id, read) {
    var pager = session.value, more = morePages(pager);
    var out = { items: listOf(pager).map(read).filter(Boolean), more: more, pager: "" };
    if (more) { session.read = read; out.pager = id || hold(session); }
    return out;
  }

  function streamOf(w, s) {
    if (!s || typeof s !== "object") return null;
    var type = str(s.plugin_type), url = str(s.url), kind = "video";
    if (/Widevine/.test(type) || s.licenseUri) kind = "protected";
    else if (/^HLS/.test(type)) kind = "hls";
    else if (/^DashManifestRaw/.test(type)) kind = "raw";
    else if (/^Dash/.test(type)) kind = "dash";
    else if (/^Audio/.test(type)) kind = "audio";
    else if (/mpegurl/i.test(str(s.container))) kind = "hls";
    else if (/dash\+xml/i.test(str(s.container))) kind = "dash";
    var headers = {}, browser = false;
    try {
      var modifier = typeof s.getRequestModifier === "function" ? s.getRequestModifier() : s.requestModifier;
      if (modifier) {
        Object.assign(headers, cleanHeaders(modifier.headers));
        browser = !!(modifier.options && modifier.options.impersonateTarget);
        if (typeof modifier.modifyRequest === "function") {
          var changed = modifier.modifyRequest(url, Object.assign({}, headers));
          if (changed && typeof changed === "object") {
            if (changed.url) url = str(changed.url);
            if (changed.headers) headers = cleanHeaders(changed.headers);
          }
        }
      }
    } catch (e) { if (w.suspended) throw e; say(["request modifier failed: " + str(e && e.message)]); }
    if (!url && kind !== "raw") return null;
    return {
      kind: kind, url: url, name: str(s.name), width: num(s.width) || 0, height: num(s.height) || 0, bitrate: num(s.bitrate) || 0, container: str(s.container),
      codec: str(s.codec), duration: num(s.duration) || 0, language: str(s.language), priority: s.priority === true, original: s.original === true, headers: headers,
      // Pier's player fetches streams itself, so a source that insists on fetching through the plugin may not play.
      throughPlugin: typeof s.getRequestExecutor === "function" || s.hasRequestExecutor === true,
      // The site only answers a connection that looks exactly like a browser's, which no player here can do.
      needsBrowser: browser
    };
  }

  function describe(w, d) {
    var base = item(d) || {};
    var read = function (s) { return streamOf(w, s); };
    var v = d.video && typeof d.video === "object" ? d.video : {};
    var streams = [];
    if (d.live) streams.push(Object.assign(read(d.live) || {}, { live: true }));
    [d.hls, d.dash].concat(Array.isArray(v.videoSources) ? v.videoSources : []).forEach(function (s) { streams.push(read(s)); });
    streams = streams.filter(function (s) { return s && s.kind; });
    return Object.assign(base, {
      description: str(d.description || d.content).slice(0, 50000), rating: score(d.rating), streams: streams,
      audio: (Array.isArray(v.audioSources) ? v.audioSources : []).map(read).filter(Boolean),
      subtitles: (Array.isArray(d.subtitles) ? d.subtitles : []).map(function (s, i) {
        return { index: i, name: str(s && s.name), url: str(s && s.url), format: str(s && s.format), language: str(s && s.language), inside: !!s && !s.url && typeof s.getSubtitles === "function" };
      }).filter(function (s) { return s.url || s.inside; })
    });
  }

  function abilities(c) {
    c = c && typeof c === "object" ? c : {};
    var words = function (l) { return (Array.isArray(l) ? l : []).map(str); };
    return {
      types: words(c.types), sorts: words(c.sorts),
      filters: (Array.isArray(c.filters) ? c.filters : []).map(function (g) {
        return { id: str(g && (g.id || g.name)), name: str(g && g.name), many: !!(g && g.isMultiSelect), options: (Array.isArray(g && g.filters) ? g.filters : []).map(function (f) { return { id: str(f && (f.id != null ? f.id : f.name)), name: str(f && f.name), value: f && f.value != null ? copy(f.value) : str(f && f.name) }; }) };
      })
    };
  }

  function problemOf(e) {
    var type = str(e && e.plugin_type) || "ScriptException";
    var out = { type: type, message: str(e && e.message !== undefined ? e.message : e).slice(0, 1000) };
    if (type === "CaptchaRequiredException" && e.url) out.url = str(e.url);
    return out;
  }
  function answer(work) {
    return async function (request) {
      var before = savedState;
      try {
        var value = await work(request && typeof request === "object" ? request : {});
        return savedState !== before ? { ok: true, value: value, state: savedState } : { ok: true, value: value };
      } catch (e) { return { ok: false, error: problemOf(e) }; }
    };
  }
  var list = function (run, read) {
    return answer(async function (q) { return page(await open(function (w) { return run(w, q); }), "", read || item); });
  };
  var order = function (q) { return q.order == null || q.order === "" ? null : q.order; };

  return {
    id: str(config.id) || "grayjay", name: str(config.name) || "Grayjay source",
    info: answer(async function () {
      var out = null;
      await open(function (w) {
        var has = function (name) { return typeof w.source[name] === "function"; };
        var caps = function (name) { try { return has(name) ? abilities(w.source[name]()) : abilities(null); } catch (e) { if (w.suspended) throw e; return abilities(null); } };
        out = {
          home: has("getHome"), search: has("search"), suggest: has("searchSuggestions"), searchChannels: has("searchChannels"), channel: has("getChannel"),
          playlist: has("getPlaylist"), comments: has("getComments"), related: has("getContentRecommendations"),
          searchOptions: caps("getSearchCapabilities"), channelOptions: caps("getChannelCapabilities")
        };
      });
      return out;
    }),
    home: list(function (w) { return method(w, "getHome")(); }),
    suggest: answer(async function (q) {
      return listOf((await open(function (w) { return method(w, "searchSuggestions")(str(q.query)); })).value).map(str);
    }),
    search: list(function (w, q) { return method(w, "search")(str(q.query), q.type || null, order(q), copy(q.filters) || {}); }),
    searchChannels: list(function (w, q) { return method(w, "searchChannels")(str(q.query)); }, channel),
    channel: answer(async function (q) { return channel((await open(function (w) { return method(w, "getChannel")(str(q.url)); })).value || {}); }),
    channelContents: list(function (w, q) {
      var type = q.type;
      if (!type) {
        // "Everything" is what the app means by not choosing, and some plugins read no type as nothing.
        var types = []; try { types = abilities(w.source.getChannelCapabilities()).types; } catch (e) { if (w.suspended) throw e; }
        type = ["MIXED", "VIDEOS"].filter(function (t) { return types.indexOf(t) >= 0; })[0] || types[0] || null;
      }
      return method(w, "getChannelContents")(str(q.url), type, order(q), copy(q.filters) || {});
    }),
    playlist: answer(async function (q) {
      var session = await open(function (w) { return method(w, "getPlaylist")(str(q.url)); });
      var p = session.value || {}, about = item(p) || {};
      await advance(session, step(function (w, before) { return before && before.contents; }), { rounds: 0, requests: 0 });
      return { about: about, page: page(session, "", item) };
    }),
    related: list(function (w, q) { return method(w, "getContentRecommendations")(str(q.url)); }),
    comments: list(function (w, q) { return method(w, "getComments")(str(q.url)); }, comment),
    next: answer(async function (q) {
      var session = held(q.pager), id = String(q.pager);
      await advance(session, step(function (w, pager) { return pager.nextPage(); }, function (pager, next) {
        return next && typeof next === "object" && Array.isArray(next.results) ? next : pager;
      }), { rounds: 0, requests: 0 });
      await keepState(session, { rounds: 0, requests: 0 });
      var out = page(session, id, session.read || item);
      if (!out.more) sessions.delete(id);
      return out;
    }),
    details: answer(async function (q) {
      var session = await open(function (w) { return method(w, "getContentDetails")(str(q.url)); });
      if (!session.value || typeof session.value !== "object") throw new Error("The site gave no details for this video.");
      var out = null;
      await advance(session, step(function (w, d) { out = describe(w, d); return d; }), { rounds: 0, requests: 0 });
      out.session = hold(session);
      return out;
    }),
    subtitle: answer(async function (q) {
      var session = held(q.session), text = "";
      await advance(session, step(function (w, d) { return d.subtitles[num(q.index) || 0].getSubtitles(); }, function (d, value) {
        text = typeof value === "string" ? value : str(value && value.content);
        return d;
      }), { rounds: 0, requests: 0 });
      return text;
    }),
    resolve: answer(async function (q) {
      var kind = "";
      await open(function (w) {
        [["isContentDetailsUrl", "video"], ["isChannelUrl", "channel"], ["isPlaylistUrl", "playlist"]].forEach(function (pair) {
          if (!kind && typeof w.source[pair[0]] === "function" && w.source[pair[0]](str(q.url))) kind = pair[1];
        });
      });
      return kind;
    }),
    close: answer(async function (q) { sessions.delete(String(q.pager || q.session)); return true; })
  };
}
`,f=String.raw`
var VOID_TAGS = " area base br col embed hr img input link meta param source track wbr ";
var RAW_TAGS = " script style ";
var TEXT_TAGS = " textarea title ";
var BLOCK_TAGS = " address article aside blockquote div dl fieldset footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul ";
var ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“",
  rdquo: "”", bdquo: "„", bull: "•", middot: "·", laquo: "«", raquo: "»", euro: "€",
  pound: "£", yen: "¥", cent: "¢", sect: "§", deg: "°", plusmn: "±", times: "×",
  divide: "÷", frac12: "½", frac14: "¼", frac34: "¾", iexcl: "¡", iquest: "¿", szlig: "ß",
  aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", aring: "å", Aring: "Å", ccedil: "ç",
  Ccedil: "Ç", ntilde: "ñ", Ntilde: "Ñ", eth: "ð", thorn: "þ", agrave: "à", aacute: "á",
  acirc: "â", atilde: "ã", auml: "ä", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë",
  igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", ograve: "ò", oacute: "ó", ocirc: "ô",
  otilde: "õ", ouml: "ö", ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Egrave: "È", Eacute: "É",
  Ecirc: "Ê", Euml: "Ë", Iacute: "Í", Oacute: "Ó", Ocirc: "Ô", Ouml: "Ö", Uacute: "Ú",
  Uuml: "Ü", zwnj: "‌", zwj: "‍", shy: "­", larr: "←", rarr: "→", uarr: "↑", darr: "↓",
  hearts: "♥", star: "☆", infin: "∞", ne: "≠", le: "≤", ge: "≥"
};

function isIn(list, tag) { return list.indexOf(" " + tag + " ") >= 0; }

function decodeEntities(text) {
  if (text.indexOf("&") < 0) return text;
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,31}));?/gi, function (all, hexCode, dec, name) {
    if (name) return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : all;
    var code = hexCode ? parseInt(hexCode, 16) : parseInt(dec, 10);
    if (!code || code > 0x10ffff) return "�";
    return String.fromCodePoint(code);
  });
}
function escapeText(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;"); }
function escapeAttr(s) { return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/ /g, "&nbsp;"); }

class DomNode {
  constructor(type, name, parent) {
    this._type = type; this._name = name; this._attrs = {}; this._kids = []; this._text = ""; this._parent = parent || null;
  }
  get nodeType() { return this._type; }
  get nodeName() { return this._type === 1 ? this._name.toUpperCase() : this._name; }
  get tagName() { return this._type === 1 ? this._name.toUpperCase() : undefined; }
  get localName() { return this._name; }
  get attributes() { return Object.assign({}, this._attrs); }
  getAttribute(name) {
    var key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this._attrs, key) ? this._attrs[key] : null;
  }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  get id() { return this.getAttribute("id") || ""; }
  get className() { return this.getAttribute("class") || ""; }
  get classList() {
    if (this._classes) return this._classes;
    var list = this.className.split(/\s+/).filter(Boolean);
    list.contains = function (name) { return list.indexOf(String(name)) >= 0; };
    return list;
  }
  set classList(v) { this._classes = v; }
  get href() { return this.getAttribute("href"); }
  get src() { return this.getAttribute("src"); }
  get value() { return this.getAttribute("value"); }
  get childNodes() { return this._kids.slice(); }
  get children() { return this._kids.filter(function (n) { return n._type === 1; }); }
  get firstChild() { return this._kids[0] || null; }
  get lastChild() { return this._kids[this._kids.length - 1] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { var c = this.children; return c[c.length - 1] || null; }
  get parentNode() { return this._parent; }
  get parentElement() { return this._parent && this._parent._type === 1 ? this._parent : null; }
  _near(step, elements) {
    if (!this._parent) return null;
    var list = elements ? this._parent.children : this._parent._kids;
    return list[list.indexOf(this) + step] || null;
  }
  get nextSibling() { return this._near(1, false); }
  get previousSibling() { return this._near(-1, false); }
  get nextElementSibling() { return this._near(1, true); }
  get previousElementSibling() { return this._near(-1, true); }
  get textContent() {
    if (this._type === 3) return this._text;
    if (this._type === 8) return "";
    var out = [];
    (function walk(node) {
      for (var i = 0; i < node._kids.length; i++) {
        if (node._kids[i]._type === 3) out.push(node._kids[i]._text);
        else if (node._kids[i]._type === 1) walk(node._kids[i]);
      }
    })(this);
    return out.join("");
  }
  get text() { return this.textContent; }
  get innerText() { return this.textContent; }
  get data() { return this._type === 1 || this._type === 9 ? this.textContent : this._text; }
  get nodeValue() { return this._type === 3 || this._type === 8 ? this._text : null; }
  get innerHTML() { return this._kids.map(function (n) { return n.outerHTML; }).join(""); }
  get outerHTML() {
    if (this._type === 3) return this._parent && isIn(RAW_TAGS, this._parent._name) ? this._text : escapeText(this._text);
    if (this._type === 8) return "<!--" + this._text + "-->";
    if (this._type === 9) return this.innerHTML;
    var out = "<" + this._name;
    for (var key of Object.keys(this._attrs)) out += " " + key + '="' + escapeAttr(this._attrs[key]) + '"';
    return isIn(VOID_TAGS, this._name) ? out + ">" : out + ">" + this.innerHTML + "</" + this._name + ">";
  }
  _all() {
    var out = [];
    (function walk(node) {
      for (var i = 0; i < node._kids.length; i++) if (node._kids[i]._type === 1) { out.push(node._kids[i]); walk(node._kids[i]); }
    })(this);
    return out;
  }
  querySelectorAll(selector) {
    var plan = compileSelector(selector), self = this;
    return this._all().filter(function (node) { return matchesAny(node, plan, self); });
  }
  querySelector(selector) {
    var plan = compileSelector(selector), all = this._all();
    for (var i = 0; i < all.length; i++) if (matchesAny(all[i], plan, this)) return all[i];
    return null;
  }
  matches(selector) { return matchesAny(this, compileSelector(selector), null); }
  closest(selector) {
    var plan = compileSelector(selector);
    for (var n = this; n && n._type === 1; n = n._parent) if (matchesAny(n, plan, null)) return n;
    return null;
  }
  getElementById(id) { return this._all().find(function (n) { return n.id === String(id); }) || null; }
  getElementsByTagName(name) {
    var want = String(name).toLowerCase();
    return this._all().filter(function (n) { return want === "*" || n._name === want; });
  }
  getElementsByClassName(names) {
    var want = String(names).split(/\s+/).filter(Boolean);
    return this._all().filter(function (n) { var has = n.classList; return want.every(function (c) { return has.indexOf(c) >= 0; }); });
  }
  getElementsByName(name) { return this._all().filter(function (n) { return n.getAttribute("name") === String(name); }); }
  get documentElement() { return this.querySelector("html"); }
  get body() { return this.querySelector("body"); }
  get head() { return this.querySelector("head"); }
  get title() { var t = this.querySelector("title"); return t ? t.textContent.trim() : ""; }
  toJSON() { return { nodeType: this._type, name: this._name, text: this.textContent }; }
  dispose() {}
}

var ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;

function parseHtml(html) {
  html = String(html == null ? "" : html);
  var doc = new DomNode(9, "#document", null), cur = doc, i = 0;
  var addText = function (text, raw) {
    if (!text) return;
    var node = new DomNode(3, "#text", cur);
    node._text = raw ? text : decodeEntities(text);
    cur._kids.push(node);
  };
  var closeImplied = function (names, stops) {
    for (var n = cur; n && n._type === 1; n = n._parent) {
      if (isIn(names, n._name)) { cur = n._parent; return; }
      if (isIn(stops, n._name)) return;
    }
  };
  while (i < html.length) {
    var lt = html.indexOf("<", i);
    if (lt < 0) { addText(html.slice(i)); break; }
    if (lt > i) { addText(html.slice(i, lt)); i = lt; }
    if (html.startsWith("<!--", i)) {
      var end = html.indexOf("-->", i + 4);
      var note = new DomNode(8, "#comment", cur);
      note._text = html.slice(i + 4, end < 0 ? html.length : end);
      cur._kids.push(note);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    var next = html[i + 1];
    if (next === "!" || next === "?") { var gt = html.indexOf(">", i); i = gt < 0 ? html.length : gt + 1; continue; }
    if (next === "/") {
      var stop = html.indexOf(">", i);
      if (stop < 0) break;
      var closing = html.slice(i + 2, stop).trim().toLowerCase().split(/[\s\/]/)[0];
      for (var up = cur; up && up._type === 1; up = up._parent) if (up._name === closing) { cur = up._parent; break; }
      i = stop + 1;
      continue;
    }
    var open = /^<([a-z][^\s\/>]*)/i.exec(html.slice(i, i + 80));
    if (!open) { addText("<"); i++; continue; }
    var tag = open[1].toLowerCase(), at = i + open[0].length, quote = "";
    for (; at < html.length; at++) {
      var ch = html[at];
      if (quote) { if (ch === quote) quote = ""; }
      else if ((ch === '"' || ch === "'") && /=\s*$/.test(html.slice(Math.max(i, at - 8), at))) quote = ch;
      else if (ch === ">") break;
    }
    var inner = html.slice(i + open[0].length, at);
    i = at + 1;
    if (tag === "li") closeImplied(" li ", " ul ol menu ");
    else if (tag === "dt" || tag === "dd") closeImplied(" dt dd ", " dl ");
    else if (tag === "tr") closeImplied(" tr ", " table thead tbody tfoot ");
    else if (tag === "td" || tag === "th") closeImplied(" td th ", " tr table ");
    else if (tag === "option") closeImplied(" option ", " select datalist ");
    else if (isIn(BLOCK_TAGS, tag)) closeImplied(" p ", " div section article td th li button body ");
    var node = new DomNode(1, tag, cur), m;
    ATTR.lastIndex = 0;
    while ((m = ATTR.exec(inner))) {
      var key = m[1].toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(node._attrs, key))
        node._attrs[key] = decodeEntities(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] || "");
    }
    cur._kids.push(node);
    if (isIn(VOID_TAGS, tag) || /\/\s*$/.test(inner) && isIn(" path use circle rect line polygon polyline ellipse g ", tag)) continue;
    cur = node;
    if (isIn(RAW_TAGS, tag) || isIn(TEXT_TAGS, tag)) {
      var tail = new RegExp("</" + tag + "\\s*>", "i").exec(html.slice(i));
      var body = tail ? html.slice(i, i + tail.index) : html.slice(i);
      addText(body, isIn(RAW_TAGS, tag));
      i = tail ? i + tail.index + tail[0].length : html.length;
      cur = node._parent;
    }
  }
  return doc;
}

function splitTop(text, mark) {
  var out = [], depth = 0, quote = "", from = 0;
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (quote) { if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === mark && !depth) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out;
}

var SELECTORS = Object.create(null);
function compileSelector(selector) {
  var key = String(selector);
  if (!SELECTORS[key]) SELECTORS[key] = splitTop(key, ",").map(compileOne);
  return SELECTORS[key];
}

function compileOne(text) {
  var s = text.trim(), steps = [], join = "", i = 0;
  while (i < s.length) {
    var gap = /^\s*([>+~]?)\s*/.exec(s.slice(i));
    if (gap[0]) { join = gap[1] || " "; i += gap[0].length; if (i >= s.length) break; }
    var step = { join: steps.length || gap[1] ? join || " " : "", tag: "", tests: [] };
    var from = i;
    while (i < s.length) {
      var rest = s.slice(i), m;
      if ((m = /^\*/.exec(rest))) { /* any tag */ }
      else if ((m = /^[a-z_][\w-]*/i.exec(rest)) && i === from) step.tag = m[0].toLowerCase();
      else if ((m = /^#((?:\\.|[\w-]|[^\x00-\x7f])+)/.exec(rest))) step.tests.push(["id", m[1].replace(/\\/g, "")]);
      else if ((m = /^\.((?:\\.|[\w-]|[^\x00-\x7f])+)/.exec(rest))) step.tests.push(["class", m[1].replace(/\\/g, "")]);
      else if ((m = /^\[\s*([^\s~|^$*=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*([is])?)?\s*\]/i.exec(rest)))
        step.tests.push(["attr", m[1].toLowerCase(), m[2] || "", m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] || "", (m[6] || "").toLowerCase() === "i"]);
      else if ((m = /^::?([a-z-]+)/i.exec(rest))) {
        var arg = null, len = m[0].length;
        if (rest[len] === "(") {
          var depth = 0, j = len;
          for (; j < rest.length; j++) { if (rest[j] === "(") depth++; else if (rest[j] === ")" && --depth === 0) break; }
          arg = rest.slice(len + 1, j); len = j + 1;
        }
        step.tests.push(["pseudo", m[1].toLowerCase(), arg]);
        m = [rest.slice(0, len)];
      } else break;
      i += m[0].length;
    }
    if (i === from) throw new Error("selector not understood: " + text);
    steps.push(step); join = "";
  }
  if (!steps.length) throw new Error("empty selector");
  return steps;
}

function nth(formula, index) {
  var f = String(formula).replace(/\s+/g, "").toLowerCase();
  if (f === "odd") f = "2n+1"; else if (f === "even") f = "2n";
  var m = /^([+-]?\d*)n([+-]\d+)?$/.exec(f);
  if (!m) return index === parseInt(f, 10);
  var a = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : 0;
  return a === 0 ? index === b : (index - b) / a >= 0 && (index - b) % a === 0;
}

function passes(node, test) {
  if (test[0] === "id") return node.id === test[1];
  if (test[0] === "class") return node.classList.indexOf(test[1]) >= 0;
  if (test[0] === "attr") {
    var have = node.getAttribute(test[1]);
    if (have === null) return false;
    var want = test[3];
    if (test[4]) { have = have.toLowerCase(); want = want.toLowerCase(); }
    switch (test[2]) {
      case "": return true;
      case "=": return have === want;
      case "~=": return have.split(/\s+/).indexOf(want) >= 0;
      case "|=": return have === want || have.startsWith(want + "-");
      case "^=": return !!want && have.startsWith(want);
      case "$=": return !!want && have.endsWith(want);
      default: return !!want && have.indexOf(want) >= 0;
    }
  }
  var kin = node._parent ? node._parent.children : [node], at = kin.indexOf(node);
  var same = kin.filter(function (n) { return n._name === node._name; });
  switch (test[1]) {
    case "first-child": return at === 0;
    case "last-child": return at === kin.length - 1;
    case "only-child": return kin.length === 1;
    case "nth-child": return nth(test[2], at + 1);
    case "nth-last-child": return nth(test[2], kin.length - at);
    case "first-of-type": return same[0] === node;
    case "last-of-type": return same[same.length - 1] === node;
    case "nth-of-type": return nth(test[2], same.indexOf(node) + 1);
    case "empty": return node._kids.length === 0;
    case "not": return !matchesAny(node, compileSelector(test[2]), null);
    case "is": case "where": case "matches": return matchesAny(node, compileSelector(test[2]), null);
    case "has": return node.querySelector(test[2]) !== null;
    case "contains": return node.textContent.toLowerCase().indexOf(String(test[2]).replace(/^["']|["']$/g, "").toLowerCase()) >= 0;
    case "root": return node._name === "html";
    case "scope": return true;
    default: throw new Error("selector not supported: :" + test[1]);
  }
}

function fits(node, step) {
  return (!step.tag || node._name === step.tag) && step.tests.every(function (t) { return passes(node, t); });
}

function matchFrom(node, steps, at, scope) {
  if (!fits(node, steps[at])) return false;
  var join = steps[at].join;
  if (at === 0) return !join || join === " " || (join === ">" && node._parent === scope);
  var n;
  if (join === ">") return !!node.parentElement && matchFrom(node.parentElement, steps, at - 1, scope);
  if (join === "+") { n = node.previousElementSibling; return !!n && matchFrom(n, steps, at - 1, scope); }
  if (join === "~") {
    for (n = node.previousElementSibling; n; n = n.previousElementSibling) if (matchFrom(n, steps, at - 1, scope)) return true;
    return false;
  }
  for (n = node.parentElement; n; n = n.parentElement) if (matchFrom(n, steps, at - 1, scope)) return true;
  return false;
}

function matchesAny(node, plan, scope) {
  return plan.some(function (steps) { return matchFrom(node, steps, steps.length - 1, scope); });
}
`,h=String.raw`
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8Encode(text) {
  var s = String(text), out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      var d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      else c = 0xfffd;
    } else if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

function utf8Decode(bytes) {
  var parts = [], chunk = "", i = 0;
  while (i < bytes.length) {
    var b = bytes[i++], need = 0, c = b;
    if (b >= 0xf0 && b < 0xf8) { need = 3; c = b & 7; }
    else if (b >= 0xe0 && b < 0xf0) { need = 2; c = b & 15; }
    else if (b >= 0xc2 && b < 0xe0) { need = 1; c = b & 31; }
    else if (b >= 0x80) c = 0xfffd;
    for (; need > 0; need--) {
      if (i >= bytes.length || (bytes[i] & 0xc0) !== 0x80) { c = 0xfffd; break; }
      c = (c << 6) | (bytes[i++] & 63);
    }
    chunk += c > 0xffff
      ? String.fromCharCode(0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 1023))
      : String.fromCharCode(c);
    if (chunk.length > 8192) { parts.push(chunk); chunk = ""; }
  }
  parts.push(chunk);
  return parts.join("");
}

function toBytes(value) {
  if (value == null) return new Uint8Array(0);
  if (typeof value === "string") return utf8Encode(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value.length === "number") return Uint8Array.from(value);
  return utf8Encode(String(value));
}

function base64Encode(bytes) {
  var parts = [], chunk = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var left = bytes.length - i;
    var n = (bytes[i] << 16) | ((left > 1 ? bytes[i + 1] : 0) << 8) | (left > 2 ? bytes[i + 2] : 0);
    chunk += B64[n >> 18] + B64[(n >> 12) & 63] + (left > 1 ? B64[(n >> 6) & 63] : "=") + (left > 2 ? B64[n & 63] : "=");
    if (chunk.length > 8192) { parts.push(chunk); chunk = ""; }
  }
  parts.push(chunk);
  return parts.join("");
}

var B64_AT = (function () {
  var t = {};
  for (var i = 0; i < 64; i++) t[B64[i]] = i;
  t["-"] = 62; t["_"] = 63;
  return t;
})();

function base64Decode(text) {
  var s = String(text).replace(/[\s=]+/g, "");
  var out = new Uint8Array(Math.floor((s.length * 3) / 4)), at = 0, acc = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    var v = B64_AT[s[i]];
    if (v === undefined) throw new Error("not base64");
    acc = ((acc << 6) | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[at++] = (acc >> bits) & 255; }
  }
  return out;
}

function binaryString(bytes) {
  var parts = [];
  for (var i = 0; i < bytes.length; i += 4096) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 4096)));
  return parts.join("");
}

function hex(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
  return s;
}

function padded(bytes, littleEndian) {
  var size = ((bytes.length + 8) >> 6) * 64 + 64;
  var out = new Uint8Array(size);
  out.set(bytes);
  out[bytes.length] = 0x80;
  var view = new DataView(out.buffer);
  var low = (bytes.length << 3) >>> 0, high = Math.floor(bytes.length / 0x20000000);
  view.setUint32(size - 8, littleEndian ? low : high, littleEndian);
  view.setUint32(size - 4, littleEndian ? high : low, littleEndian);
  return view;
}

var MD5_K = [], MD5_R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
for (var md5i = 0; md5i < 64; md5i++) MD5_K[md5i] = Math.floor(Math.abs(Math.sin(md5i + 1)) * 4294967296) | 0;

function md5(bytes) {
  var view = padded(bytes, true);
  var h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (var off = 0; off < view.byteLength; off += 64) {
    var a = h[0], b = h[1], c = h[2], d = h[3];
    for (var i = 0; i < 64; i++) {
      var f, g, r = i >> 4;
      if (r === 0) { f = (b & c) | (~b & d); g = i; }
      else if (r === 1) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
      else if (r === 2) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
      else { f = c ^ (b | ~d); g = (7 * i) & 15; }
      var sum = (a + f + MD5_K[i] + view.getInt32(off + g * 4, true)) | 0;
      var by = MD5_R[r * 4 + (i & 3)];
      a = d; d = c; c = b;
      b = (b + ((sum << by) | (sum >>> (32 - by)))) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  }
  var out = new DataView(new ArrayBuffer(16));
  for (var j = 0; j < 4; j++) out.setInt32(j * 4, h[j], true);
  return new Uint8Array(out.buffer);
}

var SHA_K = [], SHA_H = [];
(function () {
  var frac = function (n, p) { var r = Math.pow(n, 1 / p); return ((r - Math.floor(r)) * 4294967296) | 0; };
  for (var n = 2; SHA_K.length < 64; n++) {
    var prime = true;
    for (var d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (SHA_H.length < 8) SHA_H.push(frac(n, 2));
    SHA_K.push(frac(n, 3));
  }
})();

function sha256(bytes) {
  var view = padded(bytes, false), h = SHA_H.slice(), w = new Int32Array(64);
  var rot = function (x, n) { return (x >>> n) | (x << (32 - n)); };
  for (var off = 0; off < view.byteLength; off += 64) {
    for (var i = 0; i < 64; i++) {
      if (i < 16) { w[i] = view.getInt32(off + i * 4, false); continue; }
      var x = w[i - 15], y = w[i - 2];
      w[i] = (w[i - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[i - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0;
    }
    var v = h.slice();
    for (var k = 0; k < 64; k++) {
      var t1 = (v[7] + (rot(v[4], 6) ^ rot(v[4], 11) ^ rot(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + SHA_K[k] + w[k]) | 0;
      var t2 = ((rot(v[0], 2) ^ rot(v[0], 13) ^ rot(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]))) | 0;
      v = [(t1 + t2) | 0, v[0], v[1], v[2], (v[3] + t1) | 0, v[4], v[5], v[6]];
    }
    for (var q = 0; q < 8; q++) h[q] = (h[q] + v[q]) | 0;
  }
  var out = new DataView(new ArrayBuffer(32));
  for (var j = 0; j < 8; j++) out.setInt32(j * 4, h[j], false);
  return new Uint8Array(out.buffer);
}

var TextEncoderImpl = typeof TextEncoder !== "undefined" ? TextEncoder : class {
  get encoding() { return "utf-8"; }
  encode(text) { return utf8Encode(text === undefined ? "" : text); }
};
var TextDecoderImpl = typeof TextDecoder !== "undefined" ? TextDecoder : class {
  constructor(label) { this.encoding = String(label || "utf-8").toLowerCase(); }
  decode(value) {
    var bytes = toBytes(value);
    if (/^(iso-8859-1|latin1|ascii|windows-1252)$/.test(this.encoding)) return binaryString(bytes);
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
    return utf8Decode(bytes);
  }
};

function formDecode(s) {
  var plain = s.replace(/\+/g, " ");
  try { return decodeURIComponent(plain); } catch (e) { return plain; }
}
function formEncode(s) {
  return encodeURIComponent(s).replace(/%20/g, "+").replace(/[!'()~]/g, function (c) {
    return "%" + c.charCodeAt(0).toString(16).toUpperCase();
  });
}

class PlainSearchParams {
  constructor(init, changed) {
    this._list = []; this._changed = changed || null;
    if (init == null || init === "") return;
    if (typeof init === "object" && typeof init[Symbol.iterator] === "function") {
      for (var pair of init) this._list.push([String(pair[0]), String(pair[1])]);
    } else if (typeof init === "object") {
      for (var key of Object.keys(init)) this._list.push([key, String(init[key])]);
    } else {
      for (var bit of String(init).replace(/^\?/, "").split("&")) {
        if (!bit) continue;
        var eq = bit.indexOf("=");
        this._list.push(eq < 0 ? [formDecode(bit), ""] : [formDecode(bit.slice(0, eq)), formDecode(bit.slice(eq + 1))]);
      }
    }
  }
  _touch() { if (this._changed) this._changed(this.toString()); }
  get size() { return this._list.length; }
  get(name) { var hit = this._list.find(function (p) { return p[0] === String(name); }); return hit ? hit[1] : null; }
  getAll(name) { return this._list.filter(function (p) { return p[0] === String(name); }).map(function (p) { return p[1]; }); }
  has(name) { return this._list.some(function (p) { return p[0] === String(name); }); }
  append(name, value) { this._list.push([String(name), String(value)]); this._touch(); }
  delete(name) { this._list = this._list.filter(function (p) { return p[0] !== String(name); }); this._touch(); }
  set(name, value) {
    var at = this._list.findIndex(function (p) { return p[0] === String(name); });
    if (at < 0) this._list.push([String(name), String(value)]);
    else {
      this._list[at][1] = String(value);
      this._list = this._list.filter(function (p, i) { return i <= at || p[0] !== String(name); });
    }
    this._touch();
  }
  sort() { this._list.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); this._touch(); }
  forEach(fn, self) { for (var p of this._list.slice()) fn.call(self, p[1], p[0], this); }
  entries() { return this._list.map(function (p) { return p.slice(); })[Symbol.iterator](); }
  keys() { return this._list.map(function (p) { return p[0]; })[Symbol.iterator](); }
  values() { return this._list.map(function (p) { return p[1]; })[Symbol.iterator](); }
  [Symbol.iterator]() { return this.entries(); }
  toString() { return this._list.map(function (p) { return formEncode(p[0]) + "=" + formEncode(p[1]); }).join("&"); }
}

var PORTS = { "http:": "80", "https:": "443", "ws:": "80", "wss:": "443", "ftp:": "21" };

class PlainUrl {
  constructor(input, base) {
    var raw = String(input).trim();
    var abs = /^([a-z][a-z0-9+.-]*:)(.*)$/i.exec(raw);
    if (!abs) {
      if (base === undefined) throw new TypeError("Invalid URL");
      var b = new PlainUrl(base);
      if (/^\/\//.test(raw)) raw = b.protocol + raw;
      else if (raw[0] === "/") raw = b.origin + raw;
      else if (raw[0] === "?") raw = b.origin + b.pathname + raw;
      else if (raw[0] === "#" || raw === "") raw = b.origin + b.pathname + b.search + raw;
      else raw = b.origin + b.pathname.replace(/[^/]*$/, "") + raw;
      abs = /^([a-z][a-z0-9+.-]*:)(.*)$/i.exec(raw);
      if (!abs) throw new TypeError("Invalid URL");
    }
    this.protocol = abs[1].toLowerCase();
    this.username = ""; this.password = ""; this.hostname = ""; this.port = "";
    var rest = abs[2];
    var special = PORTS[this.protocol] !== undefined;
    if (special) rest = "//" + rest.replace(/^[\\/]+/, "");
    var m = /^(?:\/\/([^/?#\\]*))?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(rest);
    if (!m) throw new TypeError("Invalid URL");
    if (m[1] !== undefined) {
      var host = m[1], at = host.lastIndexOf("@");
      if (at >= 0) {
        var who = host.slice(0, at).split(":");
        this.username = who.shift(); this.password = who.join(":");
        host = host.slice(at + 1);
      }
      var hp = /^(\[[^\]]+\]|[^:]*)(?::(\d*))?$/.exec(host);
      if (!hp || (special && !hp[1]) || /[\s<>^|%]/.test(hp[1])) throw new TypeError("Invalid URL");
      this.hostname = hp[1].toLowerCase();
      this.port = hp[2] && hp[2] !== PORTS[this.protocol] ? String(+hp[2]) : "";
    }
    this.pathname = special ? this._dots(m[2].replace(/\\/g, "/")) : m[2];
    this._search = m[3] && m[3] !== "?" ? this._safe(m[3]) : "";
    this.hash = m[4] && m[4] !== "#" ? this._safe(m[4]) : "";
    var self = this;
    this._params = new PlainSearchParams(this._search, function (text) { self._search = text ? "?" + text : ""; });
  }
  _safe(s) { return s.replace(/[\s"<>]|[^\x00-\x7f]+/g, function (c) { try { return encodeURIComponent(c); } catch (e) { return ""; } }); }
  _dots(path) {
    var out = [], parts = path.replace(/^\//, "").split("/");
    for (var i = 0; i < parts.length; i++) {
      var last = i === parts.length - 1;
      if (parts[i] === "..") { out.pop(); if (last) out.push(""); }
      else if (parts[i] === ".") { if (last) out.push(""); }
      else out.push(this._safe(parts[i]));
    }
    return "/" + out.join("/");
  }
  get search() { return this._search; }
  set search(v) {
    var s = String(v); this._search = s && s !== "?" ? this._safe(s[0] === "?" ? s : "?" + s) : "";
    this._params._list = new PlainSearchParams(this._search)._list;
  }
  get searchParams() { return this._params; }
  get host() { return this.hostname + (this.port ? ":" + this.port : ""); }
  get origin() { return PORTS[this.protocol] === undefined ? "null" : this.protocol + "//" + this.host; }
  get href() {
    var who = this.username ? this.username + (this.password ? ":" + this.password : "") + "@" : "";
    return this.protocol + (this.hostname || PORTS[this.protocol] !== undefined ? "//" + who + this.host : "") + this.pathname + this._search + this.hash;
  }
  toString() { return this.href; }
  toJSON() { return this.href; }
  static canParse(input, base) { try { new PlainUrl(input, base); return true; } catch (e) { return false; } }
}

var UrlImpl = typeof URL !== "undefined" ? URL : PlainUrl;
var SearchParamsImpl = typeof URLSearchParams !== "undefined" ? URLSearchParams : PlainSearchParams;
`;function p(s,e){return`(function () {
${h}
${f}
${c}
${d}
harbor.register(createRuntime(harbor, ${JSON.stringify(s)}, ${JSON.stringify(e)}));
})();`}class a extends Error{type;url;constructor(e){super(e.message),this.name="SiteError",this.type=e.type,this.url=e.url}}const m=15e3,v=6e4;class y{worker;onState;constructor(e,i,n={}){this.onState=n.onState??(()=>{}),this.worker=new u({id:e.id,name:e.name,version:"",lang:"",nsfw:!1,repoUrl:"",source:"",hash:"",enabled:!0,hasTags:!1},{readyTimeoutMs:m,source:async()=>p(e.script,{config:e.config,settings:e.settings,savedState:e.savedState}),http:l(e.allowUrls,i),onLog:(t,r)=>n.onLog?.(r.map(String).join(" ").slice(0,500))})}async call(e,i={},n={}){let t;try{t=await this.worker.call(e,[i],n.timeoutMs??v,n.signal)}catch(r){if(r instanceof Error&&r.name==="AbortError")throw r;const o=r instanceof Error?r.message:String(r);throw new a({type:/timed out|did not start in time/.test(o)?"TooSlow":"Crashed",message:o})}if(!t||typeof t!="object")throw new a({type:"Crashed",message:"no answer"});if(!t.ok)throw new a(t.error);return typeof t.state=="string"&&this.onState(t.state),t.value}busy(){return this.worker.pendingCalls()>0}dispose(){this.worker.dispose()}}export{a as S,y as a};

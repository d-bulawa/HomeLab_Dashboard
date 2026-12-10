// Mace backend: one small Node process, built-in modules only (runs in the stock
// node:22-alpine image, no build). Stores one JSON document, uploaded files by content
// hash, timestamped backups and a change log in the data folder. One script, two
// collections, each in its own container with its own data folder:
//   MACE_COLLECTION=family (default)  Mace Family: the family tree at /api/tree, FAMILY_* settings
//   MACE_COLLECTION=meals             Mace Meals: the recipe book at /api/recipes, MEALS_* settings
//                                     (same routes otherwise; images only, no Immich)
//   MACE_COLLECTION=home              Mace Home: the house plan at /api/house, HOME_* settings
//                                     (images only: plan pictures; no Immich, no web import)
//
//   GET  /api/health                     no auth; { ok, auth, version, immich, emergency }
//   GET  /api/whoami                     { name }
//   GET  /api/tree                       tree JSON, ETag = version          (meals: /api/recipes, key "book")
//   PUT  /api/tree                       If-Match required; body { tree, changes: [{ summary }] }
//                                        409 { version, tree } when the version moved on
//   POST /api/files                      raw body, X-File-Name; type and size checked
//   GET  /api/files/:id                  the file (nosniff, sandboxed)
//   GET  /api/backups                    [{ id, at, size, people }]         (meals: recipes)
//   POST /api/backups/:id/restore        snapshots the current state first
//   GET  /api/changes?limit=             newest first
//   GET|POST /api/immich/…               read-only allowlist, forwarded to Immich (family only)
//   POST /api/import                     meals only: { url, kind: "page" | "image" } → the public web page
//                                        as { url, html }, or the image itself; never LAN addresses
//
//   node server.mjs --gc                 delete files no tree or backup refers to
//
// Settings (environment, MEALS_ instead of FAMILY_ for meals): FAMILY_PORT, FAMILY_DATA_DIR, FAMILY_ALLOWED_ORIGINS,
// FAMILY_AUTH (none | password | homeassistant), FAMILY_PASSWORD (with homeassistant: the
// emergency password, accepted only while Home Assistant is unreachable), FAMILY_HA_URL,
// FAMILY_HA_USERS, FAMILY_IMMICH_URL, FAMILY_MAX_FILE_MB, FAMILY_UID/FAMILY_GID (when started
// as root: owner of the data folder and the user the server then runs as), MEALS_WEB_IMPORT
// (on | off, default on: recipe import from public web pages).

import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { lookup as dnsLookup } from "node:dns";
import fs from "node:fs/promises";
import { createReadStream, mkdirSync, statSync, readdirSync, chownSync, lstatSync, accessSync, constants as fsConstants } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";

const COLLECTION = ["meals", "home"].includes(process.env.MACE_COLLECTION) ? process.env.MACE_COLLECTION : "family";
const MEALS = COLLECTION === "meals";
const HOME = COLLECTION === "home";
const FAMILY = COLLECTION === "family";
const PREFIX = COLLECTION.toUpperCase();
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith(`${PREFIX}_`)).map(([k, v]) => [`FAMILY_${k.slice(PREFIX.length + 1)}`, v]));
const NAME = `${COLLECTION}-api`;
const PORT = Number(env.FAMILY_PORT || { family: 8787, meals: 8788, home: 8792 }[COLLECTION]);
const DATA = path.resolve(env.FAMILY_DATA_DIR || `./${COLLECTION}-data`);
const ORIGINS = String(env.FAMILY_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const AUTH = ["none", "password", "homeassistant"].includes(env.FAMILY_AUTH) ? env.FAMILY_AUTH : "homeassistant";
const PASSWORD = env.FAMILY_PASSWORD || "";
const HA_URL = String(env.FAMILY_HA_URL || "").replace(/\/+$/, "");
const HA_USERS = String(env.FAMILY_HA_USERS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const IMMICH_URL = !FAMILY ? "" : String(env.FAMILY_IMMICH_URL || "").replace(/\/+$/, "");
const MAX_FILE = Number(env.FAMILY_MAX_FILE_MB || 20) * 1024 * 1024;
const MAX_TREE = ({ family: 16, meals: 32, home: 8 })[COLLECTION] * 1024 * 1024;
const WEB_IMPORT = MEALS && String(env.FAMILY_WEB_IMPORT || "on").toLowerCase() !== "off";
const VERSION = "1";
// What differs per collection: the document's route, key in the JSON bodies, file, check and count.
const DOC = {
  family: { route: "/api/tree", key: "tree", file: "tree.json", user: "x-family-user", fallbackUser: "family", what: "the family tree", count: "people" },
  meals: { route: "/api/recipes", key: "book", file: "recipes.json", user: "x-meals-user", fallbackUser: "meals", what: "the recipes", count: "recipes" },
  home: { route: "/api/house", key: "house", file: "house.json", user: "x-home-user", fallbackUser: "home", what: "the house plan", count: "floors" },
}[COLLECTION];

// Started as root with FAMILY_UID (the compose file does this): make the data folder ours,
// then drop to that user for good. Docker creates a missing bind-mount folder as root, which
// the PUID user could not write to.
if (process.getuid?.() === 0 && env.FAMILY_UID) {
  const uid = Number(env.FAMILY_UID), gid = Number(env.FAMILY_GID || env.FAMILY_UID);
  mkdirSync(DATA, { recursive: true });
  const own = (p) => {
    const st = lstatSync(p);
    if (st.uid !== uid || st.gid !== gid) chownSync(p, uid, gid);
    if (st.isDirectory()) for (const n of readdirSync(p)) own(path.join(p, n));
  };
  // Docker Desktop on Windows may refuse chown on its drive mounts; those are writable anyway
  try { if (statSync(DATA).uid !== uid) own(DATA); } catch (err) { console.warn(`${NAME}: could not take over ${DATA} (${err.code}), continuing`); }
  process.setgroups?.([gid]);
  process.setgid(gid);
  process.setuid(uid);
}
if (process.getuid?.() === 0) console.warn(`${NAME}: running as root; set ${PREFIX}_UID to drop privileges`);
try { mkdirSync(DATA, { recursive: true }); } catch { /* reported just below */ }
try { accessSync(DATA, fsConstants.W_OK); } catch { console.error(`${NAME}: ${DATA} is not writable for uid ${process.getuid?.()}; create it as the PUID user or fix its owner`); }

const TREE = path.join(DATA, DOC.file);
const FILES = path.join(DATA, "files");
const BACKUPS = path.join(DATA, "backups");
const CHANGES = path.join(DATA, "changes.jsonl");

// ── helpers ──

class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }

function send(res, status, body, headers = {}) {
  const data = body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(data);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, "Too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); } catch (err) { if (err.code === "ENOENT") return fallback; throw err; }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fh = await fs.open(tmp, "w");
  try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close(); }
  await fs.rename(tmp, file);
}

// One write at a time.
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

const emptyTree = () => MEALS ? { schema: 1, recipes: {}, files: {} }
  : HOME ? { schema: 1, v: 1, name: "Home", floors: [], devices: [], files: {} }
  : { schema: 1, meta: { homeId: null }, people: {}, unions: {}, files: {} };

// The stored state keeps the document under "tree" for the family, "book" for meals and "house" for home.
async function loadState() {
  const s = await readJson(TREE, null);
  return s && s[DOC.key] ? { ...s, tree: s[DOC.key] } : { version: 0, tree: emptyTree() };
}
const stored = (st) => FAMILY ? st : { version: st.version, savedAt: st.savedAt, savedBy: st.savedBy, [DOC.key]: st.tree };
const docOf = (backup) => backup?.[DOC.key];
const countOf = (doc) => { const c = doc?.[DOC.count]; return Array.isArray(c) ? c.length : Object.keys(c || {}).length; };

function checkTree(t) {
  const obj = (x) => x && typeof x === "object" && !Array.isArray(x);
  if (MEALS) return checkBook(t, obj);
  if (HOME) return checkHouse(t, obj);
  if (!obj(t) || t.schema !== 1 || !obj(t.people) || !obj(t.unions) || !obj(t.files) || !obj(t.meta)) throw new HttpError(400, "Not a family tree");
  for (const [id, p] of Object.entries(t.people)) if (!obj(p) || p.id !== id) throw new HttpError(400, "Broken person entry");
  for (const [id, u] of Object.entries(t.unions)) if (!obj(u) || u.id !== id || !Array.isArray(u.partners) || !Array.isArray(u.children)) throw new HttpError(400, "Broken relationship entry");
  for (const [id, f] of Object.entries(t.files)) if (!obj(f) || f.id !== id || !/^[a-f0-9]{32}$|^f_[\w-]+$/.test(id)) throw new HttpError(400, "Broken file entry");
}

function checkBook(b, obj) {
  if (!obj(b) || b.schema !== 1 || !obj(b.recipes) || !obj(b.files)) throw new HttpError(400, "Not a recipe book");
  for (const [id, r] of Object.entries(b.recipes)) if (!obj(r) || r.id !== id || !Array.isArray(r.ingredients) || !Array.isArray(r.steps)) throw new HttpError(400, "Broken recipe entry");
  for (const [id, f] of Object.entries(b.files)) if (!obj(f) || f.id !== id || !/^[a-f0-9]{32}$|^f_[\w-]+$/.test(id)) throw new HttpError(400, "Broken file entry");
  // shopping list and week plan (optional: books from before version 0.2 have neither)
  for (const key of ["shopping", "plan"]) {
    if (b[key] === undefined) continue;
    if (!obj(b[key])) throw new HttpError(400, `Broken ${key}`);
    for (const [id, x] of Object.entries(b[key])) if (!obj(x) || x.id !== id) throw new HttpError(400, `Broken ${key} entry`);
  }
}

// The house plan (Mace Home, model in tools/home/js/model/house.js): floors and devices are arrays,
// plan pictures in the files map like the other collections. Shape only; the tool normalizes the rest.
function checkHouse(h, obj) {
  if (!obj(h) || h.schema !== 1 || !Array.isArray(h.floors) || !Array.isArray(h.devices) || !obj(h.files)) throw new HttpError(400, "Not a house plan");
  if (h.floors.length > 20 || h.devices.length > 2000) throw new HttpError(400, "Too many floors or devices");
  for (const f of h.floors) {
    if (!obj(f) || typeof f.id !== "string" || !Array.isArray(f.walls) || !Array.isArray(f.rooms) || !Array.isArray(f.openings)) throw new HttpError(400, "Broken floor entry");
    if (f.walls.length > 5000 || f.rooms.length > 500 || f.openings.length > 2000) throw new HttpError(400, "Floor too large");
  }
  for (const d of h.devices) if (!obj(d) || typeof d.entity !== "string") throw new HttpError(400, "Broken device entry");
  for (const [id, f] of Object.entries(h.files)) if (!obj(f) || f.id !== id || !/^[a-f0-9]{32}$/.test(id)) throw new HttpError(400, "Broken file entry");
}

/** A change log entry from the client: English summary plus a message code and its values (for translation). */
function change(c) {
  const out = { summary: clean(c?.summary) };
  if (typeof c?.code === "string") out.code = clean(c.code, 100);
  if (c?.vars && typeof c.vars === "object") out.vars = Object.fromEntries(Object.entries(c.vars).slice(0, 6).map(([k, v]) => [clean(k, 20), clean(v, 100)]));
  return out;
}
const clean = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);

// ── auth ──

const failures = new Map(); // ip → { n, until }
function throttle(ip) {
  const f = failures.get(ip);
  if (f && f.n >= 10 && Date.now() < f.until) throw new HttpError(429, "Too many failed sign-ins, try again in a minute");
}
function failed(ip) {
  const f = failures.get(ip) || { n: 0, until: 0 };
  if (Date.now() > f.until) { f.n = 0; }
  f.n += 1; f.until = Date.now() + 60_000;
  failures.set(ip, f);
}

const haCache = new Map(); // sha256(token) → { user, exp }
const HA_TTL = 12 * 3600 * 1000;

function haUser(token) {
  return new Promise((resolve, reject) => {
    if (!HA_URL) return reject(new HttpError(500, `${PREFIX}_HA_URL is not set`));
    if (typeof WebSocket === "undefined") return reject(new HttpError(500, "This Node version has no WebSocket (needs Node 22)"));
    const ws = new WebSocket(`${HA_URL.replace(/^http/, "ws")}/api/websocket`);
    let done = false;
    const finish = (err, v) => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch { /* closed */ } err ? reject(err) : resolve(v); };
    const down = (msg) => new HttpError(503, msg, { code: "ha-unreachable" });
    const timer = setTimeout(() => finish(down("Home Assistant did not answer")), 8000);
    ws.onerror = () => finish(down("Home Assistant Unreachable"));
    ws.onclose = () => finish(down("Home Assistant Unreachable"));
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: token }));
      else if (m.type === "auth_invalid") finish(new HttpError(401, "Home Assistant rejected the token"));
      else if (m.type === "auth_ok") ws.send(JSON.stringify({ id: 1, type: "auth/current_user" }));
      else if (m.type === "result" && m.id === 1) m.success ? finish(null, { id: m.result.id, name: m.result.name }) : finish(new HttpError(401, "Home Assistant rejected the token"));
    };
  });
}

// Is Home Assistant up? (it greets every WebSocket with auth_required). Cached 30 s.
let haProbe = { at: 0, up: true };
function haReachable() {
  if (Date.now() - haProbe.at < 30_000) return Promise.resolve(haProbe.up);
  return new Promise((resolve) => {
    let ws, done = false;
    const finish = (up) => { if (done) return; done = true; clearTimeout(timer); try { ws?.close(); } catch { /* closed */ } haProbe = { at: Date.now(), up }; resolve(up); };
    const timer = setTimeout(() => finish(false), 5000);
    try { ws = new WebSocket(`${HA_URL.replace(/^http/, "ws")}/api/websocket`); } catch { finish(false); return; }
    ws.onmessage = (ev) => { try { finish(JSON.parse(ev.data).type === "auth_required"); } catch { finish(false); } };
    ws.onerror = () => finish(false);
    ws.onclose = () => finish(false);
  });
}

const sha = (s) => crypto.createHash("sha256").update(s).digest();

async function authenticate(req) {
  if (AUTH === "none") return { name: clean(req.headers[DOC.user], 60) || DOC.fallbackUser };
  const ip = req.socket.remoteAddress || "?";
  throttle(ip);
  const em = /^Emergency\s+(.+)$/i.exec(req.headers.authorization || "");
  if (em && AUTH === "homeassistant") {
    // emergency password: only while Home Assistant is down, logged as "<name> (emergency)"
    if (!PASSWORD || !HA_URL) throw new HttpError(403, "No emergency password is set", { code: "no-emergency" });
    if (!crypto.timingSafeEqual(sha(em[1].trim()), sha(PASSWORD))) { failed(ip); throw new HttpError(401, "Wrong emergency password", { code: "emergency-wrong" }); }
    if (await haReachable()) throw new HttpError(403, "Home Assistant is reachable again, sign in with your token", { code: "ha-reachable" });
    return { name: `${clean(req.headers[DOC.user], 60) || DOC.fallbackUser} (emergency)` };
  }
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  if (!m) throw new HttpError(401, "Not Signed In");
  const token = m[1].trim();
  if (AUTH === "password") {
    if (!PASSWORD) throw new HttpError(500, `${PREFIX}_PASSWORD is not set`);
    if (!crypto.timingSafeEqual(sha(token), sha(PASSWORD))) { failed(ip); throw new HttpError(401, "Wrong password"); }
    return { name: clean(req.headers[DOC.user], 60) || DOC.fallbackUser };
  }
  const key = sha(token).toString("hex");
  const hit = haCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.user;
  let user;
  try { user = await haUser(token); haProbe = { at: Date.now(), up: true }; } catch (err) {
    if (err.status === 401) failed(ip);
    if (err.status === 503) haProbe = { at: Date.now(), up: false };
    throw err;
  }
  if (HA_USERS.length && !HA_USERS.includes(user.name.toLowerCase()) && !HA_USERS.includes(user.id.toLowerCase())) throw new HttpError(403, `This Home Assistant user may not use ${DOC.what}`);
  haCache.set(key, { user, exp: Date.now() + HA_TTL });
  return user;
}

// ── files ──

const TYPES = !FAMILY
  ? { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } // recipe photos and plan pictures only
  : { "application/pdf": "pdf", "text/plain": "txt", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function sniff(buf) {
  const at = (i, ...xs) => xs.every((x, k) => buf[i + k] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  const head = buf.subarray(0, 4096);
  if (head.includes(0)) return null;
  try { new TextDecoder("utf-8", { fatal: true }).decode(head.length === 4096 ? head.subarray(0, 4090) : head); return "text/plain"; } catch { return null; }
}

// ── backups ──

const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, "-");
const fromStamp = (id) => new Date(id.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "$1T$2:$3:$4.$5Z"));

async function snapshot(state) {
  await writeAtomic(path.join(BACKUPS, `${stamp()}.json`), JSON.stringify(stored(state)));
  await prune();
}

/** Keep everything from the last 7 days, the newest per day for 90 days, then the newest per month. */
async function prune() {
  const names = (await fs.readdir(BACKUPS)).filter((n) => n.endsWith(".json")).sort().reverse();
  const now = Date.now(), seen = new Set();
  for (const n of names) {
    const d = fromStamp(n.slice(0, -5));
    if (isNaN(d)) continue;
    const age = (now - d.getTime()) / 86400000;
    if (age <= 7) continue;
    const key = age <= 90 ? `d${n.slice(0, 10)}` : `m${n.slice(0, 7)}`;
    if (seen.has(key)) await fs.rm(path.join(BACKUPS, n), { force: true });
    else seen.add(key);
  }
}

// ── Immich proxy ──

const IMMICH_ROUTES = [
  ["GET", /^\/api\/server\/version$/],
  ["GET", /^\/api\/search\/person$/],
  ["GET", /^\/api\/people\/[\w-]{1,64}$/],
  ["GET", /^\/api\/people\/[\w-]{1,64}\/statistics$/],
  ["GET", /^\/api\/people\/[\w-]{1,64}\/thumbnail$/],
  ["GET", /^\/api\/assets\/[\w-]{1,64}\/thumbnail$/],
  ["POST", /^\/api\/search\/metadata$/],
];

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v.startsWith("fd") || v.startsWith("fc") || v.startsWith("fe80") || (v.startsWith("::ffff:") && privateIp(v.slice(7)));
}

/** The Immich base URL to use: the configured one, or the browser's if it points into the LAN. */
async function immichTarget(header) {
  const wanted = String(header || "").trim().replace(/\/+$/, "") || IMMICH_URL;
  if (!wanted) throw new HttpError(400, "No Immich address");
  let u;
  try { u = new URL(wanted); } catch { throw new HttpError(400, "Bad Immich address"); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new HttpError(400, "Bad Immich address");
  if (IMMICH_URL) {
    if (u.origin !== new URL(IMMICH_URL).origin) throw new HttpError(403, "Only the configured Immich server is allowed");
    return IMMICH_URL;
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new HttpError(502, "Immich address not found"); });
  if (!addrs.length || !addrs.every((a) => privateIp(a.address))) throw new HttpError(403, "Immich must be in the local network (or set FAMILY_IMMICH_URL)");
  return u.origin + u.pathname.replace(/\/+$/, "");
}

async function immichProxy(req, res, sub, query) {
  const route = IMMICH_ROUTES.find(([m, re]) => m === req.method && re.test(sub));
  if (!route) throw new HttpError(404, "Not allowed");
  const base = await immichTarget(req.headers["x-immich-url"]);
  const key = String(req.headers["x-immich-key"] || "");
  if (!key) throw new HttpError(400, "No Immich API key");
  const body = req.method === "POST" ? await readBody(req, 64 * 1024) : undefined;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let r;
  try {
    r = await fetch(`${base}${sub}${query}`, {
      method: req.method, body, redirect: "manual", signal: ctrl.signal,
      headers: { "x-api-key": key, Accept: "application/json, image/*", ...(body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch { throw new HttpError(502, "Immich Unreachable"); } finally { clearTimeout(timer); }
  const type = r.headers.get("content-type") || "application/octet-stream";
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok) throw new HttpError(r.status === 401 || r.status === 403 ? 502 : r.status >= 500 ? 502 : r.status, r.status === 401 || r.status === 403 ? "Immich rejected the API key" : `Immich answered ${r.status}`);
  if (!/^(application\/json|image\/(jpeg|png|webp|avif))/.test(type)) throw new HttpError(502, "Unexpected answer from Immich");
  send(res, 200, buf, { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300" });
}

// ── recipe import (meals) ──
// Fetches a public web page or image for the recipe import. Only http(s) on the default ports,
// only public addresses (checked on every connection, also after redirects, so a name that
// resolves into the LAN is refused), at most 5 redirects, size and time limits.

function publicIp(ip) {
  if (privateIp(ip)) return false;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return !(a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0));
  }
  const v = ip.toLowerCase();
  return !(v === "::" || v.startsWith("ff") || v.startsWith("64:ff9b") || v.startsWith("2001:db8"));
}
function guardedLookup(host, opts, cb) {
  dnsLookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || !addrs.every((a) => publicIp(a.address))) return cb(Object.assign(new Error("blocked"), { code: "EBLOCKED" }));
    return opts?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}
const importUses = new Map(); // user → { n, until }
function importThrottle(name) {
  const now = Date.now(), u = importUses.get(name);
  if (!u || now > u.until) { importUses.set(name, { n: 1, until: now + 60_000 }); return; }
  if (++u.n > 30) throw new HttpError(429, "Too many imports, try again in a minute");
}

function webGet(target, { maxBytes, accept }, hops = 0) {
  let u;
  try { u = new URL(target); } catch { throw new HttpError(400, "Not a web address"); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new HttpError(400, "Only http and https addresses can be imported");
  if (u.port && u.port !== (u.protocol === "https:" ? "443" : "80")) throw new HttpError(400, "Only addresses on the standard ports can be imported");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) ? !publicIp(host) : /^(localhost|.*\.local|.*\.lan|.*\.home|.*\.internal|.*\.fritz\.box)$/i.test(host)) throw new HttpError(403, "Addresses in the local network cannot be imported");
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: "GET", lookup: guardedLookup, timeout: 15000,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MaceMeals/1.0; recipe import)", Accept: accept, "Accept-Language": "de,en;q=0.8", "Accept-Encoding": "gzip, deflate, br" },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (hops >= 5) return reject(new HttpError(502, "Too many redirects"));
        let next;
        try { next = new URL(res.headers.location, u).href; } catch { return reject(new HttpError(502, "Bad redirect")); }
        return resolve(webGet(next, { maxBytes, accept }, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new HttpError(502, `The website answered ${res.statusCode}`)); }
      const enc = String(res.headers["content-encoding"] || "").toLowerCase();
      const stream = enc === "gzip" ? res.pipe(zlib.createGunzip()) : enc === "deflate" ? res.pipe(zlib.createInflate()) : enc === "br" ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks = [];
      let size = 0;
      stream.on("data", (c) => { size += c.length; if (size > maxBytes) { req.destroy(); reject(new HttpError(413, "The page is too large")); } else chunks.push(c); });
      stream.on("end", () => resolve({ url: u.href, type: String(res.headers["content-type"] || ""), body: Buffer.concat(chunks) }));
      stream.on("error", () => reject(new HttpError(502, "The website sent a broken answer")));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (err) => reject(err instanceof HttpError ? err : err.code === "EBLOCKED" ? new HttpError(403, "Addresses in the local network cannot be imported") : new HttpError(502, err.message === "timeout" ? "The website did not answer in time" : "Website unreachable")));
    req.end();
  });
}

async function importRoute(req, res, user) {
  if (!WEB_IMPORT) throw new HttpError(403, "Web import is switched off on the meals server");
  let body;
  try { body = JSON.parse((await readBody(req, 8 * 1024)).toString("utf8")); } catch (err) { if (err instanceof HttpError) throw err; throw new HttpError(400, "Bad JSON"); }
  importThrottle(user.name);
  if (body?.kind === "image") {
    const r = await webGet(String(body.url || ""), { maxBytes: MAX_FILE, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" });
    const type = sniff(r.body);
    if (!type || !TYPES[type]) throw new HttpError(415, "The photo is not a JPEG, PNG or WebP image");
    return send(res, 200, r.body, { "Content-Type": type, "X-Content-Type-Options": "nosniff" });
  }
  const r = await webGet(String(body?.url || ""), { maxBytes: 4 * 1024 * 1024, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" });
  if (!/html|xml|text\/plain|^$/i.test(r.type)) throw new HttpError(415, "This address is not a web page");
  const charset = /charset=["']?([\w-]+)/i.exec(r.type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(r.body.subarray(0, 4096).toString("latin1"))?.[1] || "utf-8";
  let html;
  try { html = new TextDecoder(charset.toLowerCase()).decode(r.body); } catch { html = new TextDecoder("utf-8").decode(r.body); }
  return send(res, 200, { url: r.url, html });
}

// ── routes ──

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/api/health" && req.method === "GET") return send(res, 200, { ok: true, auth: AUTH, version: VERSION, ...(MEALS ? { collection: COLLECTION, webImport: WEB_IMPORT } : HOME ? { collection: COLLECTION } : { immich: !!IMMICH_URL }), emergency: AUTH === "homeassistant" && !!PASSWORD });
  if (!p.startsWith("/api/")) throw new HttpError(404, "Not found");
  const user = await authenticate(req);

  if (p === "/api/whoami" && req.method === "GET") return send(res, 200, { name: user.name });

  // Kennzahlen für die Dashboard-Karte (Homepage customapi): nur Anzahlen, keine Inhalte
  if (p === "/api/summary" && req.method === "GET") {
    const t = (await loadState()).tree || {};
    const n = (o) => Object.keys(o || {}).length;
    if (FAMILY) return send(res, 200, { people: n(t.people), families: n(t.unions), files: n(t.files) });
    if (HOME) {
      const floors = Array.isArray(t.floors) ? t.floors : [];
      return send(res, 200, { floors: floors.length, rooms: floors.reduce((s, f) => s + (Array.isArray(f?.rooms) ? f.rooms.length : 0), 0), devices: Array.isArray(t.devices) ? t.devices.length : 0 });
    }
    const today = new Date().toISOString().slice(0, 10);
    return send(res, 200, {
      recipes: n(t.recipes),
      planned: Object.values(t.plan || {}).filter((e) => String(e?.date || "") >= today).length,
      shopping: Object.values(t.shopping || {}).filter((x) => !x?.done).length,
    });
  }

  if (p === DOC.route && req.method === "GET") {
    const s = await loadState();
    return send(res, 200, JSON.stringify(s.tree), { ETag: `"${s.version}"` });
  }

  if (p === DOC.route && req.method === "PUT") {
    const match = /^"?(\d+)"?$/.exec(String(req.headers["if-match"] || "").trim());
    if (!match) throw new HttpError(428, "If-Match is required");
    let body;
    try { body = JSON.parse((await readBody(req, MAX_TREE)).toString("utf8")); } catch (err) { if (err instanceof HttpError) throw err; throw new HttpError(400, "Bad JSON"); }
    checkTree(body?.[DOC.key]);
    return serial(async () => {
      const cur = await loadState();
      if (String(cur.version) !== match[1]) return send(res, 409, { version: String(cur.version), [DOC.key]: cur.tree });
      const next = { version: cur.version + 1, savedAt: new Date().toISOString(), savedBy: user.name, tree: body[DOC.key] };
      await writeAtomic(TREE, JSON.stringify(stored(next)));
      await snapshot(next);
      const at = next.savedAt;
      const lines = (Array.isArray(body.changes) ? body.changes : []).slice(0, 50).map((c) => JSON.stringify({ at, user: user.name, ...change(c) }));
      if (lines.length) await fs.appendFile(CHANGES, lines.join("\n") + "\n");
      send(res, 200, { version: String(next.version) }, { ETag: `"${next.version}"` });
    });
  }

  if (p === "/api/files" && req.method === "POST") {
    const buf = await readBody(req, MAX_FILE);
    if (!buf.length) throw new HttpError(400, "Empty file");
    const type = sniff(buf);
    if (!type || !TYPES[type]) throw new HttpError(415, "File Type Not Allowed");
    const id = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);
    const file = path.join(FILES, id);
    try { await fs.writeFile(file, buf, { flag: "wx" }); } catch (err) { if (err.code !== "EEXIST") throw err; } // same content, same id: never overwritten
    let name = "file";
    try { name = clean(decodeURIComponent(String(req.headers["x-file-name"] || "file")), 180); } catch { /* keep default */ }
    return send(res, 201, { id, name, type, size: buf.length });
  }

  let m = /^\/api\/files\/([a-f0-9]{32})$/.exec(p);
  if (m && req.method === "GET") {
    const file = path.join(FILES, m[1]);
    let head;
    try { const fh = await fs.open(file); try { head = Buffer.alloc(4096); const { bytesRead } = await fh.read(head, 0, 4096, 0); head = head.subarray(0, bytesRead); } finally { await fh.close(); } } catch { throw new HttpError(404, "File Not Found"); }
    const type = sniff(head) || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type === "text/plain" ? "text/plain; charset=utf-8" : type,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline", "Cache-Control": "private, max-age=31536000, immutable",
    });
    return createReadStream(file).pipe(res);
  }

  if (p === "/api/backups" && req.method === "GET") {
    const names = (await fs.readdir(BACKUPS)).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, 200);
    const out = [];
    for (const n of names) {
      const st = await fs.stat(path.join(BACKUPS, n));
      let count = null;
      try { count = countOf(docOf(await readJson(path.join(BACKUPS, n), {}))); } catch { /* broken backup */ }
      out.push({ id: n.slice(0, -5), at: fromStamp(n.slice(0, -5)).toISOString(), size: st.size, [DOC.count]: count });
    }
    return send(res, 200, out);
  }

  m = /^\/api\/backups\/([\w-]{10,40})\/restore$/.exec(p);
  if (m && req.method === "POST") {
    return serial(async () => {
      const b = docOf(await readJson(path.join(BACKUPS, `${m[1]}.json`), null));
      if (!b) throw new HttpError(404, "Backup Not Found");
      const cur = await loadState();
      await snapshot(cur);
      const next = { version: cur.version + 1, savedAt: new Date().toISOString(), savedBy: user.name, tree: b };
      await writeAtomic(TREE, JSON.stringify(stored(next)));
      await fs.appendFile(CHANGES, JSON.stringify({ at: next.savedAt, user: user.name, summary: `Restored backup from ${fromStamp(m[1]).toISOString().slice(0, 16).replace("T", " ")}` }) + "\n");
      send(res, 200, { version: String(next.version) });
    });
  }

  if (p === "/api/changes" && req.method === "GET") {
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit")) || 50));
    let text = "";
    try { text = await fs.readFile(CHANGES, "utf8"); } catch { /* none yet */ }
    const lines = text.trim().split("\n").filter(Boolean).slice(-limit).reverse();
    return send(res, 200, lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean));
  }

  if (MEALS && p === "/api/import" && req.method === "POST") return importRoute(req, res, user);
  if (FAMILY && p.startsWith("/api/immich/")) return immichProxy(req, res, p.slice("/api/immich".length), url.search);

  throw new HttpError(404, "Not found");
}

function cors(req, res) {
  const origin = String(req.headers.origin || "").replace(/\/+$/, "");
  if (!origin) return true;
  // same origin (through the gateway path, e.g. /home-api/ on the dashboard's host): no CORS needed
  try { if (new URL(origin).host === String(req.headers.host || "")) return true; } catch { return false; }
  if (!ORIGINS.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Expose-Headers", "ETag");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", MEALS ? "Authorization, Content-Type, If-Match, X-File-Name, X-Meals-User" : HOME ? "Authorization, Content-Type, If-Match, X-File-Name, X-Home-User" : "Authorization, Content-Type, If-Match, X-File-Name, X-Family-User, X-Immich-Key, X-Immich-Url");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  return true;
}

async function gc() {
  const used = new Set();
  const collect = (t) => { for (const id of Object.keys(t?.files || {})) used.add(id); };
  collect((await loadState()).tree);
  for (const n of await fs.readdir(BACKUPS)) if (n.endsWith(".json")) collect(docOf(await readJson(path.join(BACKUPS, n), {})));
  let removed = 0;
  for (const n of await fs.readdir(FILES)) if (/^[a-f0-9]{32}$/.test(n) && !used.has(n)) { await fs.rm(path.join(FILES, n)); removed++; }
  console.log(`gc: removed ${removed} unreferenced file(s)`);
}

async function main() {
  await fs.mkdir(FILES, { recursive: true });
  await fs.mkdir(BACKUPS, { recursive: true });
  if (process.argv.includes("--gc")) return gc();
  if (AUTH === "none") console.warn(`${NAME}: ${PREFIX}_AUTH=none, anyone in the network can read and change ${DOC.what}`);
  if (AUTH === "password" && !PASSWORD) console.warn(`${NAME}: ${PREFIX}_PASSWORD is empty, every request will fail`);
  if (AUTH === "homeassistant" && !HA_URL) console.warn(`${NAME}: ${PREFIX}_HA_URL is empty, every request will fail`);
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (!cors(req, res)) return send(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") return send(res, 204);
    try { await handle(req, res); } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(`${NAME}:`, err?.stack || err);
      if (!res.headersSent) send(res, status, { error: err instanceof HttpError ? err.message : "Server error", ...(err?.extra?.code ? { code: err.extra.code } : {}) });
      else res.destroy();
    }
  });
  server.requestTimeout = 300_000;
  server.listen(PORT, () => console.log(`${NAME} listening on ${PORT}, auth=${AUTH}, data=${DATA}`));
}

main().catch((err) => { console.error(err); process.exit(1); });

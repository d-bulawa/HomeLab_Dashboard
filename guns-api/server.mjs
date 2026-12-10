// Mace Guns backend: inventory, ammunition bookings, sessions and target results of Mace Guns (tools/guns).
// Node 22, built-in modules only (runs in the stock node:22-alpine image, no build). Sensitive data (what is
// owned, and so what could be where), so:
//   - data only in GUNS_DATA_DIR (./guns-data, gitignored), never under tools/ (served without login)
//   - every request is authenticated (Home Assistant user) and checked against a FIXED user list
//     (GUNS_USERS, roles write/read); nobody else gets in, and there is no emergency password
//   - the book is rebuilt from a fixed list of fields (validate.mjs): no storage location, safe code or
//     key hiding place can be stored, unknown fields are dropped
//   - photos: type sniffed from the bytes, metadata (EXIF/GPS, XMP, ICC, comments) cut out, stored under
//     the SHA-256 of the cleaned bytes; target photos are never uploaded at all (evaluated in the browser)
//   - the log (changes.jsonl) and the console never contain makes, models, serial numbers or amounts
//   - nothing is encrypted by the app: the folder is meant to live on an encrypted volume (README)
//
//   GET  /api/health                  no auth: { ok, auth, version }
//   GET  /api/whoami                  { id, name, role }
//   GET  /api/book                    the whole book (ETag = version); readers get it without serial
//                                     numbers and permit entries                           (read)
//   PUT  /api/book                    If-Match; { book, changes: [{ summary }] }          (write)
//   POST /api/files                   raw JPEG/PNG body → { id }                           (write)
//   GET  /api/files/:sha256           the photo                                            (read)
//   GET  /api/backups                 [{ id, at, guns, sessions }]                         (write)
//   POST /api/backups/:id/restore                                                          (write)
//   GET  /api/changes                 the change log without contents                      (write)
//
// Settings: GUNS_PORT, GUNS_DATA_DIR, GUNS_ALLOWED_ORIGINS (only for direct access; through the gateway /guns-api
// the page and the API share one origin), GUNS_AUTH (homeassistant | none), GUNS_HA_URL,
// GUNS_USERS (required: "name-or-id:write,name-or-id:read"), GUNS_UID/GUNS_GID, GUNS_MAX_MB (body, 16),
// GUNS_MAX_FILE_MB (photo, 8).

import http from "node:http";
import fs from "node:fs/promises";
import { mkdirSync, statSync, readdirSync, chownSync, lstatSync, accessSync, constants as fsConstants } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseUsers, roleOf, can } from "./access.mjs";
import { checkBook, emptyBook, fileRefs, HASH } from "./validate.mjs";
import { cleanImage, sniff, MIME } from "./images.mjs";

const NAME = "guns-api";
const PORT = Number(process.env.GUNS_PORT || 8791);
const DATA = path.resolve(process.env.GUNS_DATA_DIR || "./guns-data");
const ORIGINS = String(process.env.GUNS_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const AUTH = ["none", "homeassistant"].includes(process.env.GUNS_AUTH) ? process.env.GUNS_AUTH : "homeassistant";
const HA_URL = String(process.env.GUNS_HA_URL || "").replace(/\/+$/, "");
const USERS = parseUsers(process.env.GUNS_USERS);
const MAX_BODY = Number(process.env.GUNS_MAX_MB || 16) * 1024 * 1024;
const MAX_FILE = Number(process.env.GUNS_MAX_FILE_MB || 8) * 1024 * 1024;
const VERSION = "1";

if (process.getuid?.() === 0 && process.env.GUNS_UID) {
  const uid = Number(process.env.GUNS_UID), gid = Number(process.env.GUNS_GID || process.env.GUNS_UID);
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const own = (p) => { const st = lstatSync(p); if (st.uid !== uid || st.gid !== gid) chownSync(p, uid, gid); if (st.isDirectory()) for (const n of readdirSync(p)) own(path.join(p, n)); };
  try { if (statSync(DATA).uid !== uid) own(DATA); } catch (err) { console.warn(`${NAME}: could not take over the data folder (${err.code}), continuing`); }
  process.setgroups?.([gid]); process.setgid(gid); process.setuid(uid);
}
if (process.getuid?.() === 0) console.warn(`${NAME}: running as root; set GUNS_UID to drop privileges`);
try { mkdirSync(DATA, { recursive: true, mode: 0o700 }); } catch { /* reported below */ }
try { accessSync(DATA, fsConstants.W_OK); } catch { console.error(`${NAME}: the data folder is not writable for uid ${process.getuid?.()}`); }

const BOOK = path.join(DATA, "book.json");
const FILES = path.join(DATA, "files");
const BACKUPS = path.join(DATA, "backups");
const CHANGES = path.join(DATA, "changes.jsonl");

class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const clean = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);

function send(res, status, body, headers = {}) {
  const data = body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(data);
}
async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, "Too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJsonBody(req, limit = MAX_BODY) {
  try { return JSON.parse((await readBody(req, limit)).toString("utf8")); } catch (err) { if (err instanceof HttpError) throw err; throw new HttpError(400, "Bad JSON"); }
}
async function readJson(file, fallback) { try { return JSON.parse(await fs.readFile(file, "utf8")); } catch (err) { if (err.code === "ENOENT") return fallback; throw err; } }
async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fh = await fs.open(tmp, "w", 0o600);
  try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close(); }
  await fs.rename(tmp, file);
}
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

// ── auth: the browser's own Home Assistant token, checked over the HA WebSocket, then the fixed user list ──
const failures = new Map();
function throttle(ip) { const f = failures.get(ip); if (f && f.n >= 10 && Date.now() < f.until) throw new HttpError(429, "Too many failed sign-ins, try again in a minute"); }
function failed(ip) { const f = failures.get(ip) || { n: 0, until: 0 }; if (Date.now() > f.until) f.n = 0; f.n += 1; f.until = Date.now() + 60_000; failures.set(ip, f); }
const haCache = new Map();
const HA_TTL = 12 * 3600 * 1000;

function haUser(token) {
  return new Promise((resolve, reject) => {
    if (!HA_URL) return reject(new HttpError(500, "GUNS_HA_URL is not set"));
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
      else if (m.type === "result" && m.id === 1) m.success ? finish(null, { id: String(m.result.id).toLowerCase(), name: clean(m.result.name, 60) }) : finish(new HttpError(401, "Home Assistant rejected the token"));
    };
  });
}
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** → { id, name, role }. Users missing from GUNS_USERS get 403 (they are signed in, but not allowed). */
async function authenticate(req) {
  let user;
  if (AUTH === "none") {
    const name = clean(req.headers["x-guns-user"], 60).trim() || "dev";
    user = { id: name.toLowerCase(), name };
  } else {
    const ip = req.socket.remoteAddress || "?";
    throttle(ip);
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
    if (!m) throw new HttpError(401, "Not Signed In");
    const key = sha(m[1].trim());
    const hit = haCache.get(key);
    if (hit && hit.exp > Date.now()) user = hit.user;
    else {
      try { user = await haUser(m[1].trim()); } catch (err) { if (err.status === 401) failed(ip); throw err; }
      haCache.set(key, { user, exp: Date.now() + HA_TTL });
    }
  }
  const role = roleOf(USERS, user);
  if (role === "none") throw new HttpError(403, "This user may not use Mace Guns", { code: "not-listed" });
  return { ...user, role };
}

// ── the book on disk ──
const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, "-");
const fromStamp = (id) => new Date(id.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "$1T$2:$3:$4.$5Z"));
async function loadBook() { return (await readJson(BOOK, null)) || { schema: 1, ...emptyBook(), version: 0 }; }
async function saveBook(book, user) {
  book.version = (book.version || 0) + 1; book.savedAt = new Date().toISOString(); book.savedBy = user.name;
  const json = JSON.stringify(book);
  await writeAtomic(BOOK, json);
  await writeAtomic(path.join(BACKUPS, `${stamp()}.json`), json);
  await prune();
  gcFiles(book).catch((err) => console.warn(`${NAME}: file cleanup failed (${err?.code || err?.name})`));
}
/** Keep everything of the last 7 days, the newest per day for 90 days, then the newest per month. */
async function prune() {
  const names = (await fs.readdir(BACKUPS)).filter((n) => n.endsWith(".json")).sort().reverse();
  const now = Date.now(), seen = new Set();
  for (const n of names) {
    const d = fromStamp(n.slice(0, -5)); if (isNaN(d)) continue;
    const age = (now - d.getTime()) / 86400000;
    if (age <= 7) continue;
    const key = age <= 90 ? `d${n.slice(0, 10)}` : `m${n.slice(0, 7)}`;
    if (seen.has(key)) await fs.rm(path.join(BACKUPS, n), { force: true }); else seen.add(key);
  }
}
/** Photos no longer used by the book or any backup are removed (at most once an hour; new uploads get a day). */
let lastGc = 0;
async function gcFiles(book, force = false) {
  if (!force && Date.now() - lastGc < 3600_000) return;
  lastGc = Date.now();
  const keep = fileRefs(book);
  for (const n of await fs.readdir(BACKUPS)) if (n.endsWith(".json")) for (const h of fileRefs(await readJson(path.join(BACKUPS, n), {}))) keep.add(h);
  for (const n of await fs.readdir(FILES)) {
    const h = n.split(".")[0];
    if (keep.has(h)) continue;
    const st = await fs.stat(path.join(FILES, n));
    if (Date.now() - st.mtimeMs > 86400_000) await fs.rm(path.join(FILES, n), { force: true });
  }
}
async function hasFile(h) {
  for (const type of ["jpeg", "png"]) { try { await fs.access(path.join(FILES, `${h}.${type}`)); return true; } catch { /* next */ } }
  return false;
}
async function log(user, summary) {
  await fs.appendFile(CHANGES, JSON.stringify({ at: new Date().toISOString(), user: user.name, summary: clean(summary, 120) }) + "\n", { mode: 0o600 });
}
/** The book as a user may see it: readers get no serial numbers and no permit entries (only writers need them). */
function view(b, role = "write") {
  const out = { ...b, version: String(b.version) };
  if (role !== "write") out.guns = Object.fromEntries(Object.entries(b.guns || {}).map(([k, g]) => [k, { ...g, serial: "", permit: "", restricted: true }]));
  return out;
}
function need(user, action) { if (!can(user.role, action)) throw new HttpError(403, "You can only read Mace Guns", { code: "read-only" }); }

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/api/health" && req.method === "GET") return send(res, 200, { ok: true, auth: AUTH, version: VERSION });
  if (!p.startsWith("/api/")) throw new HttpError(404, "Not found");
  const user = await authenticate(req);

  if (p === "/api/whoami" && req.method === "GET") return send(res, 200, { id: user.id, name: user.name, role: user.role });

  if (p === "/api/book" && req.method === "GET") {
    need(user, "view");
    const b = await loadBook();
    return send(res, 200, view(b, user.role), { ETag: `"${b.version}"` });
  }
  if (p === "/api/book" && req.method === "PUT") {
    need(user, "write");
    const match = /^"?(\d+)"?$/.exec(String(req.headers["if-match"] || "").trim());
    if (!match) throw new HttpError(428, "If-Match is required");
    const body = await readJsonBody(req);
    return serial(async () => {
      const cur = await loadBook();
      if (String(cur.version) !== match[1]) return send(res, 409, view(cur));
      let data;
      try { data = checkBook(body?.book); } catch (err) { throw new HttpError(400, err.message); }
      for (const h of fileRefs(data)) if (!(await hasFile(h))) throw new HttpError(400, "A photo was not uploaded");
      const next = { schema: 1, ...data, version: cur.version };
      await saveBook(next, user);
      for (const c of (Array.isArray(body.changes) ? body.changes : []).slice(0, 20)) await log(user, clean(c?.summary, 120));
      send(res, 200, { version: String(next.version) }, { ETag: `"${next.version}"` });
    });
  }

  if (p === "/api/files" && req.method === "POST") {
    need(user, "upload");
    const raw = await readBody(req, MAX_FILE);
    let img;
    try { img = cleanImage(raw); } catch (err) { throw new HttpError(415, err.message); }
    const id = crypto.createHash("sha256").update(img.buf).digest("hex");
    const file = path.join(FILES, `${id}.${img.type}`);
    try { await fs.access(file); } catch { await writeAtomic(file, img.buf); }
    return send(res, 201, { id });
  }
  let m = /^\/api\/files\/([a-f0-9]{64})$/.exec(p);
  if (m && req.method === "GET") {
    need(user, "files");
    for (const type of ["jpeg", "png"]) {
      let buf;
      try { buf = await fs.readFile(path.join(FILES, `${m[1]}.${type}`)); } catch { continue; }
      if (sniff(buf) !== type) break;
      return send(res, 200, buf, { "Content-Type": MIME[type], "Cache-Control": "private, max-age=31536000, immutable", "Content-Disposition": "inline" });
    }
    throw new HttpError(404, "Photo Not Found");
  }

  if (p === "/api/backups" && req.method === "GET") {
    need(user, "restore");
    const names = (await fs.readdir(BACKUPS)).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, 100);
    const out = [];
    for (const n of names) { const b = await readJson(path.join(BACKUPS, n), {}); out.push({ id: n.slice(0, -5), at: fromStamp(n.slice(0, -5)).toISOString(), guns: Object.keys(b.guns || {}).length, sessions: Object.keys(b.sessions || {}).length }); }
    return send(res, 200, out);
  }
  m = /^\/api\/backups\/([\w-]{10,40})\/restore$/.exec(p);
  if (m && req.method === "POST") {
    need(user, "restore");
    return serial(async () => {
      const b = await readJson(path.join(BACKUPS, `${m[1]}.json`), null);
      if (!b) throw new HttpError(404, "Backup Not Found");
      const cur = await loadBook();
      let data; try { data = checkBook(b); } catch (err) { throw new HttpError(400, err.message); }
      const next = { schema: 1, ...data, version: cur.version };
      await saveBook(next, user); await log(user, `Restored backup from ${fromStamp(m[1]).toISOString().slice(0, 16).replace("T", " ")}`);
      send(res, 200, { version: String(next.version) });
    });
  }

  if (p === "/api/changes" && req.method === "GET") {
    need(user, "changes");
    let text = ""; try { text = await fs.readFile(CHANGES, "utf8"); } catch { /* none */ }
    const lines = text.trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).slice(-200).reverse();
    return send(res, 200, lines);
  }
  throw new HttpError(404, "Not found");
}

function cors(req, res) {
  const origin = String(req.headers.origin || "").replace(/\/+$/, "");
  if (!origin) return true;
  let sameHost = false;
  try { sameHost = new URL(origin).host === String(req.headers.host || ""); } catch { /* bad origin */ }
  if (sameHost) return true;                       // through the gateway (/guns-api): same origin, no CORS headers needed
  if (!ORIGINS.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Expose-Headers", "ETag");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, X-Guns-User");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  return true;
}

export async function start() {
  for (const d of [FILES, BACKUPS]) await fs.mkdir(d, { recursive: true, mode: 0o700 });
  if (!USERS.size) console.warn(`${NAME}: GUNS_USERS is empty, nobody can sign in`);
  if (AUTH === "none") console.warn(`${NAME}: GUNS_AUTH=none, the user comes from a header: for development only`);
  if (AUTH === "homeassistant" && !HA_URL) console.warn(`${NAME}: GUNS_HA_URL is empty, every request will fail`);
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (!cors(req, res)) return send(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") return send(res, 204);
    try { await handle(req, res); } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(`${NAME}: ${err?.name || "Error"} ${err?.code || ""}`);   // never the message or body: it could hold data
      if (!res.headersSent) send(res, status, { error: err instanceof HttpError ? err.message : "Server error", ...(err?.extra?.code ? { code: err.extra.code } : {}) });
      else res.destroy();
    }
  });
  server.requestTimeout = 120_000;
  await new Promise((r) => server.listen(PORT, r));
  console.log(`${NAME} listening on ${server.address().port}, auth=${AUTH}, ${USERS.size} user(s)`);
  return server;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.mjs")) start().catch((err) => { console.error(err?.name, err?.code); process.exit(1); });

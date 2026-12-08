// Mace Money backend: accounts and bookings of Mace Money (tools/money). Node 22, built-in modules only
// (runs in the stock node:22-alpine image, no build). Sensitive financial data, so:
//   - data only in MONEY_DATA_DIR (./money-data, gitignored), never under tools/ (served without login)
//   - every request is authenticated (Home Assistant user) and every account checked against its owner
//     and shares on the server (access.mjs); a stranger gets 404, not 403
//   - statement files (PDF/CSV/XML) are read in the browser and NEVER uploaded; only parsed bookings arrive
//   - the log (changes.jsonl) and the console never contain bookings, amounts, names of payees or IBANs
//   - nothing is encrypted by the app: the folder is meant to live on an encrypted volume (see README)
//
//   GET  /api/health                      no auth: { ok, auth, version }
//   GET  /api/whoami                      { id, name }
//   GET  /api/users                       other users who have signed in once (for sharing): [{ id, name }]
//   GET  /api/summary                     counts for the dashboard card (accounts, bookings, latest date)
//   GET  /api/accounts                    accounts the user may see, with their role
//   POST /api/accounts                    create (the user becomes the owner)
//   GET  /api/accounts/:id                the account with bookings (ETag = version); shares only for the owner
//   PUT  /api/accounts/:id/data           If-Match; { txns, statements, rules, categories, dismissed, changes } (edit)
//   PATCH /api/accounts/:id               name, bank, kind, iban (owner)
//   PUT  /api/accounts/:id/shares         { shares: { userId: "read" | "edit" } } (owner)
//   DELETE /api/accounts/:id              moves the account to trash/ (owner)
//   GET  /api/accounts/:id/backups        [{ id, at, count }] (owner);  POST …/backups/:bid/restore (owner)
//   GET  /api/changes?account=            the change log without contents (owner/edit of that account)
//
// Settings: MONEY_PORT, MONEY_DATA_DIR, MONEY_ALLOWED_ORIGINS, MONEY_AUTH (homeassistant | none),
// MONEY_HA_URL, MONEY_HA_USERS (optional: only these HA users, name or id), MONEY_UID/MONEY_GID (start as root,
// take over the data folder, drop privileges), MONEY_MAX_MB (body limit, default 32).
// There is deliberately no emergency password: without Home Assistant the data stays closed.

import http from "node:http";
import fs from "node:fs/promises";
import { mkdirSync, statSync, readdirSync, chownSync, lstatSync, accessSync, constants as fsConstants } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { roleOf, can, checkShares } from "./access.mjs";
import { checkMeta, checkData } from "./validate.mjs";

const NAME = "money-api";
const PORT = Number(process.env.MONEY_PORT || 8789);
const DATA = path.resolve(process.env.MONEY_DATA_DIR || "./money-data");
const ORIGINS = String(process.env.MONEY_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const AUTH = ["none", "homeassistant"].includes(process.env.MONEY_AUTH) ? process.env.MONEY_AUTH : "homeassistant";
const HA_URL = String(process.env.MONEY_HA_URL || "").replace(/\/+$/, "");
const HA_USERS = String(process.env.MONEY_HA_USERS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAX_BODY = Number(process.env.MONEY_MAX_MB || 32) * 1024 * 1024;
const VERSION = "1";

if (process.getuid?.() === 0 && process.env.MONEY_UID) {
  const uid = Number(process.env.MONEY_UID), gid = Number(process.env.MONEY_GID || process.env.MONEY_UID);
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const own = (p) => { const st = lstatSync(p); if (st.uid !== uid || st.gid !== gid) chownSync(p, uid, gid); if (st.isDirectory()) for (const n of readdirSync(p)) own(path.join(p, n)); };
  try { if (statSync(DATA).uid !== uid) own(DATA); } catch (err) { console.warn(`${NAME}: could not take over the data folder (${err.code}), continuing`); }
  process.setgroups?.([gid]); process.setgid(gid); process.setuid(uid);
}
if (process.getuid?.() === 0) console.warn(`${NAME}: running as root; set MONEY_UID to drop privileges`);
try { mkdirSync(DATA, { recursive: true, mode: 0o700 }); } catch { /* reported below */ }
try { accessSync(DATA, fsConstants.W_OK); } catch { console.error(`${NAME}: the data folder is not writable for uid ${process.getuid?.()}`); }

const ACCOUNTS = path.join(DATA, "accounts");
const BACKUPS = path.join(DATA, "backups");
const TRASH = path.join(DATA, "trash");
const USERS = path.join(DATA, "users.json");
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

// ── auth (Home Assistant user over WebSocket, like family-api; no emergency password) ──
const failures = new Map();
function throttle(ip) { const f = failures.get(ip); if (f && f.n >= 10 && Date.now() < f.until) throw new HttpError(429, "Too many failed sign-ins, try again in a minute"); }
function failed(ip) { const f = failures.get(ip) || { n: 0, until: 0 }; if (Date.now() > f.until) f.n = 0; f.n += 1; f.until = Date.now() + 60_000; failures.set(ip, f); }
const haCache = new Map();
const HA_TTL = 12 * 3600 * 1000;

function haUser(token) {
  return new Promise((resolve, reject) => {
    if (!HA_URL) return reject(new HttpError(500, "MONEY_HA_URL is not set"));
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

/** → { id, name }: id is the Home Assistant user id (stable), the key for ownership and shares. */
async function authenticate(req) {
  if (AUTH === "none") {
    const name = clean(req.headers["x-money-user"], 60).trim() || "dev";
    return { id: name.toLowerCase(), name };
  }
  const ip = req.socket.remoteAddress || "?";
  throttle(ip);
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  if (!m) throw new HttpError(401, "Not Signed In");
  const key = sha(m[1].trim());
  const hit = haCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.user;
  let user;
  try { user = await haUser(m[1].trim()); } catch (err) { if (err.status === 401) failed(ip); throw err; }
  if (HA_USERS.length && !HA_USERS.includes(user.name.toLowerCase()) && !HA_USERS.includes(user.id)) throw new HttpError(403, "This Home Assistant user may not use Mace Money");
  haCache.set(key, { user, exp: Date.now() + HA_TTL });
  return user;
}

/** Everyone who has signed in once (for the share dialog); names refreshed on every sign-in. */
let knownUsers = null;
async function noteUser(user) {
  knownUsers ||= await readJson(USERS, {});
  if (knownUsers[user.id]?.name === user.name) return;
  knownUsers[user.id] = { name: user.name };
  await serial(() => writeAtomic(USERS, JSON.stringify(knownUsers)));
}

// ── accounts on disk ──
const idOk = (s) => /^a_[a-f0-9]{12}$/.test(s);
const fileOf = (id) => path.join(ACCOUNTS, `${id}.json`);
const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, "-");
const fromStamp = (id) => new Date(id.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "$1T$2:$3:$4.$5Z"));

async function loadAccount(id) { return idOk(id) ? readJson(fileOf(id), null) : null; }
async function saveAccount(acc, user) {
  acc.version = (acc.version || 0) + 1; acc.savedAt = new Date().toISOString(); acc.savedBy = user.name;
  await writeAtomic(fileOf(acc.id), JSON.stringify(acc));
  await fs.mkdir(path.join(BACKUPS, acc.id), { recursive: true, mode: 0o700 });
  await writeAtomic(path.join(BACKUPS, acc.id, `${stamp()}.json`), JSON.stringify(acc));
  await prune(acc.id);
}
/** Keep everything of the last 7 days, the newest per day for 90 days, then the newest per month. */
async function prune(id) {
  const dir = path.join(BACKUPS, id);
  const names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).sort().reverse();
  const now = Date.now(), seen = new Set();
  for (const n of names) {
    const d = fromStamp(n.slice(0, -5)); if (isNaN(d)) continue;
    const age = (now - d.getTime()) / 86400000;
    if (age <= 7) continue;
    const key = age <= 90 ? `d${n.slice(0, 10)}` : `m${n.slice(0, 7)}`;
    if (seen.has(key)) await fs.rm(path.join(dir, n), { force: true }); else seen.add(key);
  }
}
async function log(user, account, summary) {
  await fs.appendFile(CHANGES, JSON.stringify({ at: new Date().toISOString(), user: user.name, account, summary: clean(summary, 120) }) + "\n", { mode: 0o600 });
}
const stats = (a) => { const t = Object.values(a.txns || {}); const d = t.map((x) => x.date).sort(); return { count: t.length, from: d[0] || null, to: d[d.length - 1] || null }; };
const summary = (a, role) => ({ id: a.id, name: a.name, bank: a.bank, kind: a.kind, currency: a.currency, iban: a.iban, owner: a.owner, ownerName: a.ownerName, role, version: String(a.version), ...stats(a), ...(role === "owner" ? { shares: a.shares } : {}) });
/** The account as a user may see it: shares only for the owner. */
const view = (a, role) => { const { shares, ...rest } = a; return { ...rest, role, ...(role === "owner" ? { shares } : {}), version: String(a.version) }; };

async function needAccount(id, user, action) {
  const acc = await loadAccount(id);
  const role = roleOf(acc, user.id);
  if (!acc || role === "none") throw new HttpError(404, "Account Not Found");
  if (!can(role, action)) throw new HttpError(403, action === "write" ? "You can only read this account" : "Only the owner can do this");
  return { acc, role };
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/api/health" && req.method === "GET") return send(res, 200, { ok: true, auth: AUTH, version: VERSION });
  if (!p.startsWith("/api/")) throw new HttpError(404, "Not found");
  const user = await authenticate(req);
  await noteUser(user);

  if (p === "/api/whoami" && req.method === "GET") return send(res, 200, { id: user.id, name: user.name });
  if (p === "/api/users" && req.method === "GET") {
    knownUsers ||= await readJson(USERS, {});
    return send(res, 200, Object.entries(knownUsers).filter(([id]) => id !== user.id).map(([id, u]) => ({ id, name: u.name })));
  }

  // Kennzahlen für die Dashboard-Karte (Homepage customapi): nur Anzahlen und das letzte Buchungsdatum
  // der Konten, die dieser Benutzer sehen darf; keine Beträge, Namen oder IBANs
  if (p === "/api/summary" && req.method === "GET") {
    let accounts = 0, transactions = 0, latest = null;
    for (const n of await fs.readdir(ACCOUNTS)) {
      if (!n.endsWith(".json")) continue;
      const a = await readJson(path.join(ACCOUNTS, n), null);
      if (!a || roleOf(a, user.id) === "none") continue;
      const st = stats(a);
      accounts += 1; transactions += st.count;
      if (st.to && (!latest || st.to > latest)) latest = st.to;
    }
    return send(res, 200, { accounts, transactions, latest });
  }

  if (p === "/api/accounts" && req.method === "GET") {
    const out = [];
    for (const n of await fs.readdir(ACCOUNTS)) {
      if (!n.endsWith(".json")) continue;
      const a = await readJson(path.join(ACCOUNTS, n), null);
      const role = roleOf(a, user.id);
      if (role !== "none") out.push(summary(a, role));
    }
    return send(res, 200, out);
  }

  if (p === "/api/accounts" && req.method === "POST") {
    const meta = checkMetaOr400(await readJsonBody(req, 64 * 1024));
    return serial(async () => {
      const acc = { schema: 1, id: `a_${crypto.randomBytes(6).toString("hex")}`, ...meta, owner: user.id, ownerName: user.name, shares: {}, txns: {}, statements: [], rules: [], categories: [], dismissed: {}, version: 0 };
      await saveAccount(acc, user);
      await log(user, acc.id, "Account created");
      send(res, 201, view(acc, "owner"));
    });
  }

  let m = /^\/api\/accounts\/(a_[a-f0-9]{12})$/.exec(p);
  if (m && req.method === "GET") {
    const { acc, role } = await needAccount(m[1], user, "view");
    return send(res, 200, view(acc, role), { ETag: `"${acc.version}"` });
  }
  if (m && req.method === "PATCH") {
    const body = await readJsonBody(req, 64 * 1024);
    return serial(async () => {
      const { acc } = await needAccount(m[1], user, "meta");
      Object.assign(acc, checkMetaOr400(body, true));
      await saveAccount(acc, user); await log(user, acc.id, "Account details changed");
      send(res, 200, view(acc, "owner"));
    });
  }
  if (m && req.method === "DELETE") {
    return serial(async () => {
      const { acc } = await needAccount(m[1], user, "delete");
      await fs.mkdir(TRASH, { recursive: true, mode: 0o700 });
      await fs.rename(fileOf(acc.id), path.join(TRASH, `${acc.id}.${stamp()}.json`));
      await log(user, acc.id, "Account moved to trash");
      send(res, 200, { ok: true });
    });
  }

  m = /^\/api\/accounts\/(a_[a-f0-9]{12})\/data$/.exec(p);
  if (m && req.method === "PUT") {
    const match = /^"?(\d+)"?$/.exec(String(req.headers["if-match"] || "").trim());
    if (!match) throw new HttpError(428, "If-Match is required");
    const body = await readJsonBody(req);
    return serial(async () => {
      const { acc, role } = await needAccount(m[1], user, "write");
      if (String(acc.version) !== match[1]) return send(res, 409, view(acc, role));
      let data;
      try { data = checkData(body, acc); } catch (err) { throw new HttpError(400, err.message); }
      Object.assign(acc, data);
      await saveAccount(acc, user);
      for (const c of (Array.isArray(body.changes) ? body.changes : []).slice(0, 20)) await log(user, acc.id, clean(c?.summary, 120));
      send(res, 200, { version: String(acc.version) }, { ETag: `"${acc.version}"` });
    });
  }

  m = /^\/api\/accounts\/(a_[a-f0-9]{12})\/shares$/.exec(p);
  if (m && req.method === "PUT") {
    const body = await readJsonBody(req, 16 * 1024);
    return serial(async () => {
      const { acc } = await needAccount(m[1], user, "share");
      knownUsers ||= await readJson(USERS, {});
      let shares;
      try { shares = checkShares(body?.shares, { owner: acc.owner, known: new Set(Object.keys(knownUsers)) }); } catch (err) { throw new HttpError(400, err.message); }
      acc.shares = shares;
      await saveAccount(acc, user); await log(user, acc.id, `Sharing changed (${Object.keys(shares).length} user(s))`);
      send(res, 200, view(acc, "owner"));
    });
  }

  m = /^\/api\/accounts\/(a_[a-f0-9]{12})\/backups$/.exec(p);
  if (m && req.method === "GET") {
    await needAccount(m[1], user, "restore");
    let names = []; try { names = (await fs.readdir(path.join(BACKUPS, m[1]))).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, 100); } catch { /* none */ }
    const out = [];
    for (const n of names) { const b = await readJson(path.join(BACKUPS, m[1], n), {}); out.push({ id: n.slice(0, -5), at: fromStamp(n.slice(0, -5)).toISOString(), count: Object.keys(b.txns || {}).length }); }
    return send(res, 200, out);
  }
  m = /^\/api\/accounts\/(a_[a-f0-9]{12})\/backups\/([\w-]{10,40})\/restore$/.exec(p);
  if (m && req.method === "POST") {
    return serial(async () => {
      const { acc } = await needAccount(m[1], user, "restore");
      const b = await readJson(path.join(BACKUPS, m[1], `${m[2]}.json`), null);
      if (!b || b.id !== acc.id) throw new HttpError(404, "Backup Not Found");
      // the backup brings back bookings, statements and rules; owner and shares stay as they are now
      const next = { ...b, owner: acc.owner, ownerName: acc.ownerName, shares: acc.shares, version: acc.version };
      await saveAccount(next, user); await log(user, acc.id, `Restored backup from ${fromStamp(m[2]).toISOString().slice(0, 16).replace("T", " ")}`);
      send(res, 200, { version: String(next.version) });
    });
  }

  if (p === "/api/changes" && req.method === "GET") {
    const id = url.searchParams.get("account") || "";
    await needAccount(id, user, "write");
    let text = ""; try { text = await fs.readFile(CHANGES, "utf8"); } catch { /* none */ }
    const lines = text.trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && x.account === id).slice(-100).reverse();
    return send(res, 200, lines);
  }
  throw new HttpError(404, "Not found");
}

function checkMetaOr400(body, partial = false) { try { return checkMeta(body, { partial }); } catch (err) { throw new HttpError(400, err.message); } }

function cors(req, res) {
  const origin = String(req.headers.origin || "").replace(/\/+$/, "");
  if (!origin) return true;
  if (!ORIGINS.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Expose-Headers", "ETag");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, X-Money-User");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  return true;
}

export async function start() {
  for (const d of [ACCOUNTS, BACKUPS, TRASH]) await fs.mkdir(d, { recursive: true, mode: 0o700 });
  if (AUTH === "none") console.warn(`${NAME}: MONEY_AUTH=none, the user comes from a header: for development only`);
  if (AUTH === "homeassistant" && !HA_URL) console.warn(`${NAME}: MONEY_HA_URL is empty, every request will fail`);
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
  console.log(`${NAME} listening on ${server.address().port}, auth=${AUTH}`);
  return server;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.mjs")) start().catch((err) => { console.error(err); process.exit(1); });

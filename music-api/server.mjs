// Mace Music file backend: writes what Mace Music edits into the MP3 files themselves (ID3 tags,
// cover pictures, synced and plain lyrics), measures BPM over the whole file and runs AI Sync
// (Whisper word timestamps aligned to the lyrics). Runs next to the music share on the NAS; Music
// Assistant then re-reads the file (the browser calls music/refresh_item after a save).
// Node 22, built-in modules only; ffmpeg and @huggingface/transformers (AI Sync, optional) come
// with the image (Dockerfile).
//
//   GET    /api/health                       no auth: { ok, auth, version, ffmpeg, whisper, roots }
//   GET    /api/file?provider=&path=         tag info of one file (+ lrc text from SYLT or a sidecar .lrc)
//   GET    /api/file/image?provider=&path=&i= picture i of the tag (the bytes)
//   PUT    /api/file?provider=&path=         { title, trackNumber, discNumber, genres, bpm, lyrics, lrc,
//                                              images:[{ keep:i } | { data:"data:image/…" } | { url }] }
//   POST   /api/bpm        { provider, path }                              → job
//   POST   /api/ai-sync    { provider, path, lines:[text], model, language } → job
//   GET    /api/jobs/:id   { id, kind, state: queued|running|done|error|cancelled, stage, pct, result, error }
//   DELETE /api/jobs/:id   cancel
//
// provider = the Music Assistant filesystem provider instance (e.g. "filesystem_local--a1b2c3"),
// path = the track's item_id there (path relative to the share). Both map to a folder of this
// container through MUSIC_ROOTS ("instance=/music,other=/music2") or MUSIC_DIR (every instance).
// Nothing outside those folders is read or written; only .mp3 files are written.
// Before the first change of a day each file is copied to MUSIC_DATA_DIR/backups/<day>/… (kept
// MUSIC_BACKUP_DAYS days); files are replaced atomically (temp file in the same folder + rename).
//
// Auth (MUSIC_AUTH): "musicassistant" (default; the Music Assistant token Mace Music already
// has, checked against MUSIC_MA_URL), "homeassistant" (HA token, like money-api) or "none" (dev).

import http from "node:http";
import fs from "node:fs/promises";
import { mkdirSync, statSync, readdirSync, chownSync, lstatSync, existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { readInfo, readImages, writeTags, PIC_OTHER } from "./id3.mjs";
import { alignLyricsToTranscript } from "./align.mjs";
import { parseLrc } from "../tools/music-player/js/model/lrc.js";

const NAME = "music-api";
const VERSION = "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MUSIC_PORT || 8790);
const DATA = path.resolve(process.env.MUSIC_DATA_DIR || path.join(here, "..", "music-data"));
const ORIGINS = String(process.env.MUSIC_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const AUTH = ["none", "homeassistant", "musicassistant"].includes(process.env.MUSIC_AUTH) ? process.env.MUSIC_AUTH : "musicassistant";
const MA_URL = String(process.env.MUSIC_MA_URL || "").replace(/\/+$/, "");
const HA_URL = String(process.env.MUSIC_HA_URL || "").replace(/\/+$/, "");
const USERS = String(process.env.MUSIC_USERS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const BACKUP_DAYS = Math.max(0, Number(process.env.MUSIC_BACKUP_DAYS ?? 30));
const MAX_BODY = Number(process.env.MUSIC_MAX_MB || 16) * 1024 * 1024;
const COVER_HOSTS = /(^|\.)mzstatic\.com$/;   // the iTunes cover search of Mace Music

/** instance → absolute folder; "*" = every instance (MUSIC_DIR). */
const ROOTS = new Map();
for (const part of String(process.env.MUSIC_ROOTS || "").split(",")) {
  const [k, v] = part.split("=").map((s) => s?.trim());
  if (k && v) ROOTS.set(k, path.resolve(v));
}
if (!ROOTS.size) ROOTS.set("*", path.resolve(process.env.MUSIC_DIR || "/music"));

if (process.getuid?.() === 0 && process.env.MUSIC_UID) {
  const uid = Number(process.env.MUSIC_UID), gid = Number(process.env.MUSIC_GID || process.env.MUSIC_UID);
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const own = (p) => { const st = lstatSync(p); if (st.uid !== uid || st.gid !== gid) chownSync(p, uid, gid); if (st.isDirectory()) for (const n of readdirSync(p)) own(path.join(p, n)); };
  try { if (statSync(DATA).uid !== uid) own(DATA); } catch (err) { console.warn(`${NAME}: could not take over the data folder (${err.code}), continuing`); }
  process.setgroups?.([gid]); process.setgid(gid); process.setuid(uid);
}
if (process.getuid?.() === 0) console.warn(`${NAME}: running as root; set MUSIC_UID to the owner of the music share`);

class HttpError extends Error { constructor(status, msg, code) { super(msg); this.status = status; this.code = code; } }
const clean = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);

function send(res, status, body, headers = {}) {
  const data = body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(data);
}
async function readJsonBody(req, limit = MAX_BODY) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, "Too large"); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new HttpError(400, "Bad JSON"); }
}
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

// ── tools available in this container ──
const FFMPEG = spawnSync(process.env.MUSIC_FFMPEG || "ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
let WHISPER = false;
try { await import("@huggingface/transformers").then(() => { WHISPER = true; }); } catch { /* optional */ }

// ── auth ──
const failures = new Map();
function throttle(ip) { const f = failures.get(ip); if (f && f.n >= 10 && Date.now() < f.until) throw new HttpError(429, "Too many failed sign-ins, try again in a minute"); }
function failed(ip) { const f = failures.get(ip) || { n: 0, until: 0 }; if (Date.now() > f.until) f.n = 0; f.n += 1; f.until = Date.now() + 60_000; failures.set(ip, f); }
const authCache = new Map();
const AUTH_TTL = 3600 * 1000;

/** One WebSocket round trip: Music Assistant (auth command) or Home Assistant (auth + current_user). */
function remoteUser(token) {
  return new Promise((resolve, reject) => {
    const base = AUTH === "musicassistant" ? MA_URL : HA_URL;
    if (!base) return reject(new HttpError(500, `MUSIC_${AUTH === "musicassistant" ? "MA" : "HA"}_URL is not set`));
    const ws = new WebSocket(`${base.replace(/^http/, "ws")}${AUTH === "musicassistant" ? "/ws" : "/api/websocket"}`);
    let done = false;
    const finish = (err, v) => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch { /* closed */ } err ? reject(err) : resolve(v); };
    const down = () => new HttpError(503, AUTH === "musicassistant" ? "Music Assistant Unreachable" : "Home Assistant Unreachable", "auth-unreachable");
    const denied = () => new HttpError(401, "The token was rejected");
    const timer = setTimeout(() => finish(down()), 8000);
    ws.onerror = () => finish(down());
    ws.onclose = () => finish(down());
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (AUTH === "musicassistant") {
        if (m.server_id && m.message_id == null) ws.send(JSON.stringify({ message_id: "1", command: "auth", args: { token } }));
        else if (String(m.message_id) === "1") {
          if (m.error_code != null || m.error) return finish(denied());
          const u = m.result?.user || {};
          finish(null, { id: String(u.user_id || u.username || "ma").toLowerCase(), name: clean(u.display_name || u.username || "Music Assistant", 60), role: u.role });
        }
      } else if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: token }));
      else if (m.type === "auth_invalid") finish(denied());
      else if (m.type === "auth_ok") ws.send(JSON.stringify({ id: 1, type: "auth/current_user" }));
      else if (m.type === "result" && m.id === 1) m.success ? finish(null, { id: String(m.result.id).toLowerCase(), name: clean(m.result.name, 60) }) : finish(denied());
    };
  });
}

async function authenticate(req) {
  if (AUTH === "none") return { id: "dev", name: "dev" };
  const ip = req.socket.remoteAddress || "?";
  throttle(ip);
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  if (!m) throw new HttpError(401, "Not Signed In");
  const key = crypto.createHash("sha256").update(m[1].trim()).digest("hex");
  const hit = authCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.user;
  let user;
  try { user = await remoteUser(m[1].trim()); } catch (err) { if (err.status === 401) failed(ip); throw err; }
  if (USERS.length && !USERS.includes(user.name.toLowerCase()) && !USERS.includes(user.id)) throw new HttpError(403, "This user may not change music files");
  authCache.set(key, { user, exp: Date.now() + AUTH_TTL });
  return user;
}

// ── files ──
/** provider + relative path → { abs, root, rel, instance }; 404 for anything outside the roots. */
async function locate(provider, rel) {
  const instance = clean(provider, 120);
  const root = ROOTS.get(instance) || ROOTS.get("*");
  if (!root) throw new HttpError(404, "Unknown music folder", "no-root");
  const r = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!r || r.includes("\0")) throw new HttpError(400, "Path missing");
  const abs = path.resolve(root, r);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new HttpError(404, "File Not Found", "no-file");
  let real;
  try { real = await fs.realpath(abs); } catch { throw new HttpError(404, "File Not Found", "no-file"); }
  const realRoot = await fs.realpath(root).catch(() => root);
  if (!real.startsWith(realRoot + path.sep)) throw new HttpError(404, "File Not Found", "no-file");
  if (!(await fs.stat(real)).isFile()) throw new HttpError(404, "File Not Found", "no-file");
  return { abs: real, root: realRoot, rel: path.relative(realRoot, real), instance: instance || "default" };
}
const sidecarOf = (abs) => abs.replace(/\.[^./]+$/, "") + ".lrc";
const isMp3 = (abs) => /\.mp3$/i.test(abs);
const fmt = (ms) => { const s = ms / 1000; return `[${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}]`; };
const syncedToLrc = (synced) => synced.map((e) => `${fmt(e.ms)}${e.text}`).join("\n");

async function fileInfo(loc) {
  const buf = await fs.readFile(loc.abs);
  const info = isMp3(loc.abs) ? readInfo(buf) : { images: [], synced: null };
  let lrc = "", lrcSource = "";
  try { lrc = (await fs.readFile(sidecarOf(loc.abs), "utf8")).trim(); lrcSource = lrc ? "sidecar" : ""; } catch { /* none */ }
  if (!lrc && info.synced?.length) { lrc = syncedToLrc(info.synced); lrcSource = "tag"; }
  const { synced, ...rest } = info;
  return { ...rest, lrc, lrcSource, writable: isMp3(loc.abs), size: buf.length, name: path.basename(loc.abs) };
}

const day = (d = new Date()) => d.toISOString().slice(0, 10);
/** Copy the file to backups/<day>/<instance>/<rel> once a day (the state before that day's first change). */
async function backup(loc, abs = loc.abs) {
  if (!BACKUP_DAYS) return;
  const dest = path.join(DATA, "backups", day(), loc.instance.replace(/[^\w.-]/g, "_"), path.relative(loc.root, abs));
  if (existsSync(dest)) return;
  await fs.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
  await fs.copyFile(abs, dest);
}
async function pruneBackups() {
  const dir = path.join(DATA, "backups");
  let names = []; try { names = await fs.readdir(dir); } catch { return; }
  const cut = day(new Date(Date.now() - BACKUP_DAYS * 86400000));
  for (const n of names) if (/^\d{4}-\d\d-\d\d$/.test(n) && n < cut) await fs.rm(path.join(dir, n), { recursive: true, force: true });
}
/** Replace a file atomically, keeping mode and (when allowed) owner. */
async function replaceFile(abs, data) {
  const st = await fs.stat(abs);
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.mace-tmp`);
  const fh = await fs.open(tmp, "w", st.mode & 0o777);
  try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close(); }
  try { await fs.chown(tmp, st.uid, st.gid); } catch { /* not root: the file belongs to us anyway */ }
  try { await fs.rename(tmp, abs); } catch (err) { await fs.rm(tmp, { force: true }); throw err; }
}

const imageMime = (b) => b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b.toString("latin1", 1, 4) === "PNG" ? "image/png" : b.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : "";
async function fetchCover(url) {
  let u; try { u = new URL(url); } catch { throw new HttpError(400, "Bad cover address"); }
  if (u.protocol !== "https:" || !COVER_HOSTS.test(u.hostname)) throw new HttpError(400, "Covers can only be taken from the cover search");
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new HttpError(502, "The cover could not be downloaded");
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > 10 * 1024 * 1024) throw new HttpError(413, "Cover too large");
  return data;
}
/** Covers of the edit → [{ mime, type, desc, data }] (keep = picture i of the current tag). */
async function resolveImages(list, current) {
  if (!Array.isArray(list)) throw new HttpError(400, "images must be a list");
  const out = [];
  for (const im of list.slice(0, 12)) {
    if (Number.isInteger(im?.keep)) { const c = current[im.keep]; if (c) out.push(c); continue; }
    let data;
    if (typeof im?.data === "string") {
      const m = /^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(im.data);
      if (!m) throw new HttpError(400, "Bad picture data");
      data = Buffer.from(m[1], "base64");
    } else if (typeof im?.url === "string") data = await fetchCover(im.url);
    else throw new HttpError(400, "Bad picture entry");
    const mime = imageMime(data);
    if (!mime) throw new HttpError(400, "Pictures must be JPEG, PNG or WebP");
    out.push({ mime, type: PIC_OTHER, desc: "", data });
  }
  return out;
}

/** Validate the edit body → the edit for writeTags (+ lrc handling). */
function checkEdit(b) {
  if (!b || typeof b !== "object") throw new HttpError(400, "Bad edit");
  const e = {};
  const int = (v, max) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > max) throw new HttpError(400, "Bad number"); return n; };
  if ("title" in b) e.title = clean(b.title, 300).trim();
  if ("trackNumber" in b) e.trackNumber = int(b.trackNumber ?? 0, 999);
  if ("discNumber" in b) e.discNumber = int(b.discNumber ?? 0, 99);
  if ("genres" in b) e.genres = (Array.isArray(b.genres) ? b.genres : []).map((g) => clean(g, 60).trim()).filter(Boolean).slice(0, 20);
  if ("bpm" in b) { const n = Math.round(Number(b.bpm) || 0); if (n && (n < 20 || n > 300)) throw new HttpError(400, "BPM must be 20–300"); e.bpm = n; }
  if ("lyrics" in b) e.lyrics = String(b.lyrics ?? "").replace(/\r\n?/g, "\n").slice(0, 100_000);
  if ("lrc" in b) {
    const text = String(b.lrc ?? "").slice(0, 200_000);
    e.synced = parseLrc(text).filter((l) => l.text || l.time > 0).map((l) => ({ text: l.text, ms: Math.max(0, Math.round(l.time * 1000)) }));
    e.lrcText = e.synced.length ? text.replace(/\r\n?/g, "\n").trim() + "\n" : "";
  }
  return e;
}

async function saveFile(loc, body) {
  if (!isMp3(loc.abs)) throw new HttpError(415, "Only MP3 files can be changed", "not-mp3");
  const edit = checkEdit(body);
  const buf = await fs.readFile(loc.abs);
  if ("images" in body) edit.images = await resolveImages(body.images, readImages(buf));
  const { lrcText, ...tags } = edit;
  let next;
  try { next = writeTags(buf, tags); } catch (err) { throw new HttpError(422, err.code === "id3-version" ? "This file has an old ID3v2.2 tag that cannot be changed here" : "The tag could not be written", err.code); }
  await backup(loc);
  await replaceFile(loc.abs, next);
  // A sidecar .lrc wins over the tag in Music Assistant: keep it in step (or put it away when cleared).
  if (lrcText !== undefined) {
    const side = sidecarOf(loc.abs);
    if (existsSync(side)) {
      await backup(loc, side);
      if (lrcText) await replaceFile(side, lrcText); else await fs.rm(side);
    }
  }
  await pruneBackups();
  return fileInfo(loc);
}

// ── jobs (worker thread; one at a time per kind, the rest queued) ──
const jobs = new Map();
let worker = null, seq = 0;
const waiting = new Map();   // message id → job
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.mjs", import.meta.url));
  worker.on("message", (m) => {
    const job = waiting.get(m.id); if (!job) return;
    if (m.progress) { Object.assign(job, m.progress); if (m.progress.stage) job.stage = m.progress.stage; return; }
    waiting.delete(m.id);
    job.finish(m);
  });
  worker.on("error", (err) => { console.error(`${NAME}: worker ${err?.name || "error"}`); });
  worker.on("exit", () => { worker = null; for (const [id, job] of waiting) { waiting.delete(id); job.finish({ error: "The analysis stopped unexpectedly" }); } });
  return worker;
}
const lanes = new Map();   // kind → promise chain
function startJob(kind, args, after, user) {
  const id = crypto.randomBytes(8).toString("hex");
  const job = { id, kind, state: "queued", stage: "queued", pct: null, created: Date.now(), user: user.id };
  jobs.set(id, job);
  const run = () => new Promise((resolve) => {
    if (job.state === "cancelled") return resolve();
    job.state = "running"; job.started = Date.now();
    job.msg = ++seq;
    job.finish = async (m) => {
      try {
        if (job.state === "cancelled") return;
        if (m.error) { job.state = m.error === "cancelled" ? "cancelled" : "error"; job.error = m.error; job.code = m.code; return; }
        job.result = await after(m.result); job.state = "done";
      } catch (err) { job.state = "error"; job.error = err.message; }
      finally { job.ended = Date.now(); resolve(); }
    };
    waiting.set(job.msg, job);
    getWorker().postMessage({ id: job.msg, type: kind, args });
  });
  const p = (lanes.get(kind) || Promise.resolve()).then(run);
  lanes.set(kind, p);
  return job;
}
const jobView = ({ finish, msg, user, ...j }) => ({ ...j, elapsed: j.started ? ((j.ended || Date.now()) - j.started) / 1000 : 0 });
setInterval(() => { const cut = Date.now() - 3600_000; for (const [id, j] of jobs) if (j.ended && j.ended < cut) jobs.delete(id); }, 600_000).unref();

/** Transcript words + lyric lines → [{ text, time, status }] (MMM align, unmatched lines interpolated there). */
function aiSyncResult(lines) {
  return (words) => {
    if (!words.length) throw new Error("No singing was recognised");
    return { words: words.length, lines: alignLyricsToTranscript(lines.map((text) => ({ text })), words) };
  };
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/^\/music-api(?=\/)/, "");
  if (p === "/api/health" && req.method === "GET") return send(res, 200, { ok: true, auth: AUTH, version: VERSION, ffmpeg: FFMPEG, whisper: WHISPER && FFMPEG, roots: [...ROOTS.keys()] });
  if (!p.startsWith("/api/")) throw new HttpError(404, "Not found");
  const user = await authenticate(req);
  const q = (k) => url.searchParams.get(k) || "";

  if (p === "/api/file" && req.method === "GET") return send(res, 200, await fileInfo(await locate(q("provider"), q("path"))));
  if (p === "/api/file/image" && req.method === "GET") {
    const loc = await locate(q("provider"), q("path"));
    const img = readImages(await fs.readFile(loc.abs))[Number(q("i")) || 0];
    if (!img) throw new HttpError(404, "No picture");
    return send(res, 200, img.data, { "Content-Type": imageMime(img.data) || "application/octet-stream", "Cache-Control": "private, max-age=60" });
  }
  if (p === "/api/file" && req.method === "PUT") {
    const body = await readJsonBody(req);
    const loc = await locate(q("provider"), q("path"));
    return serial(async () => send(res, 200, await saveFile(loc, body)));
  }
  if (p === "/api/bpm" && req.method === "POST") {
    const b = await readJsonBody(req, 64 * 1024);
    if (!FFMPEG) throw new HttpError(501, "ffmpeg is not installed", "no-ffmpeg");
    const loc = await locate(b.provider, b.path);
    return send(res, 202, jobView(startJob("bpm", { file: loc.abs }, (r) => r, user)));
  }
  if (p === "/api/ai-sync" && req.method === "POST") {
    const b = await readJsonBody(req, 512 * 1024);
    if (!FFMPEG || !WHISPER) throw new HttpError(501, "AI Sync is not installed on the server", "no-whisper");
    const lines = (Array.isArray(b.lines) ? b.lines : []).map((l) => clean(l, 500));
    if (!lines.some((l) => l.trim())) throw new HttpError(400, "No lyrics to sync");
    const model = ["tiny", "base", "small"].includes(b.model) ? b.model : "base";
    const language = /^[a-z]{2}$/.test(b.language || "") ? b.language : "";
    const loc = await locate(b.provider, b.path);
    return send(res, 202, jobView(startJob("transcribe", { file: loc.abs, model, language }, aiSyncResult(lines), user)));
  }
  const m = /^\/api\/jobs\/([a-f0-9]{16})$/.exec(p);
  if (m) {
    const job = jobs.get(m[1]);
    if (!job || job.user !== user.id) throw new HttpError(404, "Job Not Found");
    if (req.method === "GET") return send(res, 200, jobView(job));
    if (req.method === "DELETE") {
      if (job.state === "queued" || job.state === "running") {
        if (job.state === "running") worker?.postMessage({ cancel: job.msg });
        job.state = "cancelled"; job.ended = Date.now();
      }
      return send(res, 200, jobView(job));
    }
  }
  throw new HttpError(404, "Not found");
}

function cors(req, res) {
  const origin = String(req.headers.origin || "").replace(/\/+$/, "");
  if (!origin) return true;
  if (!ORIGINS.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  return true;
}

export async function start() {
  await fs.mkdir(path.join(DATA, "backups"), { recursive: true, mode: 0o700 }).catch(() => {});
  await pruneBackups();
  if (AUTH === "none") console.warn(`${NAME}: MUSIC_AUTH=none, anyone on the network can change the music files: for development only`);
  for (const [k, v] of ROOTS) if (!existsSync(v)) console.warn(`${NAME}: music folder ${k === "*" ? "" : `${k} `}${v} does not exist`);
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    // A same-origin request through the gateway still carries Origin on POST/PUT: allow it.
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const sameOrigin = host && String(req.headers.origin || "").replace(/^https?:\/\//, "") === host;
    if (!sameOrigin && !cors(req, res)) return send(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") return send(res, 204);
    try { await handle(req, res); } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(`${NAME}: ${err?.name || "Error"} ${err?.code || ""} ${err?.message || ""}`);
      if (!res.headersSent) send(res, status, { error: err instanceof HttpError ? err.message : "Server error", ...(err?.code ? { code: err.code } : {}) });
      else res.destroy();
    }
  });
  server.requestTimeout = 120_000;
  await new Promise((r) => server.listen(PORT, r));
  console.log(`${NAME} listening on ${server.address().port}, auth=${AUTH}, ffmpeg=${FFMPEG}, whisper=${WHISPER}`);
  return server;
}

if (process.argv[1]?.endsWith("server.mjs")) start().catch((err) => { console.error(err); process.exit(1); });

// The file backend (music-api, next to the music share on the NAS): writes edits into the MP3
// files themselves, BPM analysis over the whole file and AI Sync (Whisper). Optional: without it
// (no gateway route, container not running) Mace Music saves to the Music Assistant library
// only, as before. Address: config.json "musicApiUrl" or localStorage "mp-files-url", default
// "/music-api" on this origin (the gateway route). Token: the Music Assistant token (or the
// Home Assistant one when the server says auth = homeassistant).
//
// FileRef = { provider, path }   provider instance + path relative to the share (client.editInfo)

import { serviceBase } from "./net.js";

const POLL_MS = 1000;

export class FilesApi {
  constructor({ url, tokens }) {
    this.base = serviceBase(url || "/music-api");
    this.tokens = tokens;           // () => ({ ma, ha })
    this.health = null;
  }

  /** → health info, or null when there is no backend at that address. */
  async probe() {
    if (!this.base || this.base.blocked) return null;
    try {
      const r = await fetch(`${this.base.http}/api/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
      const j = r.ok ? await r.json() : null;
      this.health = j?.ok ? j : null;
    } catch { this.health = null; }
    return this.health;
  }
  get whisper() { return !!this.health?.whisper; }

  _headers(json) {
    const tk = this.tokens();
    const token = this.health?.auth === "homeassistant" ? tk.ha : tk.ma;
    return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { "Content-Type": "application/json" } : {}) };
  }
  async _req(method, path, body, { signal } = {}) {
    const r = await fetch(`${this.base.http}/api${path}`, { method, headers: this._headers(body !== undefined), body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal });
    if (!r.ok) {
      const j = await r.json().catch(() => null);
      throw Object.assign(new Error(j?.error || `HTTP ${r.status}`), { status: r.status, code: j?.code });
    }
    return r.headers.get("content-type")?.startsWith("application/json") ? r.json() : r.blob();
  }
  _q(f) { return `provider=${encodeURIComponent(f.provider)}&path=${encodeURIComponent(f.path)}`; }

  /** Tag info: { title, trackNumber, discNumber, genres, bpm, lyrics, lrc, images:[{ mime, type, size }], writable } */
  info(file) { return this._req("GET", `/file?${this._q(file)}`); }
  /** Picture i of the file as an object URL (revoke it when done). */
  async image(file, i) { return URL.createObjectURL(await this._req("GET", `/file/image?${this._q(file)}&i=${i}`)); }
  /** Write into the file. edit: { title, trackNumber, discNumber, genres, bpm, lyrics, lrc, images:[{keep}|{data}|{url}] } */
  save(file, edit) { return this._req("PUT", `/file?${this._q(file)}`, edit); }

  /** BPM over the whole file → { bpm, confidence }. */
  bpm(file, opts) { return this._job("/bpm", { ...file }, opts); }
  /**
   * AI Sync: Whisper hears the file, the lyric lines are aligned to the words.
   * → { words, lines:[{ ms|null, status: matched|interpolated|unmatched }] }
   */
  aiSync(file, lines, { model = "base", language = "", ...opts } = {}) { return this._job("/ai-sync", { ...file, lines, model, language }, opts); }

  async _job(path, body, { onProgress, signal } = {}) {
    let job = await this._req("POST", path, body, { signal });
    const cancel = () => { this._req("DELETE", `/jobs/${job.id}`).catch(() => {}); };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      while (job.state === "queued" || job.state === "running") {
        onProgress?.(job);
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
        job = await this._req("GET", `/jobs/${job.id}`);
      }
    } finally { signal?.removeEventListener("abort", cancel); }
    if (job.state === "done") return job.result;
    if (job.state === "cancelled") throw new DOMException("cancelled", "AbortError");
    throw Object.assign(new Error(job.error || "failed"), { code: job.code });
  }
}

/** ?mock=1: the same API on sample data (keeps tags in memory, fakes progress). */
export class MockFiles {
  constructor() { this.health = { ok: true, auth: "none", whisper: true, ffmpeg: true }; this.files = new Map(); }
  async probe() { return this.health; }
  get whisper() { return true; }
  _f(file) {
    if (!this.files.has(file.path)) this.files.set(file.path, { bpm: 0, images: [], lyrics: "", lrc: "" });
    return this.files.get(file.path);
  }
  async info(file) { await wait(150); const f = this._f(file); return { ...f, images: f.images.map((i) => ({ mime: "image/jpeg", type: 3, size: 1 })), writable: true }; }
  async image(file, i) { return this._f(file).images[i]?.url || ""; }
  async save(file, edit) {
    await wait(300);
    const f = this._f(file);
    for (const k of ["title", "trackNumber", "discNumber", "genres", "bpm", "lyrics", "lrc"]) if (k in edit) f[k] = edit[k];
    if (edit.images) f.images = edit.images.map((im) => ("keep" in im ? f.images[im.keep] : { url: im.data || im.url })).filter(Boolean);
    return this.info(file);
  }
  async bpm(file, { onProgress, signal } = {}) {
    await fakeRun(["running"], 4, onProgress, signal);
    let n = 0; for (const c of file.path) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    return { bpm: 80 + (n % 90), confidence: 0.93 };
  }
  async aiSync(file, lines, { onProgress, signal } = {}) {
    await fakeRun(["decode", "model", "transcribe"], 10, onProgress, signal);
    let at = 8000;
    return { words: lines.join(" ").split(/\s+/).length, lines: lines.map((text, i) => {
      if (!text.trim()) return { ms: null, status: "unmatched" };
      at += 2500 + (i % 3) * 700;
      return { ms: at, status: i % 7 === 5 ? "interpolated" : "matched" };
    }) };
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function fakeRun(stages, steps, onProgress, signal) {
  const t0 = Date.now();
  for (let i = 0; i < steps; i++) {
    if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
    const stage = stages[Math.min(stages.length - 1, Math.floor((i / steps) * stages.length))];
    onProgress?.({ state: "running", stage, pct: stage === "model" ? Math.round((i / steps) * 100) : null, duration: 214, elapsed: (Date.now() - t0) / 1000 });
    await wait(250);
  }
}

/**
 * Covers of the file for the edit form: [{ id, url, keep }] (object URLs from the backend).
 * Cover list of the form → images of the file edit.
 */
export async function fileCovers(files, file, info) {
  const out = [];
  for (let i = 0; i < (info.images || []).length; i++) {
    try { out.push({ id: `file:${i}`, url: await files.image(file, i), keep: i }); } catch { /* skip unreadable */ }
  }
  return out;
}
export const toFileImages = (list) => list.map((c) => (c.keep != null ? { keep: c.keep } : String(c.add).startsWith("data:") ? { data: c.add } : { url: c.add }));

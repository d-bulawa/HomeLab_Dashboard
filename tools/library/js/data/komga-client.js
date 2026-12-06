// Komga REST client (checked against Komga 1.30.2, see tools/library/CLAUDE.md).
//
// Auth: API key (X-API-Key, no session) or user/password (Basic once, then the session id in
// X-Auth-Token; Komga exposes that header to CORS). Every request sends X-Requested-With so a 401
// carries no WWW-Authenticate header and the browser shows no login dialog. Cookies are never
// used (credentials: "omit"): cross-origin cookies do not work over plain http in the LAN.
//
// Images cannot carry an auth header in <img src>, so pages and covers are fetched with the
// header and handed out as blob: URLs from two LRU caches (pages small, covers larger); evicted
// URLs are revoked. The transport is injectable: the mock passes a fake Komga (mock-server.js).

import { normSeries, normBook, normPages, normManifest } from "./normalize.js";
import { LruCache } from "../logic/lru.js";

export class KomgaError extends Error {
  /** kind: unconfigured | insecure | offline | auth | forbidden | notfound | server */
  constructor(kind, message, status = 0) { super(message || kind); this.kind = kind; this.status = status; }
}

// Pages: everything an <img> can show, but not application/pdf, so Komga renders PDF pages to
// images. Originals in these formats are passed through without converting (spares the NAS CPU).
const IMAGE_ACCEPT = "image/webp,image/avif,image/jpeg,image/png,image/gif,image/*;q=0.8";
const PAGE_SIZE = 500;

export class KomgaClient {
  /**
   * base: "http://nas:25600" (no trailing slash); auth: { type: "key", key } | { type: "password", user, pass }
   * transport: fetch-compatible function (default window.fetch); device: { id, name } for progression.
   */
  constructor({ base, auth, transport, device, pageCache = 14, coverCache = 400 }) {
    this.base = String(base || "").replace(/\/+$/, "");
    this.auth = auth || {};
    this.fetch = transport || ((u, o) => fetch(u, o));
    this.device = device || { id: "mace-library", name: "Mace Library" };
    this.session = null;
    this.inflight = new Map();
    const revoke = (p) => Promise.resolve(p).then((u) => u && URL.revokeObjectURL(u)).catch(() => {});
    this.pages = new LruCache(pageCache, revoke);
    this.covers = new LruCache(coverCache, revoke);
    this.res = new LruCache(80, revoke);
  }

  get opdsBase() { return this.base; }

  headers(extra = {}) {
    const h = { "X-Requested-With": "XMLHttpRequest", ...extra };
    if (this.auth.type === "key") h["X-API-Key"] = this.auth.key || "";
    else if (this.session) h["X-Auth-Token"] = this.session;
    else if (this.auth.type === "password") {
      h.Authorization = "Basic " + btoa(unescape(encodeURIComponent(`${this.auth.user || ""}:${this.auth.pass || ""}`)));
      h["X-Auth-Token"] = "login";   // ask Komga to return the new session id in X-Auth-Token
    }
    return h;
  }

  async raw(path, { method = "GET", body, accept = "application/json", retry = true } = {}) {
    const url = path.startsWith("http") ? path : this.base + path;
    const headers = this.headers({ Accept: accept });
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await this.fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", cache: "no-store" });
    } catch (err) {
      throw new KomgaError("offline", err?.message || "Network error");
    }
    const token = res.headers?.get?.("X-Auth-Token");
    if (token && this.auth.type === "password") this.session = token;
    if (res.status === 401 && this.session && retry) { this.session = null; return this.raw(path, { method, body, accept, retry: false }); }
    if (res.status === 401) throw new KomgaError("auth", "Unauthorized", 401);
    if (res.status === 403) throw new KomgaError("forbidden", "Forbidden", 403);
    if (res.status === 404) throw new KomgaError("notfound", "Not found", 404);
    if (!res.ok) throw new KomgaError("server", `HTTP ${res.status}`, res.status);
    return res;
  }

  async json(path, opts) {
    const res = await this.raw(path, opts);
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  // ── session ──
  async connect() {
    if (!this.base) throw new KomgaError("unconfigured");
    let u;
    try { u = new URL(this.base); } catch { throw new KomgaError("unconfigured", "Invalid URL"); }
    if (typeof location !== "undefined" && location.protocol === "https:" && u.protocol === "http:") throw new KomgaError("insecure");
    if (this.auth.type === "key" ? !this.auth.key : !(this.auth.user && this.auth.pass)) throw new KomgaError("unconfigured");
    const me = await this.json("/api/v2/users/me");
    return { name: me.email || "", roles: me.roles || [], canStream: (me.roles || []).includes("PAGE_STREAMING") };
  }

  // ── catalog ──
  async libraries() {
    return ((await this.json("/api/v1/libraries")) || []).filter((l) => !l.unavailable).map((l) => ({ id: l.id, name: l.name }));
  }

  /** All series in pages of 500 (one bulk load is cheaper for the NAS than a query per filter change). */
  async allSeries(onProgress) {
    const out = [];
    for (let page = 0; ; page++) {
      const d = await this.json(`/api/v1/series/list?page=${page}&size=${PAGE_SIZE}&sort=metadata.titleSort,asc`, {
        method: "POST", body: { condition: { deleted: { operator: "isFalse" } } } });
      out.push(...(d.content || []).map(normSeries));
      onProgress?.(out.length, d.totalElements || out.length);
      if (d.last || !d.content?.length) break;
    }
    return out;
  }

  /** Series ids with EPUB or PDF books in the given libraries (the automatic Comics/Ebooks split). */
  async ebookSeriesIds(libraryIds) {
    const ids = new Set();
    if (!libraryIds?.length) return ids;
    const condition = { allOf: [
      { anyOf: [{ mediaProfile: { operator: "is", value: "EPUB" } }, { mediaProfile: { operator: "is", value: "PDF" } }] },
      { anyOf: libraryIds.map((id) => ({ libraryId: { operator: "is", value: id } })) },
      { deleted: { operator: "isFalse" } },
    ] };
    for (let page = 0; page < 40; page++) {
      const d = await this.json(`/api/v1/books/list?page=${page}&size=1000`, { method: "POST", body: { condition } });
      for (const b of d.content || []) ids.add(b.seriesId);
      if (d.last || !d.content?.length) break;
    }
    return ids;
  }

  /** seriesId → ISO date of the most recently read book (for "Last Read" sorting). */
  async lastReadBySeries(maxBooks = 2000) {
    const map = new Map();
    const condition = { anyOf: [{ readStatus: { operator: "is", value: "IN_PROGRESS" } }, { readStatus: { operator: "is", value: "READ" } }] };
    for (let page = 0; page * PAGE_SIZE < maxBooks; page++) {
      const d = await this.json(`/api/v1/books/list?page=${page}&size=${PAGE_SIZE}&sort=readProgress.readDate,desc`, { method: "POST", body: { condition } });
      for (const b of d.content || []) if (!map.has(b.seriesId) && b.readProgress?.readDate) map.set(b.seriesId, b.readProgress.readDate);
      if (d.last || !d.content?.length) break;
    }
    return map;
  }

  /** Continue reading: books in progress (latest first), then Komga's "on deck" (next unread book). */
  async continueReading() {
    const [prog, deck] = await Promise.all([
      this.json("/api/v1/books/list?page=0&size=30&sort=readProgress.readDate,desc", { method: "POST",
        body: { condition: { allOf: [{ readStatus: { operator: "is", value: "IN_PROGRESS" } }, { deleted: { operator: "isFalse" } }] } } }),
      this.json("/api/v1/books/ondeck?page=0&size=20").catch(() => ({ content: [] })),
    ]);
    const seen = new Set();
    return [...(prog?.content || []), ...(deck?.content || [])].map(normBook).filter((b) => !seen.has(b.id) && seen.add(b.id));
  }

  async series(id) { return normSeries(await this.json(`/api/v1/series/${id}`)); }
  async book(id) { return normBook(await this.json(`/api/v1/books/${id}`)); }
  async seriesBooks(id) {
    const d = await this.json(`/api/v1/series/${id}/books?unpaged=true&sort=metadata.numberSort,asc`);
    return (d?.content || []).map(normBook);
  }
  async nextBook(id) {
    try { return normBook(await this.json(`/api/v1/books/${id}/next`)); }
    catch (e) { if (e.kind === "notfound") return null; throw e; }
  }
  async pageList(id) { return normPages(await this.json(`/api/v1/books/${id}/pages`)); }

  // ── images (blob URLs) ──
  blob(cache, key, path, accept) {
    const hit = cache.get(key);
    if (hit) return Promise.resolve(hit);
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = this.raw(path, { accept }).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
    this.inflight.set(key, p);
    p.then((u) => { cache.set(key, u); }, () => {}).finally(() => this.inflight.delete(key));
    return p;
  }
  pageUrl(bookId, n) { return this.blob(this.pages, `p:${bookId}:${n}`, `/api/v1/books/${bookId}/pages/${n}`, IMAGE_ACCEPT); }
  /** Start loading pages without waiting (next 2–3 pages after the current spread). */
  preload(bookId, numbers) { for (const n of numbers) this.pageUrl(bookId, n).catch(() => {}); }
  seriesCover(id) { return this.blob(this.covers, `s:${id}`, `/api/v1/series/${id}/thumbnail`, "image/*"); }
  bookCover(id) { return this.blob(this.covers, `b:${id}`, `/api/v1/books/${id}/thumbnail`, "image/*"); }

  // ── progress ──
  setPage(bookId, page, completed) { return this.json(`/api/v1/books/${bookId}/read-progress`, { method: "PATCH", body: { page, completed } }); }
  markBook(bookId, read) {
    return read ? this.json(`/api/v1/books/${bookId}/read-progress`, { method: "PATCH", body: { completed: true } })
      : this.json(`/api/v1/books/${bookId}/read-progress`, { method: "DELETE" });
  }
  markSeries(seriesId, read) { return this.json(`/api/v1/series/${seriesId}/read-progress`, { method: read ? "POST" : "DELETE" }); }

  // ── EPUB (text reader) ──
  // Komga answers these two with 406 to a plain "Accept: application/json" (1.30.2): ask for their own types.
  async manifest(bookId) { return normManifest(await this.json(`/api/v1/books/${bookId}/manifest/epub`, { accept: "application/webpub+json, application/json" }), this.base); }
  async resourceText(url) { return (await this.raw(url, { accept: "application/xhtml+xml,text/html,*/*" })).text(); }
  resourceUrl(url) { return this.blob(this.res, `r:${url}`, url, "*/*"); }
  async getProgression(bookId) { return this.json(`/api/v1/books/${bookId}/progression`, { accept: "application/vnd.readium.progression+json, application/json" }); }
  async positions(bookId) { return (await this.json(`/api/v1/books/${bookId}/positions`, { accept: "application/vnd.readium.position-list+json, application/json" }))?.positions || []; }
  putProgression(bookId, body) { return this.json(`/api/v1/books/${bookId}/progression`, { method: "PUT", body }); }

  dispose() { this.pages.clear(); this.covers.clear(); this.res.clear(); }
}

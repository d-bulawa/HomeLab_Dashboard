// HTTP backend: guns-api (guns-api/server.mjs). The user's own Home Assistant token is the login (the server
// checks it against Home Assistant and its fixed user list); it is kept in this browser only. Saves send
// If-Match with the version they started from: 409 returns the server's book for a retry.

import { serviceBase } from "../../../shared/net.js";
import { ConflictError, AuthError, NetworkError, ServerError } from "./errors.js";

export class HttpBackend {
  constructor({ url, token = "", devUser = "" }) {
    this.kind = "http";
    this.base = serviceBase(url);
    this.token = token;
    this.devUser = devUser;      // only for GUNS_AUTH=none (development)
    this.urls = new Map();       // photo hash → object URL (photos need the token, so no plain <img src>)
  }
  get configured() { return !!this.base; }

  headers(extra = {}) {
    const hd = { ...extra };
    if (this.token) hd.Authorization = `Bearer ${this.token}`;
    if (this.devUser) hd["X-Guns-User"] = this.devUser;
    return hd;
  }

  async req(path, { method = "GET", body, headers = {}, raw = false, timeout = 30000, binary } = {}) {
    if (!this.base) throw new NetworkError("No server address");
    if (this.base.blocked) throw new NetworkError("HTTPS page cannot use an http server address");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const hd = this.headers(headers);
    if (binary) { hd["Content-Type"] = binary.type || "application/octet-stream"; body = binary; }
    else if (body !== undefined) { hd["Content-Type"] = "application/json"; body = JSON.stringify(body); }
    let res;
    try { res = await fetch(`${this.base.http}${path}`, { method, headers: hd, body, signal: ctrl.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }); }
    catch (err) { throw new NetworkError(err?.name === "AbortError" ? "The server did not answer" : "Server Unreachable"); }
    finally { clearTimeout(timer); }
    if (res.status === 409) throw new ConflictError(await safeJson(res));
    if (res.status === 401) { const j = await safeJson(res); throw new AuthError(j?.error || "Not Signed In", j?.code || ""); }
    if (res.status === 403) { const j = await safeJson(res); if (j?.code === "not-listed") throw new AuthError(j.error, j.code); throw new ServerError(j?.error || "Not allowed", 403, j?.code || ""); }
    if (!res.ok) { const j = await safeJson(res); throw new ServerError(j?.error || `Server error ${res.status}`, res.status, j?.code || ""); }
    return raw ? res : res.status === 204 ? null : res.json();
  }

  health() { return this.req("/api/health", { timeout: 6000 }); }
  whoami() { return this.req("/api/whoami"); }
  loadBook() { return this.req("/api/book"); }
  saveBook(version, book, changes = []) { return this.req("/api/book", { method: "PUT", body: { book, changes }, headers: { "If-Match": `"${version || "0"}"` } }); }
  /** blob: a JPEG the browser made (EXIF already gone); the server cleans it again and answers its hash. */
  async uploadPhoto(blob) { return (await this.req("/api/files", { method: "POST", binary: blob, timeout: 60000 })).id; }
  async photoUrl(id) {
    if (this.urls.has(id)) return this.urls.get(id);
    const res = await this.req(`/api/files/${id}`, { raw: true });
    const url = URL.createObjectURL(await res.blob());
    this.urls.set(id, url);
    return url;
  }
  listBackups() { return this.req("/api/backups"); }
  restoreBackup(id) { return this.req(`/api/backups/${encodeURIComponent(id)}/restore`, { method: "POST" }); }
}

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

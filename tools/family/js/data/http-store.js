// HttpStore: the family-api backend (family-api/server.mjs). REST with a version check:
// every save sends If-Match with the version it started from; 409 means someone else
// saved in between and returns the server's tree for the merge.

import { serviceBase } from "./net.js";
import { ConflictError, AuthError, NetworkError, ServerError } from "./store.js";

export class HttpStore {
  constructor({ url, token = "" }) {
    this.kind = "http";
    this.base = serviceBase(url);
    this.token = token;
    this.emergency = ""; // emergency password, only while Home Assistant is down
  }

  get configured() { return !!this.base; }

  async req(path, { method = "GET", body, headers = {}, raw = false, timeout = 20000 } = {}) {
    if (!this.base) throw new NetworkError("No server address");
    if (this.base.blocked) throw new NetworkError("HTTPS page cannot use an http server address");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const h = { ...headers };
    if (this.emergency) h.Authorization = `Emergency ${this.emergency}`;
    else if (this.token) h.Authorization = `Bearer ${this.token}`;
    if (body !== undefined && !(body instanceof Blob) && typeof body !== "string") { h["Content-Type"] = "application/json"; body = JSON.stringify(body); }
    let res;
    try {
      res = await fetch(`${this.base.http}${path}`, { method, headers: h, body, signal: ctrl.signal, cache: "no-store", credentials: "omit" });
    } catch (err) {
      throw new NetworkError(err?.name === "AbortError" ? "The server did not answer" : "Server Unreachable");
    } finally { clearTimeout(timer); }
    if (res.status === 401 || res.status === 403) { const j = await safeJson(res); const e = new AuthError(j?.error || "Not Signed In"); e.reason = j?.code || ""; throw e; }
    if (res.status === 409) { const j = await safeJson(res); throw new ConflictError({ tree: j?.tree, version: j?.version }); }
    if (!res.ok) { const j = await safeJson(res); throw new ServerError(j?.error || `Server error ${res.status}`, res.status, j?.code || ""); }
    return raw ? res : res.status === 204 ? null : res.json();
  }

  health() { return this.req("/api/health", { timeout: 6000 }); }
  whoami() { return this.req("/api/whoami"); }

  async load() {
    const res = await this.req("/api/tree", { raw: true });
    const tree = await res.json();
    return { tree, version: res.headers.get("ETag")?.replace(/"/g, "") || null };
  }

  async save({ tree, changes, version }) {
    const res = await this.req("/api/tree", { method: "PUT", body: { tree, changes }, headers: { "If-Match": `"${version || "0"}"` }, raw: true });
    const j = await res.json();
    return { version: j.version };
  }

  uploadFile(blob, name) {
    return this.req("/api/files", { method: "POST", body: blob, headers: { "X-File-Name": encodeURIComponent(name || "file"), "Content-Type": "application/octet-stream" }, timeout: 120000 });
  }

  async fileBlob(id) {
    const res = await this.req(`/api/files/${encodeURIComponent(id)}`, { raw: true, timeout: 60000 });
    return res.blob();
  }

  listBackups() { return this.req("/api/backups"); }
  async restoreBackup(id) {
    await this.req(`/api/backups/${encodeURIComponent(id)}/restore`, { method: "POST" });
    return this.load();
  }
  changes({ limit = 50 } = {}) { return this.req(`/api/changes?limit=${limit}`); }

  /** Immich, through the backend (Immich itself sends no CORS headers). */
  async immich(path, { method = "GET", body, apiKey, immichUrl, binary = false } = {}) {
    const res = await this.req(`/api/immich${path}`, {
      method, body, raw: true, timeout: 30000,
      headers: { "X-Immich-Key": apiKey || "", "X-Immich-Url": immichUrl || "" },
    });
    return binary ? res.blob() : res.json();
  }
}

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

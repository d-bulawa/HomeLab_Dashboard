// HTTP backend: money-api (money-api/server.mjs). The user's own Home Assistant token is the login
// (the server checks it against Home Assistant); it is kept in this browser only. Saves send If-Match
// with the version they started from: 409 returns the server's account for a retry.

import { serviceBase } from "../../../shared/net.js";
import { ConflictError, AuthError, NetworkError, ServerError } from "./errors.js";

export class HttpBackend {
  constructor({ url, token = "", devUser = "" }) {
    this.kind = "http";
    this.base = serviceBase(url);
    this.token = token;
    this.devUser = devUser;      // only for MONEY_AUTH=none (development)
  }
  get configured() { return !!this.base; }

  async req(path, { method = "GET", body, headers = {}, raw = false, timeout = 30000 } = {}) {
    if (!this.base) throw new NetworkError("No server address");
    if (this.base.blocked) throw new NetworkError("HTTPS page cannot use an http server address");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const hd = { ...headers };
    if (this.token) hd.Authorization = `Bearer ${this.token}`;
    if (this.devUser) hd["X-Money-User"] = this.devUser;
    if (body !== undefined) { hd["Content-Type"] = "application/json"; body = JSON.stringify(body); }
    let res;
    try { res = await fetch(`${this.base.http}${path}`, { method, headers: hd, body, signal: ctrl.signal, cache: "no-store", credentials: "omit" }); }
    catch (err) { throw new NetworkError(err?.name === "AbortError" ? "The server did not answer" : "Server Unreachable"); }
    finally { clearTimeout(timer); }
    if (res.status === 409) throw new ConflictError(await safeJson(res));
    if (res.status === 401 || (res.status === 403 && !this.devUser && (await safeJson(res.clone()))?.error?.includes("Home Assistant"))) { const j = await safeJson(res); throw new AuthError(j?.error || "Not Signed In", j?.code || ""); }
    if (!res.ok) { const j = await safeJson(res); throw new ServerError(j?.error || `Server error ${res.status}`, res.status, j?.code || ""); }
    return raw ? res : res.status === 204 ? null : res.json();
  }

  health() { return this.req("/api/health", { timeout: 6000 }); }
  whoami() { return this.req("/api/whoami"); }
  listUsers() { return this.req("/api/users"); }
  listAccounts() { return this.req("/api/accounts"); }
  loadAccount(id) { return this.req(`/api/accounts/${encodeURIComponent(id)}`); }
  createAccount(meta) { return this.req("/api/accounts", { method: "POST", body: meta }); }
  patchAccount(id, meta) { return this.req(`/api/accounts/${encodeURIComponent(id)}`, { method: "PATCH", body: meta }); }
  async deleteAccount(id) { await this.req(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE" }); }
  saveData(id, version, data, changes = []) { return this.req(`/api/accounts/${encodeURIComponent(id)}/data`, { method: "PUT", body: { ...data, changes }, headers: { "If-Match": `"${version || "0"}"` } }); }
  setShares(id, shares) { return this.req(`/api/accounts/${encodeURIComponent(id)}/shares`, { method: "PUT", body: { shares } }); }
  listBackups(id) { return this.req(`/api/accounts/${encodeURIComponent(id)}/backups`); }
}

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

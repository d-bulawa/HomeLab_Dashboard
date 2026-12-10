// Where the house plan lives. Same interface for the backend (home-api, family-api server with
// MACE_COLLECTION=home, reached through the gateway path /home-api) and the in-memory mock (?mock=1, demo):
//   load() → { house, version }      save(house, changes) → version (throws StoreError "conflict" with .house)
//   upload(blob, name) → { id, type } fileUrl(id) → object URL (fetched with the sign-in)
// Errors carry .code: unconfigured | insecure | offline | auth | conflict | error.

import { normalizeHouse } from "../model/house.js";
import { SAMPLE_HOUSE } from "../model/sample-house.js";
import { serviceBase } from "../../../shared/net.js";

export class StoreError extends Error { constructor(code, msg, extra = {}) { super(msg || code); this.code = code; Object.assign(this, extra); } }

export function createMockStore({ seed = SAMPLE_HOUSE, delay = 0 } = {}) {
  let doc = normalizeHouse(seed), version = 1;
  const blobs = new Map();
  let n = 0;
  const wait = () => new Promise((r) => setTimeout(r, delay));
  return {
    kind: "mock",
    async load() { await wait(); return { house: structuredClone(doc), version: String(version) }; },
    async save(house) { await wait(); doc = normalizeHouse(structuredClone(house)); version++; return String(version); },
    async upload(blob) { await wait(); const id = `m${++n}`; blobs.set(id, blob); return { id, type: blob.type }; },
    async fileUrl(id) { const b = blobs.get(id); if (!b) throw new StoreError("error", "File not found"); return URL.createObjectURL(b); },
  };
}

/** base: "/home-api" (gateway path) or a full address; token: the user's HA token (Bearer). */
export function createHttpStore({ base, token, user = "" }) {
  const svc = serviceBase(base);
  const urls = new Map();
  function headers(extra = {}) {
    const h = { ...extra };
    if (token) h.Authorization = `Bearer ${token}`;
    if (user) h["X-Home-User"] = user;
    return h;
  }
  async function call(path, opts = {}) {
    if (!svc) throw new StoreError("unconfigured");
    if (svc.blocked) throw new StoreError("insecure");
    if (!token) throw new StoreError("auth", "No token");
    let res;
    try { res = await fetch(svc.http + path, { ...opts, headers: headers(opts.headers), credentials: "omit", cache: "no-store" }); }
    catch { throw new StoreError("offline"); }
    if (res.status === 401 || res.status === 403) throw new StoreError("auth", (await res.json().catch(() => ({}))).error);
    if (res.status === 502 || res.status === 503 || res.status === 504) throw new StoreError("offline");
    return res;
  }
  return {
    kind: "http",
    async load() {
      const res = await call("/api/house");
      if (!res.ok) throw new StoreError("error", `HTTP ${res.status}`);
      const version = (res.headers.get("ETag") || "0").replace(/"/g, "");
      return { house: normalizeHouse(await res.json()), version };
    },
    async save(house, version, changes = []) {
      const res = await call("/api/house", { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": `"${version}"` }, body: JSON.stringify({ house, changes }) });
      if (res.status === 409) { const b = await res.json(); throw new StoreError("conflict", "Changed elsewhere", { house: normalizeHouse(b.house), version: b.version }); }
      if (!res.ok) throw new StoreError("error", (await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      return (await res.json()).version;
    },
    async upload(blob, name = "plan") {
      const res = await call("/api/files", { method: "POST", headers: { "X-File-Name": encodeURIComponent(name) }, body: blob });
      if (!res.ok) throw new StoreError("error", (await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      return res.json();
    },
    async fileUrl(id) {
      if (urls.has(id)) return urls.get(id);
      const res = await call(`/api/files/${id}`);
      if (!res.ok) throw new StoreError("error", `HTTP ${res.status}`);
      const u = URL.createObjectURL(await res.blob());
      urls.set(id, u);
      return u;
    },
  };
}

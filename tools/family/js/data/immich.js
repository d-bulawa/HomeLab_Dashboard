// Immich connection: link a person in the tree to a person in Immich, show their photos.
// Immich sends no CORS headers outside its dev mode, so every call goes through the family
// backend (/api/immich/*), which forwards only a short list of read-only paths.
// The Immich URL and API key come from the form in this tool and stay in this browser;
// images are fetched with the key and shown as blob: URLs.
//
// Endpoints used (checked against the Immich OpenAPI spec; see README):
//   GET  /api/server/version                       { major, minor, patch }
//   GET  /api/search/person?name=…&withHidden=false [PersonResponseDto]
//   GET  /api/people/{id}                          PersonResponseDto
//   GET  /api/people/{id}/statistics               { assets }
//   GET  /api/people/{id}/thumbnail                image
//   POST /api/search/metadata                      { assets: { items, nextPage | nextCursor } }
//   GET  /api/assets/{id}/thumbnail?size=thumbnail|preview   image
// API key permissions needed: person.read, person.statistics, asset.read, asset.view, server.about.

import { MockImmich } from "./mock-immich.js";

export class ImmichClient {
  constructor({ store, url, apiKey }) {
    this.store = store;
    this.url = String(url || "").trim().replace(/\/+$/, "");
    this.apiKey = apiKey || "";
    this._version = null;
    this.thumbCache = new Map();
    this.serverHasUrl = false; // the backend has FAMILY_IMMICH_URL (set from /api/health)
  }

  get configured() { return !!(this.apiKey && (this.url || this.serverHasUrl)); }

  call(path, opts = {}) { return this.store.immich(path, { ...opts, apiKey: this.apiKey, immichUrl: this.url }); }

  async version() {
    if (!this._version) this._version = await this.call("/api/server/version");
    return this._version;
  }

  async searchPeople(name) {
    const list = await this.call(`/api/search/person?name=${encodeURIComponent(name)}&withHidden=false`);
    return (Array.isArray(list) ? list : []).map(normPerson);
  }
  async person(id) { return normPerson(await this.call(`/api/people/${encodeURIComponent(id)}`)); }
  async count(id) { return (await this.call(`/api/people/${encodeURIComponent(id)}/statistics`))?.assets ?? null; }
  personThumb(id) { return this.cached(`p:${id}`, () => this.call(`/api/people/${encodeURIComponent(id)}/thumbnail`, { binary: true })); }
  assetThumb(id, size = "thumbnail") { return this.cached(`a:${id}:${size}`, () => this.call(`/api/assets/${encodeURIComponent(id)}/thumbnail?size=${size}`, { binary: true })); }

  /** Photos of a person, newest first. Returns { items: [{ id, date, name }], next }. */
  async assets(personId, { size = 48, next = null } = {}) {
    const v = await this.version().catch(() => null);
    const modern = v && (v.major > 3 || (v.major === 3 && v.minor >= 2));
    let body;
    if (modern) body = { filter: { personIds: { any: [personId] } }, size, order: "desc", ...(next ? { cursor: next } : {}) };
    else body = { personIds: [personId], size, order: "desc", ...(next ? { page: Number(next) } : {}) };
    const res = await this.call("/api/search/metadata", { method: "POST", body });
    const a = res?.assets || {};
    return {
      items: (a.items || []).map((x) => ({ id: x.id, date: x.localDateTime || x.fileCreatedAt || null, name: x.originalFileName || "", type: x.type })),
      next: a.nextCursor ?? a.nextPage ?? null,
    };
  }

  /** Address of the person in the Immich web app (for "Open in Immich"). */
  webUrl(personId) { return this.url ? `${this.url}/people/${encodeURIComponent(personId)}` : null; }

  async cached(key, fn) {
    if (!this.thumbCache.has(key)) {
      const p = fn().then((blob) => URL.createObjectURL(blob));
      this.thumbCache.set(key, p);
      p.catch(() => this.thumbCache.delete(key));
    }
    return this.thumbCache.get(key);
  }

  dispose() { for (const p of this.thumbCache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); this.thumbCache.clear(); }
}

function normPerson(p) {
  return { id: p.id, name: p.name || "", birthDate: p.birthDate || null, hidden: !!p.isHidden };
}

export function createImmich({ store, url, apiKey, mock }) {
  return mock ? new MockImmich() : new ImmichClient({ store, url, apiKey });
}

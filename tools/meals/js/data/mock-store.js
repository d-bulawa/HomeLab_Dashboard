// MockStore: same interface as HttpStore, in memory, with the sample recipes.
// ?mock=1&state=empty|loading|offline|conflict|saveerror shows the special states.
// Changes live until the page is reloaded.

import { mockBook, mockChanges, mockPlanAndList, MOCK_PAGE } from "./mock-recipes.js";
import { emptyBook } from "../model/recipe.js";
import { ConflictError, NetworkError, StoreError, ServerError, MAX_FILE_MB, FILE_TYPES, sniffType } from "./store.js";
import { mockFood } from "./mock-images.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class MockStore {
  constructor({ state = "" } = {}) {
    this.kind = "mock";
    this.state = state;
    this.book = state === "empty" ? emptyBook() : mockPlanAndList(mockBook());
    this.version = 1;
    this.log = state === "empty" ? [] : mockChanges();
    this.blobs = new Map();
    this.conflictOnce = state === "conflict";
    this.backups = [
      { id: "2026-12-04T19-12-00Z", at: "2026-12-04T19:12:00.000Z", size: 38211, recipes: 15 },
      { id: "2026-12-03T08-40-00Z", at: "2026-12-03T08:40:00.000Z", size: 36320, recipes: 15 },
      { id: "2026-12-01T00-00-00Z", at: "2026-12-01T00:00:00.000Z", size: 34990, recipes: 14 },
    ];
    this.n = 1;
  }

  async health() {
    if (this.state === "offline") throw new NetworkError();
    return { ok: true, auth: "homeassistant", version: "mock", webImport: true };
  }
  async whoami() { return { name: "Jonas" }; }

  async load() {
    if (this.state === "loading") await new Promise(() => {});
    await wait(120);
    if (this.state === "offline") throw new NetworkError();
    return { book: structuredClone(this.book), version: String(this.version) };
  }

  async save({ book, changes, version }) {
    await wait(200);
    if (this.state === "saveerror") throw new NetworkError();
    if (this.conflictOnce) {
      // someone else rated the goulash and changed its description in the meantime
      this.conflictOnce = false;
      const remote = structuredClone(this.book);
      const r = remote.recipes.r_gulasch;
      if (r) { r.description = "Lange geschmort, mit viel Zwiebel und Paprika. (Lea)"; r.updated = new Date().toISOString(); }
      this.book = remote; this.version += 1;
      this.log.unshift({ at: new Date().toISOString(), user: "Lea", summary: "Edited Rindergulasch", code: "Edited {title}", vars: { title: "Rindergulasch" } });
      throw new ConflictError({ book: structuredClone(remote), version: String(this.version) });
    }
    if (String(version) !== String(this.version)) throw new ConflictError({ book: structuredClone(this.book), version: String(this.version) });
    this.book = structuredClone(book);
    this.version += 1;
    const at = new Date().toISOString();
    for (const c of changes || []) this.log.unshift({ at, user: "Jonas", summary: c.summary, code: c.code, vars: c.vars });
    this.backups.unshift({ id: at.replace(/[:.]/g, "-"), at, size: JSON.stringify(book).length, recipes: Object.keys(book.recipes).length });
    return { version: String(this.version) };
  }

  async uploadFile(blob, name) {
    await wait(120);
    if (this.state === "saveerror") throw new NetworkError();
    if (blob.size > MAX_FILE_MB * 1024 * 1024) throw new StoreError("File Too Large", "too-big");
    const type = await sniffType(blob);
    if (!type || !FILE_TYPES[type]) throw new StoreError("File Type Not Allowed", "type");
    const id = `f_up${this.n++}`;
    this.blobs.set(id, new Blob([blob], { type }));
    return { id, name, type, size: blob.size };
  }

  async fileBlob(id) {
    await wait(40);
    if (this.blobs.has(id)) return this.blobs.get(id);
    if (!this.book.files[id]) throw new StoreError("File Not Found", "missing");
    const blob = await mockFood(id);
    this.blobs.set(id, blob);
    return blob;
  }

  // Web import: any address returns the sample page; addresses with "fail" or "local" show the errors.
  async importPage(url) {
    await wait(400);
    if (/local|192\.168\.|127\./i.test(url)) throw new ServerError("Addresses in the local network cannot be imported", 403);
    if (/fail/i.test(url)) throw new ServerError("Website unreachable", 502);
    if (/norecipe/i.test(url)) return { url, html: "<html><head><title>Nothing here</title></head><body><p>Just a blog post.</p></body></html>" };
    return { url, html: MOCK_PAGE };
  }
  async importImage(url) { await wait(200); return mockFood(url); }

  async listBackups() { await wait(80); return structuredClone(this.backups); }
  async restoreBackup(id) {
    await wait(150);
    const b = this.backups.find((x) => x.id === id);
    if (!b) throw new StoreError("Backup Not Found", "missing");
    this.version += 1;
    this.log.unshift({ at: new Date().toISOString(), user: "Jonas", summary: `Restored backup from ${b.at.slice(0, 10)}`, code: "Restored Backup from {date}", vars: { date: b.at.slice(0, 10) } });
    return { book: structuredClone(this.book), version: String(this.version) };
  }
  async changes({ limit = 50 } = {}) { await wait(60); return this.log.slice(0, limit); }
}

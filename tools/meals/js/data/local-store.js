// LocalStore: same interface as HttpStore, kept in this browser's IndexedDB ("mace-meals").
// For use without the meals server (config.json "storage": "local", or ?store=local).
// Nothing leaves the device; export an archive to keep a copy or to move to the server.
// Object stores: kv (book, version), files (id → { blob, name, type, size }),
// changes (auto-increment log), backups (ISO time → { at, book, size, recipes }).

import { emptyBook, validateBook } from "../model/recipe.js";
import { ConflictError, StoreError, MAX_FILE_MB, FILE_TYPES, sniffType } from "./store.js";

const DB_NAME = "mace-meals";
const KEEP_RECENT = 20, KEEP_DAYS = 60;

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error("aborted")); });

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new StoreError("This browser cannot store data (IndexedDB is off, e.g. in private browsing)", "no-idb")); return; }
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ["kv", "files", "backups"]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      if (!db.objectStoreNames.contains("changes")) db.createObjectStore("changes", { autoIncrement: true });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new StoreError(r.error?.message || "Could Not Open the Local Database", "no-idb"));
    r.onblocked = () => reject(new StoreError("Close Other Tabs with Mace Meals and Reload", "blocked"));
  });
}

async function fileId(blob) {
  try {
    const d = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  }
}

export class LocalStore {
  constructor({ userName = "" } = {}) { this.kind = "local"; this.userName = userName; this.db = null; }
  async open() { if (this.wiped) throw new StoreError("Data on This Device Was Deleted", "wiped"); if (!this.db) this.db = await openDb(); return this.db; }
  async tx(stores, mode = "readonly") { return (await this.open()).transaction(stores, mode); }

  async health() { await this.open(); return { ok: true, auth: "none", version: "local", local: true }; }
  async whoami() { return { name: this.userName || "" }; }

  async load() {
    const kv = (await this.tx(["kv"])).objectStore("kv");
    const [book, version] = await Promise.all([req(kv.get("book")), req(kv.get("version"))]);
    return { book: book || emptyBook(), version: String(version || 0) };
  }

  async save({ book, changes, version }) {
    const t = await this.tx(["kv", "changes", "backups"], "readwrite");
    const kv = t.objectStore("kv");
    const current = String((await req(kv.get("version"))) || 0);
    if (String(version || 0) !== current) {
      const remote = await req(kv.get("book"));
      t.abort();
      throw new ConflictError({ book: remote || emptyBook(), version: current });
    }
    const next = Number(current) + 1, at = new Date().toISOString();
    kv.put(book, "book"); kv.put(next, "version");
    const log = t.objectStore("changes");
    for (const c of changes || []) log.add({ at, user: this.userName || "", summary: c.summary || "", code: c.code, vars: c.vars });
    t.objectStore("backups").put({ at, book, size: JSON.stringify(book).length, recipes: Object.keys(book.recipes || {}).length }, at);
    await done(t);
    this.prune().catch(() => {});
    if (navigator.storage?.persist && !this.askedPersist) { this.askedPersist = true; navigator.storage.persist().catch(() => {}); }
    return { version: String(next) };
  }

  async prune() {
    const t = await this.tx(["backups"], "readwrite");
    const st = t.objectStore("backups");
    const keys = (await req(st.getAllKeys())).sort().reverse();
    const days = new Set(), limit = Date.now() - KEEP_DAYS * 86400e3;
    keys.forEach((k, i) => {
      if (i < KEEP_RECENT) return;
      const day = String(k).slice(0, 10);
      if (Date.parse(k) >= limit && !days.has(day)) { days.add(day); return; }
      st.delete(k);
    });
    await done(t);
  }

  async uploadFile(blob, name) {
    if (blob.size > MAX_FILE_MB * 1024 * 1024) throw new StoreError("File Too Large", "too-big");
    const type = await sniffType(blob);
    if (!type || !FILE_TYPES[type]) throw new StoreError("File Type Not Allowed", "type");
    const id = await fileId(blob);
    const t = await this.tx(["files"], "readwrite");
    const st = t.objectStore("files");
    if (!(await req(st.getKey(id)))) st.put({ blob: new Blob([blob], { type }), name, type, size: blob.size }, id);
    await done(t);
    return { id, name, type, size: blob.size };
  }
  async fileBlob(id) {
    const f = await req((await this.tx(["files"])).objectStore("files").get(id));
    if (!f) throw new StoreError("File Not Found", "missing");
    return f.blob;
  }

  async listBackups() {
    const st = (await this.tx(["backups"])).objectStore("backups");
    const all = await req(st.getAll());
    return all.sort((a, b) => (a.at < b.at ? 1 : -1)).map((b) => ({ id: b.at, at: b.at, size: b.size, recipes: b.recipes }));
  }
  async restoreBackup(id) {
    const t = await this.tx(["backups", "kv"]);
    const b = await req(t.objectStore("backups").get(id));
    const version = String((await req(t.objectStore("kv").get("version"))) || 0);
    if (!b) throw new StoreError("Backup Not Found", "missing");
    await this.save({ book: validateBook(b.book), version, changes: [{ summary: `Restored backup from ${b.at.slice(0, 16).replace("T", " ")}`, code: "Restored Backup from {date}", vars: { date: b.at.slice(0, 16).replace("T", " ") } }] });
    return this.load();
  }
  async changes({ limit = 50 } = {}) {
    const all = await req((await this.tx(["changes"])).objectStore("changes").getAll());
    return all.reverse().slice(0, limit);
  }

  /** Removes everything this tool stored in this browser. */
  async wipe() {
    this.wiped = true;
    if (this.db) { this.db.close(); this.db = null; }
    await new Promise((res, rej) => { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => res(); });
  }
}

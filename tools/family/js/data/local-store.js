// LocalStore: same interface as HttpStore, kept in this browser's IndexedDB. Used while there
// is no family server (config.json "storage": "local", or ?store=local). Nothing leaves the
// device; export an archive to keep a copy or to move to the family server later.
//
// Object stores: kv (tree, version), files (id → { blob, name, type, size }), changes
// (auto-increment log), backups (id → { at, tree, size, people }).

import { emptyTree, validateTree } from "../model/model.js";
import { ConflictError, StoreError, MAX_FILE_MB, FILE_TYPES, sniffType } from "./store.js";

const DB_NAME = "mace-family";
const DB_VERSION = 1;
const KEEP_RECENT = 20;      // every save, the newest 20
const KEEP_DAYS = 60;        // then one per day for 60 days (older ones are dropped)

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function done(tx) { return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error("aborted")); }); }

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new StoreError("This browser cannot store data (IndexedDB is off, e.g. in private browsing)", "no-idb")); return; }
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      if (!db.objectStoreNames.contains("changes")) db.createObjectStore("changes", { autoIncrement: true });
      if (!db.objectStoreNames.contains("backups")) db.createObjectStore("backups");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new StoreError(r.error?.message || "Could not open the local database", "no-idb"));
    r.onblocked = () => reject(new StoreError("Close other tabs with Mace Family and reload", "blocked"));
  });
}

async function fileId(blob) {
  try {
    const d = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    // no crypto.subtle outside secure contexts: random id instead of a content hash
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  }
}

export class LocalStore {
  constructor({ userName = "" } = {}) {
    this.kind = "local";
    this.userName = userName;
    this.db = null;
  }

  async open() {
    if (this.wiped) throw new StoreError("Data on this device was deleted", "wiped");
    if (!this.db) this.db = await openDb();
    return this.db;
  }
  async tx(stores, mode = "readonly") { const db = await this.open(); return db.transaction(stores, mode); }

  async health() { await this.open(); return { ok: true, auth: "none", version: "local", local: true }; }
  async whoami() { return { name: this.userName || "" }; }

  async load() {
    const t = await this.tx(["kv"]);
    const kv = t.objectStore("kv");
    const [tree, version] = await Promise.all([req(kv.get("tree")), req(kv.get("version"))]);
    return { tree: tree || emptyTree(), version: String(version || 0) };
  }

  async save({ tree, changes, version }) {
    const t = await this.tx(["kv", "changes", "backups"], "readwrite");
    const kv = t.objectStore("kv");
    const current = String((await req(kv.get("version"))) || 0);
    if (String(version || 0) !== current) {
      // another tab saved in between
      const remote = await req(kv.get("tree"));
      t.abort();
      throw new ConflictError({ tree: remote || emptyTree(), version: current });
    }
    const next = Number(current) + 1;
    const at = new Date().toISOString();
    kv.put(tree, "tree");
    kv.put(next, "version");
    const log = t.objectStore("changes");
    for (const c of changes || []) log.add({ at, user: this.userName || "", summary: c.summary || "", code: c.code, vars: c.vars });
    t.objectStore("backups").put({ at, tree, size: JSON.stringify(tree).length, people: Object.keys(tree.people || {}).length }, at);
    await done(t);
    this.prune().catch(() => {});
    if (navigator.storage?.persist && !this.askedPersist) { this.askedPersist = true; navigator.storage.persist().catch(() => {}); }
    return { version: String(next) };
  }

  async prune() {
    const t = await this.tx(["backups"], "readwrite");
    const st = t.objectStore("backups");
    const keys = (await req(st.getAllKeys())).sort().reverse(); // newest first (ISO keys)
    const keepDays = new Set();
    const limit = Date.now() - KEEP_DAYS * 86400e3;
    keys.forEach((k, i) => {
      if (i < KEEP_RECENT) return;
      const day = String(k).slice(0, 10);
      if (Date.parse(k) >= limit && !keepDays.has(day)) { keepDays.add(day); return; }
      st.delete(k);
    });
    await done(t);
  }

  async uploadFile(blob, name) {
    if (blob.size > MAX_FILE_MB * 1024 * 1024) throw new StoreError("File too large", "too-big");
    const type = await sniffType(blob);
    if (!type || !FILE_TYPES[type]) throw new StoreError("File type not allowed", "type");
    const id = await fileId(blob);
    const t = await this.tx(["files"], "readwrite");
    const st = t.objectStore("files");
    if (!(await req(st.getKey(id)))) st.put({ blob: new Blob([blob], { type }), name, type, size: blob.size }, id);
    await done(t);
    return { id, name, type, size: blob.size };
  }

  async fileBlob(id) {
    const t = await this.tx(["files"]);
    const f = await req(t.objectStore("files").get(id));
    if (!f) throw new StoreError("File not found", "missing");
    return f.blob;
  }

  async listBackups() {
    const t = await this.tx(["backups"]);
    const st = t.objectStore("backups");
    const keys = await req(st.getAllKeys());
    const out = [];
    for (const k of keys.sort().reverse()) {
      const b = await req(st.get(k));
      out.push({ id: k, at: b.at, size: b.size, people: b.people });
    }
    return out;
  }

  async restoreBackup(id) {
    const t = await this.tx(["backups", "kv"]);
    const b = await req(t.objectStore("backups").get(id));
    const version = String((await req(t.objectStore("kv").get("version"))) || 0);
    if (!b) throw new StoreError("Backup not found", "missing");
    await this.save({ tree: validateTree(b.tree), version, changes: [{ summary: `Restored backup from ${b.at.slice(0, 16).replace("T", " ")}` }] });
    return this.load();
  }

  async changes({ limit = 50 } = {}) {
    const t = await this.tx(["changes"]);
    const all = await req(t.objectStore("changes").getAll());
    return all.reverse().slice(0, limit);
  }

  /** The whole change log, oldest first (for the archive). */
  async allChanges() { const t = await this.tx(["changes"]); return req(t.objectStore("changes").getAll()); }
  /** Adds entries from an imported archive's log (oldest first). */
  async importChanges(list) {
    if (!Array.isArray(list) || !list.length) return;
    const t = await this.tx(["changes"], "readwrite");
    const st = t.objectStore("changes");
    for (const c of list) if (c && typeof c.at === "string") st.add({ at: c.at, user: String(c.user || ""), summary: String(c.summary || ""), code: c.code, vars: c.vars });
    await done(t);
  }

  /** Deletes all files that the tree and the snapshots no longer refer to. */
  async gc() {
    const t = await this.tx(["files", "backups", "kv"], "readwrite");
    const used = new Set();
    const add = (tree) => { for (const id of Object.keys(tree?.files || {})) used.add(id); };
    add(await req(t.objectStore("kv").get("tree")));
    for (const b of await req(t.objectStore("backups").getAll())) add(b.tree);
    const fs = t.objectStore("files");
    let n = 0;
    for (const k of await req(fs.getAllKeys())) if (!used.has(k)) { fs.delete(k); n++; }
    await done(t);
    return n;
  }

  /** Removes everything this tool stored in this browser. */
  async wipe() {
    this.wiped = true;
    if (this.db) { this.db.close(); this.db = null; }
    await new Promise((res, rej) => { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => res(); });
  }

  async usage() {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    const persisted = await navigator.storage?.persisted?.().catch(() => null);
    return { used: est?.usage ?? null, quota: est?.quota ?? null, persisted: persisted ?? null };
  }

  async immich() { throw new StoreError("Immich needs the family server", "no-immich"); }
}

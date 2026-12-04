// MockStore: same interface as HttpStore, in memory, with the sample family.
// ?mock=1&state=empty|loading|offline|conflict|saveerror shows the special states.
// Changes live until the page is reloaded.

import { mockFamily, mockChanges } from "./mock-family.js";
import { emptyTree, displayName } from "../model/model.js";
import { ConflictError, NetworkError, StoreError, MAX_FILE_MB, FILE_TYPES, sniffType } from "./store.js";
import { mockImage, mockPdf } from "./mock-images.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const LETTER = `Hamburg, im Winter

Lieber Walter,

die Werkstatt läuft, langsam aber sicher. Marta lässt dich grüßen.
Schreib bald, wie es dir in Toronto geht.

Dein Heinrich
`;

export class MockStore {
  constructor({ state = "" } = {}) {
    this.kind = "mock";
    this.state = state;
    this.tree = state === "empty" ? emptyTree() : mockFamily();
    this.version = 1;
    this.log = state === "empty" ? [] : mockChanges();
    this.blobs = new Map();
    this.conflictOnce = state === "conflict";
    this.backups = [
      { id: "2026-12-02T20-14-00Z", at: "2026-12-02T20:14:00.000Z", size: 48211, people: 41 },
      { id: "2026-12-01T19-02-00Z", at: "2026-12-01T19:02:00.000Z", size: 47320, people: 41 },
      { id: "2026-11-30T00-00-00Z", at: "2026-11-30T00:00:00.000Z", size: 46990, people: 40 },
    ];
    this.n = 1;
  }

  async health() {
    if (this.state === "offline") throw new NetworkError();
    return { ok: true, auth: "homeassistant", version: "mock" };
  }
  async whoami() { return { name: "Jonas" }; }

  async load() {
    if (this.state === "loading") await new Promise(() => {});
    await wait(120);
    if (this.state === "offline") throw new NetworkError();
    return { tree: structuredClone(this.tree), version: String(this.version) };
  }

  async save({ tree, changes, version }) {
    await wait(250);
    if (this.state === "saveerror") throw new NetworkError();
    if (this.conflictOnce) {
      // someone else changed Jonas's occupation in the meantime
      this.conflictOnce = false;
      const remote = structuredClone(this.tree);
      if (remote.people.p_jonas) { remote.people.p_jonas.occupation = "Engineer (Lea)"; remote.people.p_jonas.updatedBy = "Lea"; }
      if (remote.people.p_ida2) remote.people.p_ida2.nickname = "Idchen";
      this.tree = remote; this.version += 1;
      this.log.unshift({ at: new Date().toISOString(), user: "Lea", summary: "Edited Jonas Mace" });
      throw new ConflictError({ tree: structuredClone(remote), version: String(this.version) });
    }
    if (String(version) !== String(this.version)) throw new ConflictError({ tree: structuredClone(this.tree), version: String(this.version) });
    this.tree = structuredClone(tree);
    this.version += 1;
    const at = new Date().toISOString();
    for (const c of changes || []) this.log.unshift({ at, user: "Jonas", summary: c.summary });
    this.backups.unshift({ id: at.replace(/[:.]/g, "-"), at, size: JSON.stringify(tree).length, people: Object.keys(tree.people).length });
    return { version: String(this.version) };
  }

  async uploadFile(blob, name) {
    await wait(120);
    if (this.state === "saveerror") throw new NetworkError();
    if (blob.size > MAX_FILE_MB * 1024 * 1024) throw new StoreError("File too large", "too-big");
    const type = await sniffType(blob);
    if (!type || !FILE_TYPES[type]) throw new StoreError("File type not allowed", "type");
    const id = `f_up${this.n++}`;
    this.blobs.set(id, new Blob([blob], { type }));
    return { id, name, type, size: blob.size };
  }

  async fileBlob(id) {
    await wait(60);
    if (this.blobs.has(id)) return this.blobs.get(id);
    const meta = this.tree.files[id];
    let blob;
    if (!meta) throw new StoreError("File not found", "missing");
    if (meta.type === "application/pdf") blob = mockPdf(meta.title || meta.name);
    else if (meta.type === "text/plain") blob = new Blob([LETTER], { type: "text/plain" });
    else blob = await mockImage(id, { w: id.includes("wedding") ? 720 : 480, h: 480, people: id.includes("wedding") ? 2 : 1 });
    this.blobs.set(id, blob);
    return blob;
  }

  async listBackups() { await wait(100); return structuredClone(this.backups); }
  async restoreBackup(id) {
    await wait(200);
    const b = this.backups.find((x) => x.id === id);
    if (!b) throw new StoreError("Backup not found", "missing");
    this.version += 1;
    this.log.unshift({ at: new Date().toISOString(), user: "Jonas", summary: `Restored backup from ${b.at.slice(0, 10)}` });
    return { tree: structuredClone(this.tree), version: String(this.version) };
  }
  async changes({ limit = 50 } = {}) { await wait(80); return this.log.slice(0, limit); }

  // The mock Immich lives in mock-immich.js; the store only proxies in the real setup.
  async immich() { throw new NetworkError("No Immich in mock mode"); }

  describe(id) { return displayName(this.tree.people[id]); }
}

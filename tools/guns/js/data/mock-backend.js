// Mock backend for ?mock=1 (no server): an invented sample book in memory, nothing is saved.
// &state=empty|loading|offline shows those states; &role=read shows the read-only view.
import { sampleBook } from "./sample.js";
import { ConflictError, NetworkError } from "./errors.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class MockBackend {
  constructor({ state = "", role = "write" } = {}) {
    this.kind = "mock";
    this.state = state;
    this.role = role === "read" ? "read" : "write";
    this.book = state === "empty" ? { guns: {}, accessories: {}, ammo: {}, bookings: {}, sessions: {}, targets: {} } : sampleBook();
    this.version = 1;
    this.photos = new Map();
  }
  get configured() { return true; }
  async health() {
    if (this.state === "loading") await new Promise(() => {});
    if (this.state === "offline") { await wait(150); throw new NetworkError("Server Unreachable"); }
    return { ok: true, auth: "mock", version: "1" };
  }
  async whoami() { return { id: "sample", name: "Sample User", role: this.role }; }
  async loadBook() {
    await wait(60);
    const b = { ...structuredClone(this.book), version: String(this.version) };
    if (this.role !== "write") for (const g of Object.values(b.guns)) Object.assign(g, { serial: "", permit: "", restricted: true });   // like guns-api
    return b;
  }
  async saveBook(version, book) {
    await wait(80);
    if (this.role !== "write") throw new Error("You can only read Mace Guns");
    if (String(version) !== String(this.version)) throw new ConflictError({ ...structuredClone(this.book), version: String(this.version) });
    this.book = structuredClone(book);
    this.version += 1;
    return { version: String(this.version) };
  }
  async uploadPhoto(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
    this.photos.set(hash, URL.createObjectURL(blob));
    return hash;
  }
  async photoUrl(id) { return this.photos.get(id) || null; }
  async listBackups() { return []; }
}

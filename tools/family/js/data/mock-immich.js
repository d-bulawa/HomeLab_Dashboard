// Mock Immich for ?mock=1: a few people with generated photos.
// ?mock=1&immich=off simulates an unreachable Immich.

import { mockImage } from "./mock-images.js";

const PEOPLE = [
  { id: "im-jonas", name: "Jonas Mace", birthDate: "1989-03-14", count: 245 },
  { id: "im-jonas-2", name: "Jonas M.", birthDate: null, count: 12 },
  { id: "im-lea", name: "Lea Mace", birthDate: "1991-09-02", count: 312 },
  { id: "im-mila", name: "Mila", birthDate: "2019-06-02", count: 520 },
  { id: "im-theo", name: "Theo", birthDate: "2019-06-02", count: 498 },
  { id: "im-heinrich", name: "Heinrich Mace", birthDate: null, count: 37 },
  { id: "im-marta", name: "Oma Marta", birthDate: null, count: 58 },
  { id: "im-clara", name: "Clara", birthDate: "1987-07-19", count: 140 },
  { id: "im-ida", name: "Ida", birthDate: "2023-01-09", count: 210 },
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class MockImmich {
  constructor() {
    this.url = "http://immich.local:2283";
    this.apiKey = "mock";
    this.off = new URLSearchParams(location.search).get("immich") === "off";
    this.thumbCache = new Map();
  }
  get configured() { return true; }
  async check() { await wait(80); if (this.off) throw new Error("Immich unreachable"); }
  async version() { await this.check(); return { major: 3, minor: 2, patch: 0 }; }
  async searchPeople(name) {
    await this.check();
    const q = name.trim().toLowerCase();
    return PEOPLE.filter((p) => !q || p.name.toLowerCase().includes(q)).map(({ count, ...p }) => ({ ...p, hidden: false }));
  }
  async person(id) { await this.check(); const p = PEOPLE.find((x) => x.id === id); if (!p) throw new Error("Not found"); return { id: p.id, name: p.name, birthDate: p.birthDate }; }
  async count(id) { await this.check(); return PEOPLE.find((x) => x.id === id)?.count ?? 0; }
  personThumb(id) { return this.cached(`p:${id}`, () => mockImage(`imp-${id}`, { w: 160, h: 160 })); }
  assetThumb(id, size = "thumbnail") {
    return this.cached(`a:${id}:${size}`, () => mockImage(`ima-${id}`, { w: size === "preview" ? 1200 : 250, h: size === "preview" ? 900 : 250, people: 1 + (id.length % 3) }));
  }
  async assets(personId, { size = 48, next = null } = {}) {
    await this.check();
    const total = PEOPLE.find((x) => x.id === personId)?.count ?? 0;
    const start = Number(next || 0);
    const n = Math.max(0, Math.min(size, total - start));
    const items = Array.from({ length: n }, (_, i) => {
      const k = start + i;
      const d = new Date(Date.UTC(2025, 11, 1) - k * 5.3 * 86400000);
      return { id: `${personId}-a${k}`, date: d.toISOString(), name: `IMG_${String(4000 - k).padStart(4, "0")}.jpg`, type: "IMAGE" };
    });
    return { items, next: start + n < total ? String(start + n) : null };
  }
  webUrl(personId) { return `${this.url}/people/${personId}`; }
  async cached(key, fn) {
    if (!this.thumbCache.has(key)) this.thumbCache.set(key, (async () => { await this.check(); return URL.createObjectURL(await fn()); })());
    const p = this.thumbCache.get(key);
    p.catch(() => this.thumbCache.delete(key));
    return p;
  }
  dispose() {}
}

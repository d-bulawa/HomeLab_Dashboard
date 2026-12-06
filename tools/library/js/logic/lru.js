// Small LRU cache (no DOM). Used for page and cover blob URLs: onEvict revokes the object URL,
// so memory stays bounded on phones.

export class LruCache {
  constructor(max = 12, onEvict = null) {
    this.max = Math.max(1, max);
    this.onEvict = onEvict;
    this.map = new Map();
  }
  get size() { return this.map.size; }
  has(k) { return this.map.has(k); }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }
  set(k, v) {
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) {
      const [ok, ov] = this.map.entries().next().value;
      this.map.delete(ok);
      this.onEvict?.(ov, ok);
    }
    return this;
  }
  delete(k) {
    if (!this.map.has(k)) return false;
    const v = this.map.get(k);
    this.map.delete(k);
    this.onEvict?.(v, k);
    return true;
  }
  clear() {
    for (const [k, v] of this.map) this.onEvict?.(v, k);
    this.map.clear();
  }
}

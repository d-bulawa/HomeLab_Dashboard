// Star ratings (1–5). Music Assistant has no star rating, only favorite (like) and
// dislike, so ratings live behind this small interface. The default implementation
// keeps them in this browser's localStorage (key "mp-ratings", by track URI).
// A different backend (e.g. a JSON file on the NAS, a Home Assistant helper) only
// needs to implement get/set/all and fire "change".

export class LocalRatingStore extends EventTarget {
  constructor(key = "mp-ratings") {
    super();
    this.key = key;
    this.map = {};
    try { this.map = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { this.map = {}; }
  }
  get(uri) { return (uri && this.map[uri]) || 0; }
  set(uri, stars) {
    if (!uri) return;
    if (stars > 0) this.map[uri] = Math.min(5, Math.max(1, Math.round(stars)));
    else delete this.map[uri];
    try { localStorage.setItem(this.key, JSON.stringify(this.map)); } catch { /* private mode */ }
    this.dispatchEvent(new CustomEvent("change", { detail: { uri, stars: this.get(uri) } }));
  }
}

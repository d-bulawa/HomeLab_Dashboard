// Star ratings (1–5). Music Assistant has no star rating, only favorite (like) and
// dislike, so ratings live behind this small interface: get(uri), set(uri, stars),
// a "change" event, and `synced` (true when stored outside this browser).
//
// LocalRatingStore: this browser only (localStorage "mp-ratings").
// HaRatingStore:    per Home Assistant user, on all devices (HA frontend user
//                   data, key "mace_music_ratings"), with the local copy as cache.

const HA_KEY = "mace_music_ratings";

export class LocalRatingStore extends EventTarget {
  constructor(key = "mp-ratings") {
    super();
    this.key = key;
    this.map = {};
    this.synced = false;
    try { this.map = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { this.map = {}; }
  }
  get(uri) { return (uri && this.map[uri]) || 0; }
  /** All ratings as a Map uri → stars. */
  all() { return new Map(Object.entries(this.map)); }
  set(uri, stars) {
    if (!uri) return;
    if (stars > 0) this.map[uri] = Math.min(5, Math.max(1, Math.round(stars)));
    else delete this.map[uri];
    this._save();
    this._changed(uri);
  }
  _save() { try { localStorage.setItem(this.key, JSON.stringify(this.map)); } catch { /* private mode */ } }
  _changed(uri) { this.dispatchEvent(new CustomEvent("change", { detail: { uri, stars: this.get(uri) } })); }
}

export class HaRatingStore extends LocalRatingStore {
  /** ha: HomeAssistant client. Starts from the local cache, then loads from HA. */
  constructor(ha) {
    super("mp-ratings");
    this.ha = ha;
    this.synced = false;
    this.writeTimer = null;
    this.dirty = new Set();
    this.load();
  }

  async load() {
    try {
      const remote = await this.ha.getUserData(HA_KEY);
      if (remote && typeof remote === "object") {
        this.map = { ...remote };          // HA is the source of truth
      } else if (Object.keys(this.map).length) {
        await this.ha.setUserData(HA_KEY, this.map); // first use: take over this browser's ratings
      }
      this._save();
      this.synced = true;
      this._changed(null);
      this.ha.watchUserData(HA_KEY, (value) => {
        if (!value || typeof value !== "object" || this.dirty.size) return;
        this.map = { ...value }; this._save(); this._changed(null);
      }).catch(() => { /* older HA: no live updates, reload on focus */ });
      window.addEventListener("focus", () => this.refresh());
    } catch {
      this.synced = false;
      this.dispatchEvent(new CustomEvent("sync-error"));
    }
  }

  async refresh() {
    if (this.dirty.size) return;
    try {
      const remote = await this.ha.getUserData(HA_KEY);
      if (remote && typeof remote === "object") { this.map = { ...remote }; this._save(); this._changed(null); }
    } catch { /* keep cache */ }
  }

  set(uri, stars) {
    super.set(uri, stars);
    if (!uri) return;
    this.dirty.add(uri);
    clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => this._flush(), 600);
  }

  // Read-merge-write so ratings set on another device in the meantime survive.
  async _flush() {
    const keys = [...this.dirty];
    try {
      const remote = (await this.ha.getUserData(HA_KEY)) || {};
      const merged = { ...remote };
      for (const k of keys) { if (this.map[k]) merged[k] = this.map[k]; else delete merged[k]; }
      await this.ha.setUserData(HA_KEY, merged);
      keys.forEach((k) => this.dirty.delete(k));
      this.map = merged; this._save();
      this.synced = true;
    } catch {
      this.synced = false;
      this.dispatchEvent(new CustomEvent("sync-error"));
      this.writeTimer = setTimeout(() => this._flush(), 15000);
    }
  }
}

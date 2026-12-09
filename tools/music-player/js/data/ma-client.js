// Music Assistant implementation of the DataClient interface.
//
// Transport: the server's WebSocket API at <url>/ws (Music Assistant 2.x).
//   → server sends ServerInfoMessage on connect
//   ← { message_id, command: "auth", args: { token } }     (long-lived token)
//   ← { message_id, command, args }                          commands
//   → { message_id, result, partial? } | { message_id, error_code, details }
//   → { event, object_id, data }                             events after auth
// Command names, arguments and paging were taken from the Music Assistant server
// source (controllers/music, player_queues, players, webserver). Large listings use
// offset/limit paging; nothing loads the whole library at once.

import { serviceBase } from "./net.js";
import { DataClient, letterOf, shuffled } from "./client.js";

const PAGE = 200;               // rows per request for list views
const SCAN_PAGE = 500;          // rows per request when a client-side filter has to scan
const SCAN_CAP = 5000;          // stop scanning after this many server rows
const CALL_TIMEOUT = 30000;

export class MusicAssistantClient extends DataClient {
  constructor({ url, token }) {
    super();
    this.svc = serviceBase(url);
    this.base = this.svc?.http || "";
    this.token = token || "";
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.attempt = 0;
    this.stopped = false;
    this.retryTimer = null;
    this.serverInfo = null;
    this.queryCache = new Map();
    this.yearCache = null;
    this.sources = null;
    this.libraryTimer = null;
  }

  get serverLabel() { return this.serverInfo ? `Music Assistant ${this.serverInfo.server_version || ""}`.trim() : "Music Assistant"; }

  // ── connection ────────────────────────────────────────────────────────────
  async connect() {
    this.stopped = false;
    if (!this.base || !this.token) {
      this.emit("status", { status: "unconfigured" });
      return;
    }
    if (this.svc.blocked) {
      this.emit("status", { status: "insecure" });
      return;
    }
    this._open();
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    if (this.ws) { try { this.ws.close(); } catch { /* ignore */ } }
  }

  retryNow() {
    clearTimeout(this.retryTimer);
    if (this.ws && this.ws.readyState <= 1) return;
    this._open();
  }

  _open() {
    clearTimeout(this.retryTimer);
    this.emit("status", { status: "connecting", attempt: this.attempt });
    let ws;
    try {
      ws = new WebSocket(this.svc.ws + "/ws");
    } catch (err) {
      this._scheduleRetry(String(err.message || err));
      return;
    }
    this.ws = ws;
    let authed = false;
    ws.onmessage = async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.server_id && !authed && !msg.message_id) {
        this.serverInfo = msg;
        try {
          await this.call("auth", { token: this.token });
          authed = true;
          this.attempt = 0;
          this.emit("status", { status: "online" });
        } catch (err) {
          this.emit("status", { status: "auth", message: err.message });
          this.stopped = true;       // a wrong token does not get better by retrying
          ws.close();
        }
        return;
      }
      if (msg.message_id != null) return this._onResult(msg);
      if (msg.event) this._onEvent(msg);
    };
    ws.onclose = () => {
      for (const p of this.pending.values()) p.reject(new Error("Connection lost"));
      this.pending.clear();
      if (this.ws === ws) this.ws = null;
      if (!this.stopped) this._scheduleRetry();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  _scheduleRetry(message) {
    this.attempt += 1;
    const delay = Math.min(30, 2 ** Math.min(this.attempt - 1, 5));
    this.emit("status", { status: "offline", attempt: this.attempt, retryIn: delay, message });
    this.retryTimer = setTimeout(() => this._open(), delay * 1000);
  }

  _onResult(msg) {
    const p = this.pending.get(String(msg.message_id));
    if (!p) return;
    if (msg.error_code != null) {
      this.pending.delete(String(msg.message_id));
      clearTimeout(p.timer);
      const err = new Error(msg.details || `Error ${msg.error_code}`);
      err.code = msg.error_code;
      p.reject(err);
      return;
    }
    if (msg.partial) { p.buffer.push(...(msg.result || [])); return; }
    this.pending.delete(String(msg.message_id));
    clearTimeout(p.timer);
    p.resolve(p.buffer.length ? p.buffer.concat(msg.result || []) : msg.result);
  }

  _onEvent({ event, object_id, data }) {
    switch (event) {
      case "player_added":
      case "player_updated":
      case "player_removed":
        this._refreshPlayersSoon();
        break;
      case "queue_updated":
        if (data) this.emit("queue", this._queue(data));
        break;
      case "queue_time_updated":
        this.emit("queue-time", { queueId: object_id, elapsed: Number(data) || 0 });
        break;
      case "queue_items_updated":
        this.emit("queue-items", { queueId: object_id });
        break;
      case "media_item_added":
      case "media_item_deleted":
        clearTimeout(this.libraryTimer);
        this.libraryTimer = setTimeout(() => { this.queryCache.clear(); this.yearCache = null; this.emit("library", {}); }, 4000);
        break;
      case "favorite_updated":
        this.emit("favorite", { uri: object_id, data });
        break;
      default:
    }
  }

  _refreshPlayersSoon() {
    clearTimeout(this.playersTimer);
    this.playersTimer = setTimeout(async () => {
      try { this.emit("players", await this.listPlayers()); } catch { /* offline */ }
    }, 250);
  }

  /** Send one API command and wait for its (possibly partial, concatenated) result. */
  call(command, args = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) { reject(new Error("Not connected")); return; }
      const id = String(this.nextId++);
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timeout: ${command}`)); }, CALL_TIMEOUT);
      this.pending.set(id, { resolve, reject, timer, buffer: [] });
      this.ws.send(JSON.stringify({ message_id: id, command, args }));
    });
  }

  // ── normalizers ──────────────────────────────────────────────────────────
  _img(images, type = "thumb", size = 256) {
    const list = Array.isArray(images) ? images : images ? [images] : [];
    const img = list.find((i) => i && i.type === type) || list.find(Boolean);
    if (!img) return null;
    if (img.proxy_id) return `${this.base}/imageproxy/${img.proxy_id}?size=${size}`;
    if (img.remotely_accessible && /^https?:/.test(img.path)) return img.path;
    return `${this.base}/imageproxy?path=${encodeURIComponent(img.path)}&provider=${encodeURIComponent(img.provider)}&size=${size}`;
  }

  /** All distinct cover-like images (front first, then back/other) of several lists, as URLs. */
  _imgs(lists, size = 1024) {
    const seen = new Set();
    const out = [];
    const rank = { thumb: 0, back: 1, other: 2 };
    const all = lists.flatMap((l) => (Array.isArray(l) ? l : l ? [l] : []))
      .filter((i) => i && (i.type == null || i.type in rank))
      .sort((a, b) => (rank[a.type] ?? 0) - (rank[b.type] ?? 0));
    for (const i of all) {
      const id = i.proxy_id || `${i.provider}|${i.path}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const url = this._img([i], i.type || "thumb", size);
      if (url) out.push(url);
    }
    return out;
  }

  _track(t) {
    if (!t) return null;
    const artists = (t.artists || []).map((a) => ({
      name: a.name, uri: a.uri, itemId: a.item_id, provider: a.provider,
      image: this._img(a.image || a.metadata?.images),
    }));
    const al = t.album || null;
    const genres = Array.isArray(t.metadata?.genres) ? t.metadata.genres : t.metadata?.genres ? [...t.metadata.genres] : [];
    const md = t.metadata || {};
    const hasLyrics = md.lyrics || md.lrc_lyrics ? true : ("lyrics" in md || "lrc_lyrics" in md ? false : null);
    return {
      key: t.uri || `${t.provider}://track/${t.item_id}`,
      uri: t.uri, itemId: t.item_id, provider: t.provider,
      title: t.version ? `${t.name} (${t.version})` : t.name,
      artist: artists.map((a) => a.name).join(", "),
      artists,
      album: al?.name || "",
      albumRef: al ? { itemId: al.item_id, provider: al.provider, uri: al.uri } : null,
      year: al?.year || t.year || null,
      genre: genres[0] || "",
      genres,
      duration: t.duration || 0,
      image: this._img(md.images || t.image || al?.image || al?.metadata?.images),
      favorite: !!t.favorite,
      hasLyrics,
    };
  }

  _queueItem(qi) {
    const track = qi.media_item ? this._track(qi.media_item) : {
      key: qi.queue_item_id, title: qi.name, artist: "", artists: [], album: "", duration: qi.duration || 0,
      image: this._img(qi.image), genres: [], genre: "", favorite: false, hasLyrics: null,
    };
    if (!track.image && qi.image) track.image = this._img(qi.image);
    return { id: qi.queue_item_id, index: qi.index ?? qi.sort_index ?? 0, track };
  }

  _queue(q) {
    return {
      id: q.queue_id, state: q.state, shuffle: !!q.shuffle_enabled, repeat: q.repeat_mode || "off",
      currentIndex: q.current_index, elapsed: q.elapsed_time || 0, elapsedAt: Date.now(),
      current: q.current_item ? this._queueItem(q.current_item) : null, total: q.items || 0,
      name: q.display_name,
    };
  }

  // ── library ──────────────────────────────────────────────────────────────
  async listSources() {
    if (this.sources) return this.sources;
    try {
      const list = await this.call("providers", { provider_type: "music" });
      this.sources = (list || []).filter((p) => p.available !== false)
        .map((p) => ({ id: p.instance_id, name: p.name || p.domain }));
    } catch { this.sources = []; }
    return this.sources;
  }

  async countTracks() {
    try { return await this.call("music/tracks/count", {}); } catch { return null; }
  }

  _needsScan(filters) {
    return !!(filters.artist?.length || filters.album?.length || filters.year?.length);
  }

  _localMatch(t, { search, filters }) {
    if (search) {
      const q = search.toLowerCase();
      if (![t.title, t.artist, t.album].some((v) => (v || "").toLowerCase().includes(q))) return false;
    }
    if (filters.year?.length && !filters.year.some((y) => String(y.id) === String(t.year))) return false;
    if (filters.genre?.length) {
      const names = filters.genre.map((g) => g.label.toLowerCase());
      if (t.genres.length && !t.genres.some((g) => names.includes(g.toLowerCase()))) return false;
    }
    if (filters.artist?.length && !t.artists.some((a) => filters.artist.some((f) => f.id === a.uri))) return false;
    if (filters.album?.length && !(t.albumRef && filters.album.some((f) => f.id === t.albumRef.uri))) return false;
    return true;
  }

  /** A cached track query with a growing buffer; page() fetches until it can answer. */
  _trackQuery({ search, filters, source, rated = null }) {
    const key = JSON.stringify({ search, filters, source, rated });
    if (this.queryCache.has(key)) return this.queryCache.get(key);
    const q = { items: [], done: false, serverOffset: 0, scanned: 0, busy: null };
    const genreIds = (filters.genre || []).map((g) => g.ref?.itemId ?? g.id).filter((v) => v != null);
    const fromSets = filters.artist?.length || filters.album?.length;

    const fill = async (need) => {
      if (rated && !q.done) {
        // Rating filter: the stars live in the player, so fetch exactly the rated tracks
        // (a handful of requests at a time), then apply the other filters locally.
        const out = [];
        for (let i = 0; i < Math.min(rated.length, SCAN_CAP); i += 8) {
          const batch = await Promise.all(rated.slice(i, i + 8).map((uri) => this.call("music/item_by_uri", { uri }).catch(() => null)));
          for (const t of batch) if (t && t.media_type === "track") out.push(this._track(t));
        }
        q.items = out.filter((t) => this._localMatch(t, { search, filters }) && (!source || t.provider === source || t.key.startsWith(`${source}:`)))
          .sort((a, b) => a.title.localeCompare(b.title));
        q.done = true;
        return;
      }
      if (fromSets && !q.done) {
        // Artist/album filters: union of the selected artists' and albums' tracks, then local filters.
        const byKey = new Map();
        const collect = async (cmd, ref) => {
          for (let off = 0; off < SCAN_CAP; off += SCAN_PAGE) {
            const page = await this.call(cmd, { item_id: ref.itemId, provider_instance_id_or_domain: ref.provider, limit: SCAN_PAGE, offset: off });
            for (const t of page || []) { const n = this._track(t); byKey.set(n.key, n); }
            if (!page || page.length < SCAN_PAGE) break;
          }
        };
        if (filters.album?.length) for (const f of filters.album) await collect("music/albums/album_tracks", f.ref);
        else for (const f of filters.artist) await collect("music/artists/artist_tracks", f.ref);
        q.items = [...byKey.values()].filter((t) => this._localMatch(t, { search, filters }))
          .sort((a, b) => a.title.localeCompare(b.title));
        q.done = true;
        return;
      }
      while (!q.done && q.items.length < need) {
        const scan = this._needsScan(filters);
        const limit = scan ? SCAN_PAGE : Math.max(PAGE, need - q.items.length);
        const args = { limit, offset: q.serverOffset, sort_field: "sort_name", summary: true };
        if (search) args.search = search;
        if (genreIds.length) args.genre = genreIds;
        if (source) args.provider = source;
        const page = (await this.call("music/tracks/library_items", args)) || [];
        q.serverOffset += page.length;
        q.scanned += page.length;
        const tracks = page.map((t) => this._track(t));
        q.items.push(...(scan ? tracks.filter((t) => this._localMatch(t, { search: "", filters })) : tracks));
        if (page.length < limit || (scan && q.scanned >= SCAN_CAP)) q.done = true;
      }
    };
    q.page = async (offset, limit) => {
      while (q.busy) await q.busy;
      if (!q.done && q.items.length < offset + limit) {
        q.busy = fill(offset + limit).finally(() => { q.busy = null; });
        await q.busy;
      }
      return { items: q.items.slice(offset, offset + limit), done: q.done && offset + limit >= q.items.length };
    };
    this.queryCache.set(key, q);
    return q;
  }

  /** Groups built from the rated tracks (rating filter on the artist/album/genre tabs). */
  async _ratedGroups(tab, opts) {
    const { items } = await this._trackQuery(opts).page(0, SCAN_CAP);
    const groups = new Map();
    const add = (key, make) => { const g = groups.get(key) || make(); g.count = (g.count || 0) + 1; groups.set(key, g); };
    for (const t of items) {
      if (tab === "artists") for (const a of t.artists.slice(0, 1)) add(a.uri, () => ({ ...this._artistGroup({ uri: a.uri, name: a.name, item_id: a.itemId, provider: a.provider }), count: 0 }));
      if (tab === "albums" && t.albumRef) add(t.albumRef.uri, () => ({ ...this._albumGroup({ uri: t.albumRef.uri, name: t.album, item_id: t.albumRef.itemId, provider: t.albumRef.provider, artists: t.artists, year: t.year }), image: null, count: 0 }));
      if (tab === "genres") for (const g of t.genres.length ? t.genres : []) add(`genre:${g}`, () => ({ key: `ratedgenre:${g}`, kind: "results", id: `ratedgenre:${g}`, label: g, genreName: g, count: 0 }));
    }
    return { done: true, items: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)) };
  }

  async listGroups({ tab, search = "", filters = {}, source = null, rated = null, offset = 0, limit = PAGE }) {
    if (rated) {
      if (offset > 0) return { items: [], done: true };
      if (tab === "artists" || tab === "albums" || tab === "genres") return this._ratedGroups(tab, { search, filters, source, rated });
      if (tab === "tracks") return { done: true, items: [{ key: "results", kind: "results", id: "results", label: "Results", count: null }] };
    }
    const args = { limit, offset, sort_field: "sort_name", summary: true };
    if (search) args.search = search;
    if (source) args.provider = source;
    if (tab === "tracks") {
      if (offset > 0) return { items: [], done: true };
      const genreIds = (filters.genre || []).map((g) => g.ref?.itemId ?? g.id);
      if (!search && !this._needsScan(filters)) {
        const idxArgs = {};
        if (genreIds.length) idxArgs.genre = genreIds;
        if (source) idxArgs.provider = source;
        let index = [];
        try { index = (await this.call("music/tracks/letter_index", idxArgs)) || []; } catch { index = []; }
        const total = !genreIds.length && !source ? await this.countTracks() : null;
        if (index.length) {
          return {
            done: true,
            items: index.map((e, i) => {
              const end = i + 1 < index.length ? index[i + 1].offset : total;
              return { key: `letter:${e.letter}`, kind: "letter", id: e.letter, label: e.letter, start: e.offset, end, count: end != null ? end - e.offset : null };
            }),
          };
        }
      }
      return { done: true, items: [{ key: "results", kind: "results", id: "results", label: search ? "Results" : "Tracks", count: null }] };
    }
    if (tab === "artists") {
      if (filters.artist?.length) return { done: true, items: offset ? [] : filters.artist.map((f) => this._artistGroup({ uri: f.id, name: f.label, item_id: f.ref.itemId, provider: f.ref.provider })) };
      const list = (await this.call("music/artists/library_items", args)) || [];
      return { items: list.map((a) => this._artistGroup(a)), done: list.length < limit };
    }
    if (tab === "albums") {
      if (filters.album?.length) return { done: true, items: offset ? [] : filters.album.map((f) => this._albumGroup({ uri: f.id, name: f.label, item_id: f.ref.itemId, provider: f.ref.provider })) };
      const list = (await this.call("music/albums/library_items", args)) || [];
      return { items: list.map((a) => this._albumGroup(a)), done: list.length < limit };
    }
    if (tab === "genres") {
      if (filters.genre?.length) return { done: true, items: offset ? [] : filters.genre.map((f) => ({ key: `genre:${f.id}`, kind: "genre", id: f.id, label: f.label, count: null })) };
      delete args.provider;
      const list = (await this.call("music/genres/library_items", args)) || [];
      return { items: list.map((g) => ({ key: `genre:${g.item_id}`, kind: "genre", id: g.item_id, label: g.name, count: null })), done: list.length < limit };
    }
    if (tab === "playlists") {
      const list = (await this.call("music/playlists/library_items", args)) || [];
      return {
        items: list.map((p) => ({ key: `playlist:${p.uri}`, kind: "playlist", id: p.uri, ref: { itemId: p.item_id, provider: p.provider }, label: p.name, image: this._img(p.metadata?.images || p.image), count: null })),
        done: list.length < limit,
      };
    }
    return { items: [], done: true };
  }

  _artistGroup(a) {
    return { key: `artist:${a.uri}`, kind: "artist", id: a.uri, ref: { itemId: a.item_id, provider: a.provider }, label: a.name, image: this._img(a.metadata?.images || a.image), count: null };
  }
  _albumGroup(a) {
    const artist = (a.artists || []).map((x) => x.name).join(", ");
    return { key: `album:${a.uri}`, kind: "album", id: a.uri, ref: { itemId: a.item_id, provider: a.provider }, label: a.name, sub: [artist, a.year].filter(Boolean).join(" · "), image: this._img(a.metadata?.images || a.image, "thumb", 80), count: null };
  }

  async listGroupTracks({ group, search = "", filters = {}, source = null, rated = null, offset = 0, limit = PAGE }) {
    if (group.kind === "results" && group.genreName) {
      const q = this._trackQuery({ search, filters, source, rated });
      const { items } = await q.page(0, SCAN_CAP);
      const list = items.filter((t) => t.genres.includes(group.genreName));
      return { items: list.slice(offset, offset + limit), done: offset + limit >= list.length };
    }
    if (group.kind === "results") return this._trackQuery({ search, filters, source, rated }).page(offset, limit);
    if (rated && group.kind !== "playlist") {
      // artist/album groups under a rating filter: only the rated tracks of that group
      const { items } = await this._trackQuery({ search, filters, source, rated }).page(0, SCAN_CAP);
      const list = items.filter((t) => (group.kind === "artist" ? t.artists.some((a) => a.uri === group.id) : group.kind === "album" ? t.albumRef?.uri === group.id : true));
      return { items: list.slice(offset, offset + limit), done: offset + limit >= list.length };
    }
    if (group.kind === "letter") {
      const start = group.start + offset;
      const max = group.end != null ? Math.min(limit, group.end - start) : limit;
      if (max <= 0) return { items: [], done: true };
      const args = { limit: max, offset: start, sort_field: "sort_name", summary: true };
      const genreIds = (filters.genre || []).map((g) => g.ref?.itemId ?? g.id);
      if (genreIds.length) args.genre = genreIds;
      if (source) args.provider = source;
      const page = ((await this.call("music/tracks/library_items", args)) || []).map((t) => this._track(t));
      // without a known end, stop at the first track of the next letter
      const items = page.filter((t) => letterOf(t.title) === group.id || group.end != null);
      return { items, done: page.length < max || items.length < page.length || (group.end != null && start + page.length >= group.end) };
    }
    let cmd, args;
    if (group.kind === "artist") { cmd = "music/artists/artist_tracks"; args = { item_id: group.ref.itemId, provider_instance_id_or_domain: group.ref.provider }; }
    else if (group.kind === "album") { cmd = "music/albums/album_tracks"; args = { item_id: group.ref.itemId, provider_instance_id_or_domain: group.ref.provider }; }
    else if (group.kind === "genre") { cmd = "music/genres/tracks"; args = { item_id: group.id }; }
    else if (group.kind === "playlist") { cmd = "music/playlists/playlist_tracks"; args = { item_id: group.ref.itemId, provider_instance_id_or_domain: group.ref.provider }; }
    else return { items: [], done: true };
    if (group.kind !== "album") Object.assign(args, { limit, offset });
    const page = (await this.call(cmd, args)) || [];
    const rows = (group.kind === "album" ? page.slice(offset, offset + limit) : page).map((t) => this._track(t));
    const ratedSet = rated ? new Set(rated) : null;
    const items = rows.filter((t) => (!ratedSet || ratedSet.has(t.uri)) && this._localMatch(t, { search, filters: { year: filters.year, genre: group.kind === "genre" ? [] : filters.genre } }));
    return { items, done: group.kind === "album" ? offset + limit >= page.length : page.length < limit };
  }

  async groupCount(group) {
    if (group.count != null) return group.count;
    try {
      if (group.kind === "artist") return await this.call("music/artists/artist_tracks_count", { item_id: group.ref.itemId, provider_instance_id_or_domain: group.ref.provider });
    } catch { /* older server */ }
    return null;
  }

  async filterValues(kind, { search = "", offset = 0, limit = 50, source = null } = {}) {
    const args = { limit, offset, sort_field: "sort_name", summary: true };
    if (search) args.search = search;
    if (source && kind !== "genre") args.provider = source;
    if (kind === "artist") {
      const list = (await this.call("music/artists/library_items", args)) || [];
      return { items: list.map((a) => ({ id: a.uri, label: a.name, ref: { itemId: a.item_id, provider: a.provider } })), done: list.length < limit };
    }
    if (kind === "album") {
      const list = (await this.call("music/albums/library_items", args)) || [];
      return { items: list.map((a) => ({ id: a.uri, label: a.name, sub: (a.artists || []).map((x) => x.name).join(", "), ref: { itemId: a.item_id, provider: a.provider } })), done: list.length < limit };
    }
    if (kind === "genre") {
      const list = (await this.call("music/genres/library_items", args)) || [];
      return { items: list.map((g) => ({ id: g.item_id, label: g.name, ref: { itemId: g.item_id } })), done: list.length < limit };
    }
    if (kind === "year") {
      // There is no year listing in the API: collect distinct album years once (capped scan).
      if (!this.yearCache) {
        const years = new Map();
        for (let off = 0; off < SCAN_CAP; off += SCAN_PAGE) {
          const page = (await this.call("music/albums/library_items", { limit: SCAN_PAGE, offset: off, summary: true })) || [];
          for (const a of page) if (a.year) years.set(a.year, (years.get(a.year) || 0) + 1);
          if (page.length < SCAN_PAGE) break;
        }
        this.yearCache = [...years.entries()].sort((a, b) => b[0] - a[0]).map(([y, n]) => ({ id: y, label: String(y), count: n }));
      }
      const list = this.yearCache.filter((y) => !search || y.label.includes(search));
      return { items: list.slice(offset, offset + limit), done: offset + limit >= list.length };
    }
    return { items: [], done: true };
  }

  async trackDetail(track) {
    if (!track?.itemId) return { ...track };
    const full = await this.call("music/tracks/get", { item_id: track.itemId, provider_instance_id_or_domain: track.provider });
    const d = { ...track, ...this._track(full) };
    d.lyrics = full.metadata?.lyrics || null;
    d.lrc = full.metadata?.lrc_lyrics || null;
    d.hasLyrics = !!(d.lyrics || d.lrc);
    d.bpm = Number(full.audio_metadata?.bpm) > 0 ? Math.round(full.audio_metadata.bpm) : null;   // Music Assistant's own audio analysis
    const map = [...(full.provider_mappings || [])].find((m) => m.available !== false) || (full.provider_mappings || [])[0];
    const fmt = map?.audio_format || {};
    d.format = fmt.content_type ? String(fmt.content_type).toUpperCase() : null;
    d.bitDepth = fmt.bit_depth || null;
    d.sampleRate = fmt.sample_rate || null;
    d.bitRate = fmt.bit_rate || null;
    const sources = await this.listSources();
    const inst = map?.provider_instance || full.provider;
    d.sourceName = sources.find((s) => s.id === inst)?.name || map?.provider_domain || inst || null;
    d.artistImage = null;
    const a = full.artists?.[0];
    if (a) {
      d.artistImage = this._img(a.metadata?.images || a.image, "thumb", 512);
      if (!d.artistImage && a.item_id) {
        try {
          const fa = await this.call("music/artists/get", { item_id: a.item_id, provider_instance_id_or_domain: a.provider });
          d.artistImage = this._img(fa?.metadata?.images, "thumb", 512);
        } catch { /* no artist image */ }
      }
    }
    if (d.image) d.image = d.image.replace(/size=\d+/, "size=1024");
    // Every cover Music Assistant has for the track and its album (front, back, alternatives):
    // the player crossfades through them. Only Music Assistant metadata, no external lookups.
    let albumImgs = full.album?.metadata?.images || full.album?.image || null;
    if (full.album?.item_id && !full.album?.metadata?.images) {
      try {
        const fa = await this.call("music/albums/get", { item_id: full.album.item_id, provider_instance_id_or_domain: full.album.provider });
        albumImgs = fa?.metadata?.images || albumImgs;
      } catch { /* album images stay as they are */ }
    }
    d.images = this._imgs([full.metadata?.images, albumImgs]);
    if (d.image && !d.images.length) d.images = [d.image];
    return d;
  }

  // ── editing (library metadata) ──
  // music/tracks/update (and albums/update) with overwrite:true and the full item as
  // fetched: without overwrite Music Assistant keeps the stored name and merges lists,
  // so a rename or a deleted cover would not stick. Needs a token with library-manage
  // rights. Changes live in Music Assistant's database, not in the music files; a
  // provider re-sync of a changed file may write the file's tags back over them.
  async _libItem(kind, itemId, provider) {
    const full = await this.call(`music/${kind}s/get`, { item_id: itemId, provider_instance_id_or_domain: provider });
    return full?.provider === "library" ? full : null;
  }

  _covers(images, scope) {
    return (images || []).filter((i) => i && (i.type == null || ["thumb", "back", "other"].includes(i.type)))
      .map((raw, n) => ({ id: `${scope}:${n}:${raw.provider}|${raw.path}`.slice(0, 200), url: this._img([raw], raw.type || "thumb", 300), raw }));
  }

  async editInfo(track) {
    if (!track?.itemId) return { ok: false, reason: "This track is not in the library." };
    const full = await this._libItem("track", track.itemId, track.provider);
    if (!full) return { ok: false, reason: "Only tracks in the Music Assistant library can be edited." };
    let album = null;
    if (full.album?.item_id && full.album.provider === "library") {
      try { album = await this._libItem("album", full.album.item_id, "library"); } catch { album = null; }
    }
    const md = full.metadata || {};
    return {
      ok: true, title: full.name || "", version: full.version || "", trackNumber: full.track_number || 0, discNumber: full.disc_number || 0,
      genres: Array.isArray(md.genres) ? md.genres : md.genres ? [...md.genres] : [], lyrics: md.lyrics || "", lrc: md.lrc_lyrics || "",
      hasAlbum: !!album, albumName: album?.name || full.album?.name || "",
      covers: { track: this._covers(md.images, "track"), album: album ? this._covers(album.metadata?.images, "album") : [] },
      file: this._fileRef(full),
    };
  }

  /** The MP3 behind a library track (filesystem provider, local or SMB) for the file backend, else null. */
  _fileRef(full) {
    const m = (full.provider_mappings || []).find((x) => /^filesystem/.test(x.provider_domain || "") && /\.mp3$/i.test(x.item_id || ""));
    return m ? { provider: m.provider_instance, path: m.item_id } : null;
  }

  /** Let Music Assistant re-read the track from its provider (after the file changed). */
  async refreshItem(track) {
    await this.call("music/refresh_item", { media_item: track.uri });
    this.waveCache?.delete(track.key);
  }

  /** Cover list → server image objects (new ones as remotely accessible URLs / data URLs). */
  _rawImages(list) {
    return list.map((c, i) => {
      const raw = c.raw ? { ...c.raw } : { type: "other", path: c.add, provider: "builtin", remotely_accessible: true };
      delete raw.proxy_id;
      if (i === 0) raw.type = "thumb";            // the first image is the main cover
      else if (raw.type === "thumb") raw.type = "other";
      return raw;
    });
  }

  async saveEdit(track, edit) {
    const full = await this._libItem("track", track.itemId, track.provider);
    if (!full) throw new Error("Only tracks in the Music Assistant library can be edited.");
    const md = full.metadata || (full.metadata = {});
    let touched = false;
    const set = (k, fn) => { if (k in edit) { fn(edit[k]); touched = true; } };
    set("title", (v) => { full.name = v; full.sort_name = null; });
    set("version", (v) => { full.version = v || ""; });
    set("trackNumber", (v) => { full.track_number = v || 0; });
    set("discNumber", (v) => { full.disc_number = v || 0; });
    set("genres", (v) => { md.genres = v; });
    set("lyrics", (v) => { md.lyrics = v || null; });
    set("lrc", (v) => { md.lrc_lyrics = v || null; });
    if (edit.covers?.track) { md.images = this._rawImages(edit.covers.track); touched = true; }
    if (touched) await this.call("music/tracks/update", { item_id: full.item_id, update: full, overwrite: true });
    if (edit.covers?.album && full.album?.item_id) {
      const album = await this._libItem("album", full.album.item_id, "library");
      if (album) {
        (album.metadata ||= {}).images = this._rawImages(edit.covers.album);
        await this.call("music/albums/update", { item_id: album.item_id, update: album, overwrite: true });
      }
    }
    this.waveCache?.delete(track.key);
  }

  /** Music Assistant's own RMS waveform (audio_analysis/wave_form, 1800 bins), when analysed. */
  async waveform(track) {
    if (!track?.itemId) return null;
    this.waveCache ||= new Map();
    if (this.waveCache.has(track.key)) return this.waveCache.get(track.key);
    let wave = null;
    try {
      wave = await this.call("audio_analysis/wave_form", { item_id: track.itemId, provider_instance_id_or_domain: track.provider });
    } catch { wave = null; }   // older server without the command, or not analysed yet
    const out = Array.isArray(wave) && wave.length > 10 ? Float32Array.from(wave) : null;
    if (this.waveCache.size > 30) this.waveCache.clear();
    this.waveCache.set(track.key, out);
    return out;
  }

  async tracksLike(track, by) {
    const cap = 200;
    if (by === "artist" && track.artists[0]?.itemId) {
      const a = track.artists[0];
      return ((await this.call("music/artists/artist_tracks", { item_id: a.itemId, provider_instance_id_or_domain: a.provider, limit: cap })) || []).map((t) => this._track(t));
    }
    if (by === "genre" && track.genre) {
      const g = ((await this.call("music/genres/library_items", { search: track.genre, limit: 10 })) || [])
        .find((x) => x.name.toLowerCase() === track.genre.toLowerCase());
      if (!g) return [];
      return ((await this.call("music/genres/tracks", { item_id: g.item_id, limit: cap })) || []).map((t) => this._track(t));
    }
    if (by === "year" && track.year) {
      const q = this._trackQuery({ search: "", filters: { year: [{ id: track.year, label: String(track.year) }] }, source: null });
      return (await q.page(0, cap)).items;
    }
    return [];
  }

  async setFavorite(track, favorite) {
    await this.call("music/favorites/set_item", { item: track.uri, favorite: favorite ? true : null });
  }

  async listPlaylists() {
    const list = (await this.call("music/playlists/library_items", { limit: 500, summary: true })) || [];
    return list.filter((p) => p.is_editable !== false).map((p) => ({ id: p.item_id, uri: p.uri, name: p.name }));
  }

  async addToPlaylist(playlistId, tracks) {
    await this.call("music/playlists/add_playlist_tracks", { db_playlist_id: playlistId, uris: tracks.map((t) => t.uri) });
  }

  async createPlaylist(name) {
    const p = await this.call("music/playlists/create_playlist", { name });
    this.queryCache.clear();
    return { id: p.item_id, uri: p.uri, name: p.name };
  }

  // ── players and queue ────────────────────────────────────────────────────
  async listPlayers() {
    const list = (await this.call("players/all", {})) || [];
    return list.filter((p) => !p.hide_in_ui && p.enabled !== false && !p.synced_to).map((p) => ({
      id: p.player_id,
      name: p.name || p.display_name,
      kind: p.device_info?.manufacturer || String(p.provider || "").split("--")[0],
      state: p.playback_state || p.state || "idle",
      available: p.available !== false,
      volume: p.volume_level ?? null,
    }));
  }

  async getQueue(playerId) {
    const q = await this.call("player_queues/get_active_queue", { player_id: playerId });
    return q ? this._queue(q) : null;
  }

  async queueItems(queueId, offset = 0, limit = 200) {
    const list = (await this.call("player_queues/items", { queue_id: queueId, limit, offset })) || [];
    return { items: list.map((qi) => this._queueItem(qi)), done: list.length < limit };
  }

  playTracks(queueId, tracks, option = "play") {
    return this.call("player_queues/play_media", { queue_id: queueId, media: tracks.map((t) => t.uri), option });
  }
  playPause(queueId) { return this.call("player_queues/play_pause", { queue_id: queueId }); }
  pause(queueId) { return this.call("player_queues/pause", { queue_id: queueId }); }

  async quizPool({ kind = "all", value = null, rated = null, size = 80 } = {}) {
    let list = [];
    if (kind === "rated") {
      list = (await this._trackQuery({ search: "", filters: {}, source: null, rated }).page(0, SCAN_CAP)).items;
    } else if (kind === "playlist") {
      const page = (await this.call("music/playlists/playlist_tracks", { item_id: value.ref.itemId, provider_instance_id_or_domain: value.ref.provider, limit: SCAN_PAGE, offset: 0 })) || [];
      list = page.map((t) => this._track(t));
    } else {
      // random order from the server where supported, else a random window of the library
      const base = { limit: SCAN_PAGE, summary: true };
      if (kind === "genre") base.genre = [value.ref?.itemId ?? value.id];
      const pages = kind === "decade" ? 3 : 1;
      for (let i = 0; i < pages; i++) {
        let page;
        try { page = await this.call("music/tracks/library_items", { ...base, offset: 0, order_by: "random" }); }
        catch {
          const total = (kind === "all" ? await this.countTracks() : null) || SCAN_PAGE;
          page = await this.call("music/tracks/library_items", { ...base, offset: Math.max(0, Math.floor(Math.random() * Math.max(1, total - SCAN_PAGE))) });
        }
        list.push(...(page || []).map((t) => this._track(t)));
        if (kind === "decade") list = list.filter((t) => t.year && Math.floor(t.year / 10) * 10 === Number(value));
        if (list.length >= size) break;
      }
    }
    const seen = new Set();
    return shuffled(list.filter((t) => t.duration >= 40 && !seen.has(t.key) && seen.add(t.key))).slice(0, size);
  }
  next(queueId) { return this.call("player_queues/next", { queue_id: queueId }); }
  previous(queueId) { return this.call("player_queues/previous", { queue_id: queueId }); }
  seek(queueId, seconds) { return this.call("player_queues/seek", { queue_id: queueId, position: Math.round(seconds) }); }
  playIndex(queueId, index) { return this.call("player_queues/play_index", { queue_id: queueId, index }); }
  setVolume(playerId, volume) { return this.call("players/cmd/volume_set", { player_id: playerId, volume_level: Math.round(volume) }); }
  setShuffle(queueId, on) { return this.call("player_queues/shuffle", { queue_id: queueId, shuffle_enabled: !!on }); }
  setRepeat(queueId, mode) { return this.call("player_queues/repeat", { queue_id: queueId, repeat_mode: mode }); }
  moveQueueItem(queueId, itemId, shift) { return this.call("player_queues/move_item", { queue_id: queueId, queue_item_id: itemId, pos_shift: shift }); }
  removeQueueItem(queueId, itemId) { return this.call("player_queues/delete_item", { queue_id: queueId, item_id_or_index: itemId }); }
  clearQueue(queueId) { return this.call("player_queues/clear", { queue_id: queueId }); }
  saveQueueAsPlaylist(queueId, name) { return this.call("player_queues/save_as_playlist", { queue_id: queueId, name }); }
}

// MockClient: the DataClient interface on an in-memory sample library, for
// development and screenshots without a Music Assistant server (?mock=1).
// Extra URL switches: &state=empty|loading|offline|nocover|noartist
// (nocover: the playing track has no cover but an artist image; noartist: neither).

import { DataClient, letterOf, shuffled } from "./client.js";
import { buildLibrary, lrcFor, PLAIN_LYRICS } from "./mock-library.js";

const LATENCY = 90;
const imgCache = new Map();

function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; }

/** Abstract cover art drawn on a canvas (same-origin data URL, so colour extraction works). */
function coverArt(seed, size = 512, kind = "cover") {
  const key = `${kind}:${seed}:${size}`;
  if (imgCache.has(key)) return imgCache.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const h = hash(seed);
  const hue1 = h % 360, hue2 = (hue1 + 40 + (h >> 8) % 140) % 360;
  const lg = g.createLinearGradient(0, 0, size, size);
  lg.addColorStop(0, `hsl(${hue1} 75% 55%)`);
  lg.addColorStop(1, `hsl(${hue2} 60% 22%)`);
  g.fillStyle = lg; g.fillRect(0, 0, size, size);
  if (kind === "artist") {
    const rg = g.createRadialGradient(size * 0.5, size * 0.42, size * 0.05, size * 0.5, size * 0.42, size * 0.5);
    rg.addColorStop(0, "rgba(255,255,255,.55)"); rg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
    g.fillStyle = "rgba(15,18,22,.55)";
    g.beginPath(); g.arc(size * 0.5, size * 0.4, size * 0.16, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(size * 0.5, size * 0.95, size * 0.32, size * 0.3, 0, 0, Math.PI * 2); g.fill();
  } else {
    const rg = g.createRadialGradient(size * 0.28, size * 0.22, 0, size * 0.28, size * 0.22, size * 0.6);
    rg.addColorStop(0, `hsla(${(hue1 + 30) % 360} 95% 75% / .9)`); rg.addColorStop(1, "hsla(0 0% 100% / 0)");
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
    g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = size / 160;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(size / 2, size / 2, size * (0.18 + i * 0.1 + ((h >> (i * 3)) % 5) / 100), 0, Math.PI * 2); g.stroke(); }
  }
  const url = c.toDataURL("image/png");
  imgCache.set(key, url);
  return url;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class MockClient extends DataClient {
  constructor({ state = "", latency = LATENCY } = {}) {
    super();
    this.latency = latency;   // ?latency=ms simulates a slow server
    this.mode = state;
    this.lib = buildLibrary({ empty: state === "empty" });
    this.byUri = new Map(this.lib.tracks.map((t) => [t.uri, t]));
    this.edits = new Map();   // uri → saved edits (kept for this page load only)
    this.players = [
      { id: "living", name: "Living room", kind: "Sonos", state: "idle", available: true, volume: 62 },
      { id: "kitchen", name: "Kitchen", kind: "AirPlay", state: "idle", available: true, volume: 35 },
      { id: "office", name: "Office", kind: "Chromecast", state: "idle", available: true, volume: 20 },
      { id: "garden", name: "Garden", kind: "Snapcast", state: "idle", available: false, volume: null },
    ];
    this.queues = {};
    for (const p of this.players) this.queues[p.id] = { items: [], index: null, state: "idle", elapsed: 0, shuffle: false, repeat: "off", seq: 0 };
    if (state !== "empty" && this.lib.nowPlaying) {
      const np = this.lib.nowPlaying;
      if (state === "nocover" || state === "noartist") {
        np.album.hasCover = false;
        if (state === "noartist") np.artist.hasImage = false;
      }
      const pick = [this.lib.tracks[3], np, this.lib.tracks.find((t) => t.title.startsWith("Marigold")) || this.lib.tracks[9], this.lib.tracks[17], ...this.lib.tracks.slice(40, 48)];
      const q = this.queues.living;
      q.items = pick.map((t) => this._qi(q, t));
      q.index = 1; q.state = "playing"; q.elapsed = 102; q.repeat = "all";
      this.players[0].state = "playing";
    }
    this.timer = null;
  }

  get serverLabel() { return "Mock library"; }

  _qi(q, t) { return { id: `qi${++q.seq}`, track: t }; }

  async _delay() {
    if (this.mode === "loading") await new Promise(() => {}); // never resolves: keeps the loading state
    await wait(this.latency);
  }

  async connect() {
    if (this.mode === "offline") {
      let attempt = 0;
      const tick = () => {
        attempt += 1;
        this.emit("status", { status: "connecting", attempt });
        setTimeout(() => this.emit("status", { status: "offline", attempt, retryIn: 8 }), 300);
      };
      this.emit("status", { status: "offline", attempt: 3, retryIn: 8 });
      this.retryNow = tick;
      return;
    }
    this.emit("status", { status: "connecting", attempt: 0 });
    if (this.mode === "loading") return;
    await wait(150);
    this.emit("status", { status: "online" });
    this.timer = setInterval(() => this._tick(), 1000);
  }

  disconnect() { clearInterval(this.timer); }

  _tick() {
    for (const [pid, q] of Object.entries(this.queues)) {
      if (q.state !== "playing" || q.index == null) continue;
      q.elapsed += 1;
      const cur = q.items[q.index];
      if (cur && q.elapsed >= cur.track.duration) { this._advance(pid, 1, true); continue; }
      this.emit("queue-time", { queueId: pid, elapsed: q.elapsed });
    }
  }

  _advance(pid, dir, auto = false) {
    const q = this.queues[pid];
    if (!q.items.length) return;
    let i = q.index ?? -1;
    if (auto && q.repeat === "one") i = q.index;
    else if (q.shuffle && dir > 0) i = Math.floor(Math.random() * q.items.length);
    else i += dir;
    if (i >= q.items.length) { if (q.repeat === "all") i = 0; else { q.state = "idle"; i = q.items.length - 1; } }
    if (i < 0) i = 0;
    q.index = i; q.elapsed = 0;
    this._emitQueue(pid);
  }

  _emitQueue(pid) {
    const p = this.players.find((x) => x.id === pid);
    if (p) p.state = this.queues[pid].state;
    this.emit("queue", this._queue(pid));
    this.emit("players", this.players.map((x) => ({ ...x })));
  }

  // ── normalizers ──
  _track(t) {
    const al = t.album, ar = t.artist;
    return {
      key: t.uri, uri: t.uri, itemId: t.id, provider: al.provider,
      title: t.title, artist: ar.name,
      artists: [{ name: ar.name, uri: ar.uri, itemId: ar.id, provider: "library", image: ar.hasImage ? coverArt(ar.name, 160, "artist") : null }],
      album: al.name, albumRef: { itemId: al.id, provider: "library", uri: al.uri },
      year: al.year, genre: al.genre, genres: [al.genre], duration: t.duration,
      image: al.hasCover ? coverArt(al.name, 160) : null,
      favorite: !!t.favorite, hasLyrics: !!t.lyrics,
    };
  }

  _queue(pid) {
    const q = this.queues[pid];
    const cur = q.index != null ? q.items[q.index] : null;
    return {
      id: pid, state: q.state, shuffle: q.shuffle, repeat: q.repeat, currentIndex: q.index,
      elapsed: q.elapsed, elapsedAt: Date.now(), total: q.items.length,
      current: cur ? { id: cur.id, index: q.index, track: this._track(cur.track) } : null,
    };
  }

  _filtered({ search = "", filters = {}, source = null, rated = null }) {
    const s = search.toLowerCase();
    const r = rated ? new Set(rated) : null;
    return this.lib.tracks.filter((t) => {
      if (r && !r.has(t.uri)) return false;
      if (source && t.album.provider !== source) return false;
      if (s && ![t.title, t.artist.name, t.album.name].some((v) => v.toLowerCase().includes(s))) return false;
      if (filters.artist?.length && !filters.artist.some((f) => f.id === t.artist.uri)) return false;
      if (filters.album?.length && !filters.album.some((f) => f.id === t.album.uri)) return false;
      if (filters.genre?.length && !filters.genre.some((f) => f.id === t.album.genre)) return false;
      if (filters.year?.length && !filters.year.some((f) => String(f.id) === String(t.album.year))) return false;
      return true;
    }).sort((a, b) => a.title.localeCompare(b.title));
  }

  // ── library ──
  async listSources() { await this._delay(); return [{ id: "filesystem", name: "Filesystem (NAS music share)" }, { id: "spotify", name: "Spotify" }]; }
  async countTracks() { await this._delay(); return this.lib.tracks.length; }

  async listGroups({ tab, search = "", filters = {}, source = null, rated = null, offset = 0, limit = 200 }) {
    await this._delay();
    const tracks = this._filtered({ search, filters, source, rated });
    const s = search.toLowerCase();
    let groups = [];
    if (tab === "tracks") {
      if (search) groups = [{ key: "results", kind: "results", id: "results", label: "Results", count: tracks.length }];
      else {
        const m = new Map();
        for (const t of tracks) m.set(letterOf(t.title), (m.get(letterOf(t.title)) || 0) + 1);
        groups = [...m.entries()].sort((a, b) => (a[0] === "#" ? -1 : b[0] === "#" ? 1 : a[0].localeCompare(b[0])))
          .map(([l, n]) => ({ key: `letter:${l}`, kind: "letter", id: l, label: l, count: n }));
      }
    } else if (tab === "artists") {
      groups = this.lib.artists.filter((a) => (!filters.artist?.length || filters.artist.some((f) => f.id === a.uri)) && (!s || a.name.toLowerCase().includes(s)))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((a) => ({ key: `artist:${a.uri}`, kind: "artist", id: a.uri, label: a.name, image: a.hasImage ? coverArt(a.name, 80, "artist") : null, count: tracks.filter((t) => t.artist === a).length }));
    } else if (tab === "albums") {
      groups = this.lib.albums.filter((a) => (!filters.album?.length || filters.album.some((f) => f.id === a.uri)) && (!s || a.name.toLowerCase().includes(s) || a.artist.name.toLowerCase().includes(s)))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((a) => ({ key: `album:${a.uri}`, kind: "album", id: a.uri, label: a.name, sub: `${a.artist.name} · ${a.year}`, image: a.hasCover ? coverArt(a.name, 80) : null, count: tracks.filter((t) => t.album === a).length }));
    } else if (tab === "genres") {
      groups = this.lib.genres.filter((g) => (!filters.genre?.length || filters.genre.some((f) => f.id === g)) && (!s || g.toLowerCase().includes(s)))
        .sort().map((g) => ({ key: `genre:${g}`, kind: "genre", id: g, label: g, count: tracks.filter((t) => t.album.genre === g).length }));
    } else if (tab === "playlists") {
      const r = rated ? new Set(rated) : null;
      groups = this.lib.playlists.filter((p) => !s || p.name.toLowerCase().includes(s))
        .map((p) => ({ key: `playlist:${p.uri}`, kind: "playlist", id: p.uri, label: p.name, count: r ? p.tracks.filter((t) => r.has(t.uri)).length : p.tracks.length }))
        .filter((g) => !r || g.count > 0);
    }
    if (tab !== "tracks" && tab !== "playlists") groups = groups.filter((g) => g.count > 0 || !tracks.length);
    return { items: groups.slice(offset, offset + limit), done: offset + limit >= groups.length };
  }

  async listGroupTracks({ group, search = "", filters = {}, source = null, rated = null, offset = 0, limit = 200 }) {
    await this._delay();
    let list;
    if (group.kind === "playlist") {
      list = this.lib.playlists.find((p) => p.uri === group.id)?.tracks || [];
      if (rated) list = list.filter((t) => rated.includes(t.uri));
    } else {
      list = this._filtered({ search, filters, source, rated });
      if (group.kind === "letter") list = list.filter((t) => letterOf(t.title) === group.id);
      else if (group.kind === "artist") list = list.filter((t) => t.artist.uri === group.id);
      else if (group.kind === "album") list = list.filter((t) => t.album.uri === group.id).sort((a, b) => a.trackNo - b.trackNo);
      else if (group.kind === "genre") list = list.filter((t) => t.album.genre === group.id);
    }
    return { items: list.slice(offset, offset + limit).map((t) => this._track(t)), done: offset + limit >= list.length };
  }

  async filterValues(kind, { search = "", offset = 0, limit = 50 } = {}) {
    await this._delay();
    const s = search.toLowerCase();
    let all = [];
    const count = (fn) => this.lib.tracks.filter(fn).length;
    if (kind === "artist") all = this.lib.artists.map((a) => ({ id: a.uri, label: a.name, count: count((t) => t.artist === a) }));
    if (kind === "album") all = this.lib.albums.map((a) => ({ id: a.uri, label: a.name, sub: a.artist.name, count: count((t) => t.album === a) }));
    if (kind === "genre") all = this.lib.genres.map((g) => ({ id: g, label: g, count: count((t) => t.album.genre === g) }));
    if (kind === "year") {
      const m = new Map();
      for (const t of this.lib.tracks) m.set(t.album.year, (m.get(t.album.year) || 0) + 1);
      all = [...m.entries()].sort((a, b) => b[0] - a[0]).map(([y, n]) => ({ id: y, label: String(y), count: n }));
    }
    if (kind !== "year") all.sort((a, b) => a.label.localeCompare(b.label));
    all = all.filter((v) => !s || v.label.toLowerCase().includes(s));
    return { items: all.slice(offset, offset + limit), done: offset + limit >= all.length };
  }

  async trackDetail(track) {
    await this._delay();
    const t = this.byUri.get(track.uri);
    if (!t) return { ...track };
    const d = this._track(t);
    d.image = t.album.hasCover ? coverArt(t.album.name, 1024) : null;
    // Some sample albums carry alternative covers (back, reissue) to show the crossfade.
    const extra = !t.album.hasCover ? 0 : t.album === this.lib.albums[0] ? 2 : Number(t.album.id.slice(2)) % 3 === 0 ? 1 : 0;
    d.images = d.image ? [d.image, ...Array.from({ length: extra }, (_, i) => coverArt(`${t.album.name} #${i + 2}`, 1024))] : [];
    d.artistImage = t.artist.hasImage ? coverArt(t.artist.name, 1024, "artist") : null;
    d.lrc = t.lyrics === "lrc" ? lrcFor(t.title) : null;
    d.lyrics = t.lyrics === "plain" ? PLAIN_LYRICS : null;
    d.bpm = hash(t.uri) % 3 === 0 ? 84 + (hash(t.title) % 70) : null;   // as if Music Assistant had analysed some tracks
    const e = this.edits.get(t.uri);
    if (e) {
      if ("title" in e) d.title = e.version ? `${e.title} (${e.version})` : e.title;
      if ("genres" in e) { d.genres = e.genres; d.genre = e.genres[0] || ""; }
      if ("lrc" in e) d.lrc = e.lrc || null;
      if ("lyrics" in e) d.lyrics = e.lyrics || null;
      d.hasLyrics = !!(d.lrc || d.lyrics);
      if (e.covers) {
        const list = [...(e.covers.track || []), ...(e.covers.album || [])].map((c) => c.add || c.url);
        d.images = list; d.image = list[0] || null;
      }
    }
    [d.format, d.bitDepth, d.sampleRate, d.bitRate] = t.format;
    d.sourceName = t.album.provider === "spotify" ? "Spotify" : "Filesystem (NAS music share)";
    return d;
  }

  // ── editing (in memory) ──
  async editInfo(track) {
    await this._delay();
    const t = this.byUri.get(track.uri);
    if (!t) return { ok: false, reason: "This track is not in the library." };
    const d = await this.trackDetail(track);
    const e = this.edits.get(t.uri) || {};
    const cov = (urls, scope) => urls.map((url, i) => ({ id: `${scope}:${i}`, url, raw: { url } }));
    const imgs = d.images || [];
    return {
      ok: true, title: e.title ?? t.title, version: e.version ?? "", trackNumber: e.trackNumber ?? (t.no || 1), discNumber: e.discNumber ?? 1,
      genres: e.genres ?? [t.album.genre], lyrics: d.lyrics || "", lrc: d.lrc || "", hasAlbum: true, albumName: t.album.name,
      covers: e.covers ? { track: e.covers.track || [], album: e.covers.album || [] } : { track: [], album: cov(imgs, "album") },
      file: hash(t.uri) % 5 === 4 ? null : { provider: "filesystem_local--mock", path: `${t.album.artist || "Artist"}/${t.album.name}/${String(t.no || 1).padStart(2, "0")} ${t.title}.mp3` },
    };
  }

  async refreshItem() { await this._delay(); }

  async saveEdit(track, edit) {
    await this._delay();
    const prev = this.edits.get(track.uri) || {};
    const next = { ...prev, ...edit };
    if (edit.covers) next.covers = { ...(prev.covers || (await this.editInfo(track)).covers), ...edit.covers };
    next.covers = next.covers && { track: (next.covers.track || []).map((c) => ({ ...c, url: c.add || c.url })), album: (next.covers.album || []).map((c) => ({ ...c, url: c.add || c.url })) };
    this.edits.set(track.uri, next);
    const t = this.byUri.get(track.uri);
    if (t && "title" in edit) t.title = edit.title;
  }

  /** A deterministic, song-shaped waveform (Music Assistant would send its analysis). */
  async waveform(track) {
    await this._delay();
    if (!track || hash(track.uri || "") % 4 === 3) return null;   // some tracks "not analysed": the player estimates
    const n = 1800, out = new Float32Array(n), r = hash(track.uri);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      const section = 0.45 + 0.35 * (Math.sin(x * Math.PI * 6 + (r % 7)) > 0.2 ? 1 : 0.4);
      const fade = Math.min(1, x * 25, (1 - x) * 18);
      const noise = 0.55 + 0.45 * Math.abs(Math.sin(i * 12.9898 + r) * 43758.5453 % 1);
      out[i] = Math.max(0.02, Math.min(1, section * fade * noise));
    }
    return out;
  }

  searchLyrics(title, artist) {
    return this._delay().then(() => ({
      usedFallback: false,
      results: [210, 214, 214.5, 215, 241].map((dur, i) => ({
        id: i + 1, title: title || "Sample", artist: artist || "Sample artist", album: i === 4 ? "Live at the Harbour" : "Low Tide Hymns", duration: dur,
        synced: i === 3 ? "" : lrcFor(title), plain: PLAIN_LYRICS, instrumental: false,
      })),
    }));
  }

  searchCovers(title) {
    return this._delay().then(() => Array.from({ length: 12 }, (_, i) => ({
      url: coverArt(`${title} search ${i}`, 600), thumb: coverArt(`${title} search ${i}`, 200), label: `${title || "Sample"} · Sample artist`, album: `Sample album ${i + 1}`,
    })));
  }

  async tracksLike(track, by) {
    await this._delay();
    const t = this.byUri.get(track.uri);
    if (!t) return [];
    const f = by === "artist" ? (x) => x.artist === t.artist : by === "genre" ? (x) => x.album.genre === t.album.genre : (x) => x.album.year === t.album.year;
    return this.lib.tracks.filter(f).slice(0, 200).map((x) => this._track(x));
  }

  async setFavorite(track, favorite) { await this._delay(); const t = this.byUri.get(track.uri); if (t) t.favorite = favorite; this.emit("favorite", { uri: track.uri }); }
  async listPlaylists() { await this._delay(); return this.lib.playlists.map((p) => ({ id: p.id, uri: p.uri, name: p.name, count: p.tracks.length })); }
  async addToPlaylist(id, tracks) {
    await this._delay();
    const p = this.lib.playlists.find((x) => x.id === id);
    if (p) for (const tr of tracks) { const t = this.byUri.get(tr.uri); if (t) p.tracks.push(t); }
  }
  async createPlaylist(name) {
    await this._delay();
    const id = `p${this.lib.playlists.length}`;
    const p = { id, uri: `library://playlist/${this.lib.playlists.length}`, name, tracks: [] };
    this.lib.playlists.push(p);
    return { id, uri: p.uri, name };
  }

  // ── players and queue ──
  async listPlayers() { await this._delay(); return this.players.map((p) => ({ ...p })); }
  async getQueue(playerId) { await this._delay(); return this.queues[playerId] ? this._queue(playerId) : null; }
  async queueItems(queueId, offset = 0, limit = 200) {
    await this._delay();
    const q = this.queues[queueId];
    return { items: q.items.slice(offset, offset + limit).map((it, i) => ({ id: it.id, index: offset + i, track: this._track(it.track) })), done: offset + limit >= q.items.length };
  }
  async playTracks(queueId, tracks, option = "play") {
    await this._delay();
    const q = this.queues[queueId];
    const items = tracks.map((t) => this._qi(q, this.byUri.get(t.uri))).filter((x) => x.track);
    if (option === "replace") { q.items = items; q.index = 0; q.elapsed = 0; q.state = "playing"; }
    else if (option === "add") q.items.push(...items);
    else {
      const at = q.index == null ? 0 : q.index + 1;
      q.items.splice(at, 0, ...items);
      if (option === "play") { q.index = at; q.elapsed = 0; q.state = "playing"; }
    }
    this._emitQueue(queueId);
    this.emit("queue-items", { queueId });
  }
  async pause(queueId) {
    await this._delay();
    const q = this.queues[queueId];
    if (q.state === "playing") { q.state = "paused"; this._emitQueue(queueId); }
  }
  async quizPool({ kind = "all", value = null, rated = null, size = 80 } = {}) {
    await this._delay();
    let list = this.lib.tracks;
    if (kind === "genre") list = list.filter((t) => t.album.genre === value.id);
    if (kind === "decade") list = list.filter((t) => Math.floor(t.album.year / 10) * 10 === Number(value));
    if (kind === "playlist") list = this.lib.playlists.find((p) => p.uri === value.id || p.id === value.id)?.tracks || [];
    if (kind === "rated") list = list.filter((t) => (rated || []).includes(t.uri));
    return shuffled(list.filter((t) => t.duration >= 40)).slice(0, size).map((t) => this._track(t));
  }
  async playPause(queueId) {
    await this._delay();
    const q = this.queues[queueId];
    if (q.index == null && q.items.length) q.index = 0;
    q.state = q.state === "playing" ? "paused" : q.items.length ? "playing" : "idle";
    this._emitQueue(queueId);
  }
  async next(queueId) { await this._delay(); this._advance(queueId, 1); }
  async previous(queueId) {
    await this._delay();
    const q = this.queues[queueId];
    if (q.elapsed > 5) { q.elapsed = 0; this._emitQueue(queueId); } else this._advance(queueId, -1);
  }
  async seek(queueId, seconds) { await this._delay(); this.queues[queueId].elapsed = Math.round(seconds); this._emitQueue(queueId); }
  async playIndex(queueId, index) { await this._delay(); const q = this.queues[queueId]; q.index = index; q.elapsed = 0; q.state = "playing"; this._emitQueue(queueId); }
  async setVolume(playerId, volume) { await this._delay(); const p = this.players.find((x) => x.id === playerId); if (p) p.volume = Math.round(volume); this.emit("players", this.players.map((x) => ({ ...x }))); }
  async setShuffle(queueId, on) { await this._delay(); this.queues[queueId].shuffle = on; this._emitQueue(queueId); }
  async setRepeat(queueId, mode) { await this._delay(); this.queues[queueId].repeat = mode; this._emitQueue(queueId); }
  async moveQueueItem(queueId, itemId, shift) {
    await this._delay();
    const q = this.queues[queueId];
    const from = q.items.findIndex((x) => x.id === itemId);
    if (from < 0) return;
    const to = Math.max(0, Math.min(q.items.length - 1, from + shift));
    const cur = q.items[q.index];
    const [it] = q.items.splice(from, 1);
    q.items.splice(to, 0, it);
    q.index = cur ? q.items.indexOf(cur) : q.index;
    this._emitQueue(queueId);
    this.emit("queue-items", { queueId });
  }
  async removeQueueItem(queueId, itemId) {
    await this._delay();
    const q = this.queues[queueId];
    const i = q.items.findIndex((x) => x.id === itemId);
    if (i < 0) return;
    q.items.splice(i, 1);
    if (q.index != null) { if (i < q.index) q.index -= 1; else if (i === q.index) { q.elapsed = 0; if (q.index >= q.items.length) q.index = q.items.length ? 0 : null; } }
    if (!q.items.length) { q.state = "idle"; q.index = null; }
    this._emitQueue(queueId);
    this.emit("queue-items", { queueId });
  }
  async clearQueue(queueId) {
    await this._delay();
    Object.assign(this.queues[queueId], { items: [], index: null, state: "idle", elapsed: 0 });
    this._emitQueue(queueId);
    this.emit("queue-items", { queueId });
  }
  async saveQueueAsPlaylist(queueId, name) {
    const p = await this.createPlaylist(name);
    await this.addToPlaylist(p.id, this.queues[queueId].items.map((x) => ({ uri: x.track.uri })));
  }
}

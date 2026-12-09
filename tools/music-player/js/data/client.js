// Data access interface. The UI only talks to an object with this shape; the real
// implementation (ma-client.js) and the MockClient (mock-client.js) both extend it.
//
// Normalized shapes used across the UI:
//   Track    { key, uri, itemId, provider, title, artist, artists:[{name, uri, itemId, provider, image}],
//              album, albumRef:{itemId, provider, uri}|null, year, genre, genres:[], duration,
//              image (url|null), favorite (bool), hasLyrics (bool|null = unknown) }
//   Detail   Track + { lyrics (string|null), lrc (string|null), artistImage (url|null),
//              format, bitDepth, sampleRate, bitRate, sourceName, bpm (Music Assistant analysis|null) }
//   EditInfo { ok, reason?, title, version, trackNumber, discNumber, genres:[],
//              hasAlbum, covers: { track: Cover[], album: Cover[] },
//              file: { provider, path } | null  (the MP3 behind it, for the file backend files.js) }
//   Cover    { id, url (for display), raw (server image object, kept as is) | null, add (url|data URL) }
//   Edit     { title?, version?, trackNumber?, discNumber?, genres?, lyrics?, lrc?,
//              covers?: { track?: Cover[], album?: Cover[] } }   (only changed keys)
//   Group    { key, kind:"letter"|"artist"|"album"|"genre"|"playlist"|"results", id, label,
//              sub, image, count (number|null), start (letter offset) }
//   Player   { id, name, kind, state:"playing"|"paused"|"idle", available, volume (0..100|null) }
//   Queue    { id, state, shuffle, repeat:"off"|"all"|"one", currentIndex, elapsed, elapsedAt (ms),
//              current: QueueItem|null, total }
//   QueueItem{ id, index, track: Track }
//   Page<T>  { items: T[], done: bool }
//
// Events (dispatched as CustomEvent, detail = payload):
//   "status"      { status: "connecting"|"online"|"offline"|"unconfigured"|"auth", attempt, retryIn, message }
//   "players"     Player[]
//   "queue"       Queue           (queue state or time changed)
//   "queue-items" { queueId }     (items changed: reload)
//   "library"     {}              (library changed: invalidate cached pages)

import { searchLyrics, searchCovers } from "./lookup.js";

export class DataClient extends EventTarget {
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  /** Open the connection (and keep reconnecting). */
  async connect() { throw new Error("not implemented"); }
  /** Close and stop reconnecting. */
  disconnect() {}
  /** Retry immediately (after a failure). */
  retryNow() {}
  /** Human readable server label for the header subtitle. */
  get serverLabel() { return ""; }

  // Library ---------------------------------------------------------------
  /** Library sources: [{ id, name }]. */
  async listSources() { return []; }
  /** Number of tracks in the library (for the subtitle), or null. */
  async countTracks() { return null; }
  /**
   * Top-level groups for a tab. opts: { tab, search, filters, source, offset, limit } → Page<Group>.
   * tab "tracks" returns letter groups (or one "results" group while searching/filtering).
   */
  async listGroups(opts) { throw new Error("not implemented"); }
  /** Tracks inside a group. opts: { group, search, filters, source, offset, limit } → Page<Track>. */
  async listGroupTracks(opts) { throw new Error("not implemented"); }
  /** Track count of a group when it is cheap to get, else null. */
  async groupCount(group, opts) { return group.count ?? null; }
  /** Values for a filter dropdown. kind: artist|album|genre|year. → Page<{ id, label, count? }> */
  async filterValues(kind, opts) { throw new Error("not implemented"); }
  /** Full details for the playing track (lyrics, format, artist image). */
  async trackDetail(track) { return { ...track }; }
  /** What can be edited for this track (EditInfo; ok:false with a reason when not). */
  async editInfo(track) { return { ok: false, reason: "Editing is not available." }; }
  /** Save an Edit for the track (library metadata, lyrics, covers). */
  async saveEdit(track, edit) { throw new Error("not implemented"); }
  /** Re-read the track from its provider (after the file backend changed the file). */
  async refreshItem(track) {}
  /** Waveform of the whole track: numbers 0..1 evenly over its length, or null. */
  async waveform(track) { return null; }
  /** Lyrics search (lrclib) and cover search (iTunes): see lookup.js. */
  searchLyrics(title, artist) { return searchLyrics(title, artist); }
  searchCovers(title, artist) { return searchCovers(title, artist); }
  /** Tracks for "create playlist from this track". by: artist|genre|year → Track[] (capped). */
  async tracksLike(track, by) { return []; }

  // Favorites and playlists -------------------------------------------------
  async setFavorite(track, favorite) {}
  /** Library playlists: [{ id, name, count }] */
  async listPlaylists() { return []; }
  async addToPlaylist(playlistId, tracks) {}
  async createPlaylist(name) { return { id: null, name }; }

  // Players and queue -------------------------------------------------------
  async listPlayers() { return []; }
  async getQueue(playerId) { return null; }
  /** → Page<QueueItem> */
  async queueItems(queueId, offset = 0, limit = 200) { return { items: [], done: true }; }
  /** option: "play" | "replace" | "next" | "add" */
  async playTracks(queueId, tracks, option = "play") {}
  async playPause(queueId) {}
  async pause(queueId) {}
  /**
   * Random tracks for the quiz. kind: all | genre | decade | playlist | rated;
   * value: a filter value ({ id, label, ref }) or a decade number; rated: track URIs.
   */
  async quizPool({ kind = "all", value = null, rated = null, size = 80 } = {}) { return []; }
  async next(queueId) {}
  async previous(queueId) {}
  async seek(queueId, seconds) {}
  async playIndex(queueId, index) {}
  async setVolume(playerId, volume) {}
  async setShuffle(queueId, on) {}
  async setRepeat(queueId, mode) {}
  /** Move a queue item by shift positions (negative = up). */
  async moveQueueItem(queueId, itemId, shift) {}
  async removeQueueItem(queueId, itemId) {}
  async clearQueue(queueId) {}
  async saveQueueAsPlaylist(queueId, name) {}
}

/** Format seconds as m:ss (or h:mm:ss). */
export function fmtTime(sec) {
  if (sec == null || !isFinite(sec)) return "–";
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** First letter bucket used for the Tracks tab ("#" for non A–Z). */
export function letterOf(name) {
  const c = (name || "").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0).toUpperCase();
  return c >= "A" && c <= "Z" ? c : "#";
}

/** Fisher–Yates shuffle (copy). */
export function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Application state: one plain object, changed only through set(); listeners get
// the set of changed keys. A few preferences persist per browser in localStorage.

const PERSIST = {
  tab: "mp-tab",
  columns: "mp-columns",
  playerId: "mp-player",
  source: "mp-source",
  queueTitle: "mp-queue-title",
  queueExpanded: "mp-queue-expanded",
  viz: "mp-viz",
  vizSource: "mp-viz-source",
  vizStyle: "mp-viz-style",
  karaoke: "mp-karaoke",
  kscore: "mp-kscore",
  fsQueue: "mp-fs-queue",
};

/** Filters with nothing selected (rating = star levels, kept in the player, not in Music Assistant). */
export const emptyFilters = () => ({ artist: [], album: [], genre: [], year: [], rating: [] });

export const DEFAULT_COLUMNS = { title: true, artist: true, album: true, genre: true, length: true, rating: false, year: false, lyrics: false };

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function createStore(initial = {}) {
  const state = {
    conn: { status: "connecting", attempt: 0, retryIn: 0 },
    lastOnline: null,
    trackCount: null,
    tab: load(PERSIST.tab, "tracks"),
    search: "",
    filters: emptyFilters(),
    columns: { ...DEFAULT_COLUMNS, ...load(PERSIST.columns, {}) },
    source: load(PERSIST.source, null),
    sources: [],
    players: [],
    playerId: load(PERSIST.playerId, null),
    queue: null,
    queueItems: [],
    queueTitle: load(PERSIST.queueTitle, null),   // null → translated "Playlist"
    queueExpanded: load(PERSIST.queueExpanded, false), // playlist uses the full card height
    user: null,              // { name, picture } from Home Assistant
    haStatus: "off",
    detail: null,            // full details of the current track
    playlists: [],
    overlay: null,           // lyrics|info|rate|playlist|output|source|columns|profile|filter:<kind>|add
    view: "list",            // phone: list | playback
    fullscreen: false,
    quizHide: false,         // a quiz clip is unanswered: hide title, cover and playlist
    viz: load(PERSIST.viz, false),               // fullscreen: beat visuals instead of the cover
    vizSource: load(PERSIST.vizSource, "sim"),   // sim | mic
    vizStyle: load(PERSIST.vizStyle, "rings"),   // rings | wave (scrolling waveform)
    karaoke: load(PERSIST.karaoke, true),         // karaoke line over the visuals
    kscore: load(PERSIST.kscore, false),          // karaoke: score the singing via microphone
    fsQueue: load(PERSIST.fsQueue, false),        // fullscreen: playlist panel on the right
    ...initial,
  };
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      const changed = new Set();
      for (const [k, v] of Object.entries(patch)) {
        if (state[k] !== v) { state[k] = v; changed.add(k); if (PERSIST[k]) save(PERSIST[k], v); }
      }
      if (changed.size) for (const fn of listeners) fn(changed, state);
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

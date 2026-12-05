// Application state: one plain object, changed only through set(); listeners get the set
// of changed keys. View preferences persist per browser in localStorage.

const PERSIST = {
  groupBy: "meals-group",   // category | cuisine | main | time
  units: "meals-units",     // metric | us (amounts and oven temperatures)
};

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function save(key, value) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export const emptyFilters = () => ({ query: "", favorites: false, maxTime: null, cuisines: [], tags: [], have: [], haveMode: "any" });

export function createStore(initial = {}) {
  const state = {
    status: "loading",       // loading | ready | empty | offline | auth | unconfigured | insecure | hadown
    error: null,
    save: "saved",           // saved | pending | saving | error | conflict
    saveError: null,
    conflicts: [],
    user: null,              // { name }
    book: null,
    rev: 0,
    route: { page: "list", id: null },  // list | recipe | edit | new
    filters: emptyFilters(),
    servings: {},            // recipe id → servings chosen in this session
    groupBy: load(PERSIST.groupBy, "category"),
    units: load(PERSIST.units, "metric"),
    canUndo: false, canRedo: false, undoLabel: "", redoLabel: "",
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

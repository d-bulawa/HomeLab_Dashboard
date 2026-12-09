// Application state: one plain object, changed only through set(); listeners get the
// set of changed keys. View preferences persist per browser in localStorage.

const PERSIST = {
  view: "fam-view",          // tree | list | stats
  scope: "fam-scope",        // family | other | all
  family: "fam-family",      // family name for scope "other"
  ext: "fam-ext",            // extension chips
  others: "fam-others",      // dim | hide
  focusId: "fam-focus",
  collapsed: "fam-collapsed", // people whose descendants are folded away in the tree
  collapsedUp: "fam-collapsed-up", // people whose ancestors (branches above) are folded away
  listGroup: "fam-listgroup", // gen | surname | family | born
  listLayout: "fam-listlayout", // cards | table
  bloodLine: "fam-bloodline",  // highlight the direct blood line in "My Family"
};

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function save(key, value) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function createStore(initial = {}) {
  const state = {
    status: "loading",       // loading | ready | empty | offline | auth | unconfigured | insecure
    error: null,
    save: "saved",           // saved | pending | saving | error | conflict
    saveError: null,
    conflicts: [],           // [{ key, mine, theirs }]
    user: null,              // { name, picture }
    tree: null,
    rev: 0,                  // bumps on every tree change
    selected: null,          // person id
    panel: false,            // detail panel open
    panelMode: "view",       // view | edit
    view: load(PERSIST.view, "tree"),
    scope: load(PERSIST.scope, "family"),
    ext: load(PERSIST.ext, []),
    family: load(PERSIST.family, ""),
    others: load(PERSIST.others, "dim"),
    focusId: load(PERSIST.focusId, null),
    collapsed: load(PERSIST.collapsed, []),
    collapsedUp: load(PERSIST.collapsedUp, []),
    listGroup: load(PERSIST.listGroup, "gen"),
    listLayout: load(PERSIST.listLayout, "cards"),
    bloodLine: load(PERSIST.bloodLine, false),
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

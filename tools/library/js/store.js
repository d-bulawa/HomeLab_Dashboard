// Tiny store: set(patch) notifies subscribers with the set of changed keys.
export function createStore(initial) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const changed = new Set(Object.keys(patch).filter((k) => state[k] !== patch[k]));
      if (!changed.size) return;
      state = { ...state, ...patch };
      for (const fn of subs) fn(changed, state);
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

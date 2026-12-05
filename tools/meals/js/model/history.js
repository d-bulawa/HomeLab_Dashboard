// Changes as entity patches (same approach as Mace Family). Every edit runs on a draft copy
// of the book; diff() turns before → after into whole-entity pairs
// ({ recipes: { id: [before, after] }, files: …, shopping: …, plan: … }) for undo/redo, the change log and the
// merge after a save conflict. Pure module.

const MAPS = ["recipes", "files", "shopping", "plan"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function diff(before, after) {
  const patch = {};
  for (const m of MAPS) {
    const ids = new Set([...Object.keys(before?.[m] || {}), ...Object.keys(after?.[m] || {})]);
    for (const id of ids) {
      const a = before?.[m]?.[id] ?? null, b = after?.[m]?.[id] ?? null;
      if (a !== b && !same(a, b)) (patch[m] ||= {})[id] = [a, b];
    }
  }
  return patch;
}

export const isEmpty = (patch) => !patch || !Object.keys(patch).length;

/** Apply a patch forward (dir = 1) or backward (dir = 0) to a book in place. */
export function applyPatch(book, patch, dir = 1) {
  for (const m of MAPS) for (const [id, pair] of Object.entries(patch[m] || {})) {
    const v = structuredClone(pair[dir === 1 ? 1 : 0]);
    book[m] ||= {};
    if (v == null) delete book[m][id]; else book[m][id] = v;
  }
  return book;
}

export function touched(patch) {
  const keys = [];
  for (const m of MAPS) for (const id of Object.keys(patch[m] || {})) keys.push(`${m}/${id}`);
  return keys;
}
function getEntity(book, key) { const [m, id] = key.split("/"); return book[m]?.[id] ?? null; }
export function setEntity(book, key, value) { const [m, id] = key.split("/"); book[m] ||= {}; if (value == null) delete book[m][id]; else book[m][id] = value; }

/**
 * Rebase local changes onto a newer server book. Recipes only we changed take our value,
 * recipes only they changed keep theirs, recipes both changed differently are conflicts
 * (theirs kept until the user picks).
 */
export function rebase(base, local, remote) {
  const mine = diff(base, local), theirs = diff(base, remote);
  const theirKeys = new Set(touched(theirs));
  const merged = structuredClone(remote);
  const conflicts = [];
  for (const key of touched(mine)) {
    const myVal = getEntity(local, key);
    if (theirKeys.has(key) && !same(getEntity(remote, key), myVal)) { conflicts.push({ key, mine: structuredClone(myVal), theirs: structuredClone(getEntity(remote, key)) }); continue; }
    setEntity(merged, key, structuredClone(myVal));
  }
  return { merged, conflicts };
}

/** Undo/redo stack of labelled patches for this session. */
export class UndoStack {
  constructor(limit = 200) { this.limit = limit; this.done = []; this.undone = []; }
  push(entry) { this.done.push(entry); if (this.done.length > this.limit) this.done.shift(); this.undone = []; }
  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
  peekUndo() { return this.done[this.done.length - 1] || null; }
  peekRedo() { return this.undone[this.undone.length - 1] || null; }
  undo() { const e = this.done.pop(); if (e) this.undone.push(e); return e || null; }
  redo() { const e = this.undone.pop(); if (e) this.done.push(e); return e || null; }
  clear() { this.done = []; this.undone = []; }
}

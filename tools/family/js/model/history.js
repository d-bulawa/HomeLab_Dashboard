// Changes as entity patches. Every edit runs on a draft copy of the tree; diff() turns
// "before → after" into a patch of whole entities ({ people: { id: [before, after] } … }).
// Patches drive undo/redo, the change log and the merge after a save conflict.

const MAPS = ["people", "unions", "files"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function diff(before, after) {
  const patch = {};
  for (const m of MAPS) {
    const ids = new Set([...Object.keys(before[m] || {}), ...Object.keys(after[m] || {})]);
    for (const id of ids) {
      const a = before[m]?.[id] ?? null, b = after[m]?.[id] ?? null;
      if (a === b) continue;
      if (!same(a, b)) (patch[m] ||= {})[id] = [a, b];
    }
  }
  if (!same(before.meta, after.meta)) patch.meta = [before.meta, after.meta];
  return patch;
}

export const isEmpty = (patch) => !patch || !Object.keys(patch).length;

/** Apply a patch forward (dir = 1) or backward (dir = 0) to a tree in place. */
export function applyPatch(tree, patch, dir = 1) {
  const pick = (pair) => structuredClone(pair[dir === 1 ? 1 : 0]);
  for (const m of MAPS) {
    for (const [id, pair] of Object.entries(patch[m] || {})) {
      const v = pick(pair);
      if (v == null) delete tree[m][id]; else tree[m][id] = v;
    }
  }
  if (patch.meta) tree.meta = pick(patch.meta);
  return tree;
}

/** Merge two patches made one after the other into one (first before, last after). */
export function compose(p1, p2) {
  const out = structuredClone(p1);
  for (const m of MAPS) {
    for (const [id, [, b]] of Object.entries(p2[m] || {})) {
      const prev = out[m]?.[id];
      (out[m] ||= {})[id] = [prev ? prev[0] : p2[m][id][0], b];
    }
  }
  if (p2.meta) out.meta = [out.meta ? out.meta[0] : p2.meta[0], p2.meta[1]];
  return out;
}

/** Entity keys touched by a patch: "people/p_1", "meta". */
export function touched(patch) {
  const keys = [];
  for (const m of MAPS) for (const id of Object.keys(patch[m] || {})) keys.push(`${m}/${id}`);
  if (patch.meta) keys.push("meta");
  return keys;
}

function getEntity(tree, key) {
  if (key === "meta") return tree.meta;
  const [m, id] = key.split("/");
  return tree[m]?.[id] ?? null;
}

/**
 * Rebase local changes onto a newer server tree.
 * base: the tree our changes started from; local: our current tree; remote: the server's.
 * Entities only we changed take our value; entities only they changed keep theirs;
 * entities both changed to different values are returned as conflicts (theirs kept for now).
 */
export function rebase(base, local, remote) {
  const mine = diff(base, local);
  const theirs = diff(base, remote);
  const theirKeys = new Set(touched(theirs));
  const merged = structuredClone(remote);
  const conflicts = [];
  for (const key of touched(mine)) {
    const myVal = getEntity(local, key);
    if (theirKeys.has(key) && !same(getEntity(remote, key), myVal)) {
      conflicts.push({ key, mine: structuredClone(myVal), theirs: structuredClone(getEntity(remote, key)) });
      continue;
    }
    setEntity(merged, key, structuredClone(myVal));
  }
  return { merged, conflicts };
}

export function setEntity(tree, key, value) {
  if (key === "meta") { tree.meta = value; return; }
  const [m, id] = key.split("/");
  if (value == null) delete tree[m][id]; else tree[m][id] = value;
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

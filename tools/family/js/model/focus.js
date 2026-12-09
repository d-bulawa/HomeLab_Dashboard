// Focus sets: "my family plus X". The core family of a person is the person, their
// partners (current and former), children (any kind), parents and siblings including
// half-siblings. Extensions add rings around it.

import { partnersOf, childrenOf, parentsOf, siblingsOf, stepParentsOf, genderOf, isFormerUnion } from "./model.js";

// Neutral relationship word → [female, male]. Used when the person's gender is known.
// "Word|f" / "Word|m": same in English, different in German (t() drops the "|x").
const GENDERED = {
  "Spouse": ["Wife", "Husband"],
  "Former Partner": ["Former Partner|f", "Former Partner|m"],
  "Former Spouse": ["Former Wife", "Former Husband"],
  "Partner": ["Partner|f", "Partner|m"],
  "Child": ["Daughter", "Son"],
  "Adopted Child": ["Adopted Daughter", "Adopted Son"],
  "Foster Child": ["Foster Daughter", "Foster Son"],
  "Stepchild": ["Stepdaughter", "Stepson"],
  "Parent": ["Mother", "Father"],
  "Adoptive Parent": ["Adoptive Mother", "Adoptive Father"],
  "Foster Parent": ["Foster Mother", "Foster Father"],
  "Step-Parent": ["Stepmother", "Stepfather"],
  "Sibling": ["Sister", "Brother"],
  "Half-Sibling": ["Half-Sister", "Half-Brother"],
  "Grandparent": ["Grandmother", "Grandfather"],
  "Great-Grandparent": ["Great-Grandmother", "Great-Grandfather"],
  "Grandchild": ["Granddaughter", "Grandson"],
  "Aunt or Uncle": ["Aunt", "Uncle"],
  "Cousin": ["Cousin|f", "Cousin|m"],
  "Niece or Nephew": ["Niece", "Nephew"],
  "Parent-in-Law": ["Mother-in-Law", "Father-in-Law"],
  "Sibling-in-Law": ["Sister-in-Law", "Brother-in-Law"],
};

/** The gendered word for a neutral relationship label, by the other person's gender. */
export function genderedLabel(label, person) {
  const g = genderOf(person);
  const pair = GENDERED[label];
  if (!pair || (g !== "female" && g !== "male")) return label;
  return pair[g === "female" ? 0 : 1];
}

export const EXTENSIONS = ["partnerFamily", "grandparents", "greatGrandparents", "cousins"];

function coreOf(ix, id, out) {
  out.add(id);
  for (const p of partnersOf(ix, id)) out.add(p.id);
  for (const c of childrenOf(ix, id)) out.add(c.id);
  for (const p of parentsOf(ix, id)) out.add(p.id);
  const sib = siblingsOf(ix, id);
  for (const s of [...sib.full, ...sib.half]) out.add(s);
  return out;
}

/**
 * People in focus around `id`. ext: Set/array of EXTENSIONS. Returns a Set of ids,
 * or null for "everyone".
 */
export function focusSet(ix, id, { scope = "family", ext = [], family = "" } = {}) {
  if (scope === "other") { const f = family ? familySet(ix, family) : null; return f?.size ? f : null; }
  if (scope === "all" || !id || !ix.tree.people[id]) return null;
  const e = new Set(ext);
  const out = coreOf(ix, id, new Set());
  const parents = parentsOf(ix, id).map((p) => p.id);
  if (e.has("partnerFamily")) {
    for (const pr of partnersOf(ix, id)) {
      for (const pp of parentsOf(ix, pr.id)) out.add(pp.id);
      for (const sp of stepParentsOf(ix, pr.id)) out.add(sp);
      const sib = siblingsOf(ix, pr.id);
      for (const s of [...sib.full, ...sib.half]) out.add(s);
    }
  }
  const grand = parents.flatMap((p) => parentsOf(ix, p).map((g) => g.id));
  if (e.has("grandparents") || e.has("greatGrandparents")) for (const g of grand) out.add(g);
  if (e.has("greatGrandparents")) for (const g of grand) for (const gg of parentsOf(ix, g)) out.add(gg.id);
  if (e.has("cousins")) {
    for (const p of parents) {
      const sib = siblingsOf(ix, p);
      for (const au of [...sib.full, ...sib.half]) {
        out.add(au);
        for (const pr of partnersOf(ix, au)) out.add(pr.id);
        for (const c of childrenOf(ix, au)) out.add(c.id);
      }
    }
  }
  return out;
}

const famKey = (s) => (s || "").trim();

/** Family names in the tree (surname or birth name), most members first: [{ name, count }]. */
export function familyNames(tree) {
  const n = new Map();
  for (const p of Object.values(tree.people)) {
    for (const k of new Set([famKey(p.surname), famKey(p.birthName)])) if (k) n.set(k, (n.get(k) || 0) + 1);
  }
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** A family by name: everyone whose surname or birth name it is (partners only if they carry it too). */
export function familySet(ix, name) {
  const out = new Set();
  for (const [id, p] of Object.entries(ix.tree.people)) if (famKey(p.surname) === name || famKey(p.birthName) === name) out.add(id);
  return out;
}

/** The family names of a person: surname and birth name (one entry when equal or missing). */
export const familyKeysOf = (p) => [...new Set([famKey(p.birthName), famKey(p.surname)].filter(Boolean))];

/** The relationship of `other` to `me` in a few words (gendered when known), for the tree, list and search. */
export function relationLabel(ix, me, other) {
  return genderedLabel(neutralRelation(ix, me, other), ix.tree.people[other]);
}

function neutralRelation(ix, me, other) {
  if (!me || !other) return "";
  if (me === other) return "Home Person";
  const is = (list) => list.some((x) => (x.id ?? x) === other);
  if (is(partnersOf(ix, me))) {
    const u = partnersOf(ix, me).find((x) => x.id === other).union;
    return u.kind === "divorced" ? "Former Spouse" : u.kind === "separated" ? "Former Partner" : u.kind === "married" ? "Spouse" : "Partner";
  }
  const ch = childrenOf(ix, me).find((c) => c.id === other);
  if (ch) return ch.rel === "biological" ? "Child" : ch.rel === "adopted" ? "Adopted Child" : ch.rel === "foster" ? "Foster Child" : "Stepchild";
  const par = parentsOf(ix, me).find((c) => c.id === other);
  if (par) return par.rel === "biological" ? "Parent" : par.rel === "adopted" ? "Adoptive Parent" : par.rel === "foster" ? "Foster Parent" : "Step-Parent";
  const sib = siblingsOf(ix, me);
  if (sib.full.includes(other)) return "Sibling";
  if (sib.half.includes(other)) return "Half-Sibling";
  if (stepParentsOf(ix, me).includes(other)) return "Step-Parent";
  const parents = parentsOf(ix, me).map((p) => p.id);
  if (parents.some((p) => parentsOf(ix, p).some((g) => g.id === other))) return "Grandparent";
  if (parents.some((p) => parentsOf(ix, p).some((g) => parentsOf(ix, g.id).some((gg) => gg.id === other)))) return "Great-Grandparent";
  if (childrenOf(ix, me).some((c) => childrenOf(ix, c.id).some((g) => g.id === other))) return "Grandchild";
  if (parents.some((p) => { const s = siblingsOf(ix, p); return [...s.full, ...s.half].includes(other); })) return "Aunt or Uncle";
  if (parents.some((p) => { const s = siblingsOf(ix, p); return [...s.full, ...s.half].some((au) => childrenOf(ix, au).some((c) => c.id === other)); })) return "Cousin";
  const sibs = [...sib.full, ...sib.half];
  if (sibs.some((s) => childrenOf(ix, s).some((c) => c.id === other))) return "Niece or Nephew";
  // in-laws only through a marriage that still stands (or a couple of unknown kind)
  const current = (id) => partnersOf(ix, id).filter((pr) => !isFormerUnion(pr.union) && pr.union.kind !== "partner");
  if (current(me).some((pr) => parentsOf(ix, pr.id).some((x) => x.id === other))) return "Parent-in-Law";
  if (current(me).some((pr) => { const s = siblingsOf(ix, pr.id); return [...s.full, ...s.half].includes(other); })) return "Sibling-in-Law";
  if (sibs.some((s) => current(s).some((x) => x.id === other))) return "Sibling-in-Law";
  return "";
}

/**
 * Folded branches: everyone below a collapsed person (children, their partners without own
 * parents, and so on) is hidden. The line from `keepId` (the home person) up to its
 * ancestors always stays, with everything below it. Returns { hidden: Set, count: Map }.
 */
export function collapsedHidden(ix, collapsed, keepId) {
  const hidden = new Set(), count = new Map();
  if (!collapsed?.length) return { hidden, count };
  const keep = new Set();
  const up = [keepId];
  while (up.length) { const x = up.pop(); if (!x || keep.has(x)) continue; keep.add(x); for (const p of parentsOf(ix, x)) up.push(p.id); }
  for (const c of collapsed) {
    if (!ix.tree.people[c] || hidden.has(c)) continue;
    const before = hidden.size;
    const stack = childrenOf(ix, c).map((x) => x.id);
    while (stack.length) {
      const x = stack.pop();
      if (hidden.has(x) || keep.has(x) || x === c) continue;
      hidden.add(x);
      for (const ch of childrenOf(ix, x)) stack.push(ch.id);
      for (const pr of partnersOf(ix, x)) {
        if (keep.has(pr.id) || pr.id === c || parentsOf(ix, pr.id).length) continue; // has a family of their own: stays
        stack.push(pr.id);
      }
    }
    count.set(c, hidden.size - before);
  }
  return { hidden, count };
}

/**
 * Folded ancestry: everything above a person whose upper branches are folded (`collapsedUp`):
 * the parents and all ancestors, with everyone who hangs only on them (siblings, aunts and
 * uncles, cousins, their partners). Whoever is still connected to the person without going
 * through the person's own parents stays (partner, children, the in-law family). If the fold
 * would hide `keepId` (the home person), it and its ancestors stay. Returns { hidden: Set, count: Map }.
 */
export function ancestryHidden(ix, collapsedUp, keepId) {
  const hidden = new Set(), count = new Map();
  if (!collapsedUp?.length) return { hidden, count };
  const homeLine = new Set();
  const up = [keepId];
  while (up.length) { const x = up.pop(); if (!x || homeLine.has(x)) continue; homeLine.add(x); for (const p of parentsOf(ix, x)) up.push(p.id); }
  const near = (x) => [...parentsOf(ix, x), ...childrenOf(ix, x), ...partnersOf(ix, x)].map((r) => r.id);
  // everyone reachable from the start ids, never using the link between c and its parents
  const reach = (start, c) => {
    const seen = new Set(), stack = [...start];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x) || x === c) continue;
      seen.add(x);
      for (const y of near(x)) stack.push(y);
    }
    return seen;
  };
  for (const c of collapsedUp) {
    if (!ix.tree.people[c] || hidden.has(c)) continue;
    const parents = parentsOf(ix, c).map((p) => p.id);
    if (!parents.length) continue;
    const own = reach([...childrenOf(ix, c), ...partnersOf(ix, c)].map((r) => r.id), c);
    const before = hidden.size;
    const above = [...reach(parents, c)].filter((x) => !own.has(x));
    const keep = above.includes(keepId) ? homeLine : new Set();
    for (const x of above) if (!keep.has(x)) hidden.add(x);
    count.set(c, hidden.size - before);
  }
  return { hidden, count };
}

/** Direct blood line of a person: the person, all ancestors and all descendants by birth
 *  (biological parent links only; no siblings, partners, step, adoptive or foster lines). */
export function bloodLine(ix, id) {
  const out = new Set();
  if (!id || !ix.tree.people[id]) return out;
  out.add(id);
  const walk = (start, next) => {
    let front = [start];
    while (front.length) {
      const n = [];
      for (const x of front) for (const r of next(x)) if (r.rel === "biological" && !out.has(r.id)) { out.add(r.id); n.push(r.id); }
      front = n;
    }
  };
  walk(id, (x) => parentsOf(ix, x));
  walk(id, (x) => childrenOf(ix, x));
  return out;
}

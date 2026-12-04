// Focus sets: "my family plus X". The core family of a person is the person, their
// partners (current and former), children (any kind), parents and siblings including
// half-siblings. Extensions add rings around it.

import { partnersOf, childrenOf, parentsOf, siblingsOf, stepParentsOf } from "./model.js";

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
export function focusSet(ix, id, { scope = "family", ext = [] } = {}) {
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

/** The relationship of `other` to `me` in a few words, for the list and search results. */
export function relationLabel(ix, me, other) {
  if (!me || !other) return "";
  if (me === other) return "Home person";
  const is = (list) => list.some((x) => (x.id ?? x) === other);
  if (is(partnersOf(ix, me))) {
    const u = partnersOf(ix, me).find((x) => x.id === other).union;
    return u.kind === "divorced" ? "Former partner" : u.kind === "married" ? "Spouse" : "Partner";
  }
  const ch = childrenOf(ix, me).find((c) => c.id === other);
  if (ch) return ch.rel === "biological" ? "Child" : ch.rel === "adopted" ? "Adopted child" : ch.rel === "foster" ? "Foster child" : "Stepchild";
  const par = parentsOf(ix, me).find((c) => c.id === other);
  if (par) return par.rel === "biological" ? "Parent" : par.rel === "adopted" ? "Adoptive parent" : par.rel === "foster" ? "Foster parent" : "Step-parent";
  const sib = siblingsOf(ix, me);
  if (sib.full.includes(other)) return "Sibling";
  if (sib.half.includes(other)) return "Half-sibling";
  if (stepParentsOf(ix, me).includes(other)) return "Step-parent";
  const parents = parentsOf(ix, me).map((p) => p.id);
  if (parents.some((p) => parentsOf(ix, p).some((g) => g.id === other))) return "Grandparent";
  if (parents.some((p) => parentsOf(ix, p).some((g) => parentsOf(ix, g.id).some((gg) => gg.id === other)))) return "Great-grandparent";
  if (childrenOf(ix, me).some((c) => childrenOf(ix, c.id).some((g) => g.id === other))) return "Grandchild";
  if (parents.some((p) => { const s = siblingsOf(ix, p); return [...s.full, ...s.half].includes(other); })) return "Aunt or uncle";
  if (parents.some((p) => { const s = siblingsOf(ix, p); return [...s.full, ...s.half].some((au) => childrenOf(ix, au).some((c) => c.id === other)); })) return "Cousin";
  const sibs = [...sib.full, ...sib.half];
  if (sibs.some((s) => childrenOf(ix, s).some((c) => c.id === other))) return "Niece or nephew";
  if (partnersOf(ix, me).some((pr) => parentsOf(ix, pr.id).some((x) => x.id === other))) return "Parent-in-law";
  if (partnersOf(ix, me).some((pr) => { const s = siblingsOf(ix, pr.id); return [...s.full, ...s.half].includes(other); })) return "Sibling-in-law";
  if (sibs.some((s) => partnersOf(ix, s).some((x) => x.id === other))) return "Sibling-in-law";
  return "";
}

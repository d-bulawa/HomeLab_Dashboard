// Family data model. One plain JSON document ("tree"):
//
// {
//   schema: 1,
//   meta:   { homeId, title },
//   people: { [id]: Person },
//   unions: { [id]: Union },     // partnership / parent-couple node: children hang here
//   files:  { [id]: FileMeta },  // attachments and photos stored by the backend
// }
//
// Person: { id, given, middle, surname, birthName, nickname, gender ("female" | "male" | "diverse" | ""),
//           birth: { date, place }, death: { date, place } | null, deceased,
//           occupation, residence, notes,
//           photo (file id, square crop), photoOriginal (file id, uncropped upload; only written by 0.16-0.19, cleared on a new photo),
//           photos: [file id], attachments: [file id],
//           tags: [], immichId, private, createdAt, updatedAt, updatedBy }
// Union:  { id, partners: [personId, personId | null], kind: "married" | "partner" | "divorced" | "separated" | "unknown",
//           start: date, end: date,
//           children: [{ id: personId, rel: { [parentId]: "biological" | "adopted" | "foster" | "step" } }] }
//         A union with one partner (second null) holds children whose other parent is unknown.
// FileMeta: { id, name, type, size, title, date, tag, uploadedAt }
//
// Functions named like verbs (addPerson, linkChild…) mutate the tree they get; callers
// work on a draft copy (see history.js), so undo and conflict handling stay simple.

import { translateText } from "./glossary.js";
import { sortKey, surelyBefore, yearsBetween, isDate, range, precision } from "./dates.js";

export const SCHEMA = 1;
export const UNION_KINDS = ["married", "partner", "divorced", "separated", "unknown"];
/** Couples that are no longer together: divorced (were married) or separated (were not). */
export const isFormerUnion = (u) => u?.kind === "divorced" || u?.kind === "separated";
export const CHILD_RELS = ["biological", "adopted", "foster", "step"];

export function emptyTree() {
  return { schema: SCHEMA, meta: { homeId: null }, people: {}, unions: {}, files: {} };
}

export function newId(prefix = "p") {
  const r = (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, "");
  return `${prefix}_${r.slice(0, 12)}`;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

export function blankPerson(fields = {}) {
  return {
    id: fields.id || newId("p"),
    given: "", middle: "", surname: "", birthName: "", nickname: "", gender: "",
    birth: { date: null, place: "" }, death: null, deceased: false,
    occupation: "", residence: "", notes: "",
    photo: null, photos: [], attachments: [], tags: [],
    immichId: null, private: false,
    ...fields,
  };
}

// ── index: fast lookups, rebuilt after every change (cheap for hundreds of people) ──

export function buildIndex(tree) {
  const asPartner = new Map();   // personId → [unionId]
  const asChild = new Map();     // personId → [unionId]
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const u of Object.values(tree.unions)) {
    for (const p of u.partners) if (p && tree.people[p]) push(asPartner, p, u.id);
    for (const c of u.children) if (tree.people[c.id]) push(asChild, c.id, u.id);
  }
  return { tree, asPartner, asChild };
}

const relOf = (child, parentId) => child.rel?.[parentId] || "biological";

/** Partners with the union that joins them, oldest union first. */
export function partnersOf(ix, pid) {
  const out = [];
  for (const uid of ix.asPartner.get(pid) || []) {
    const u = ix.tree.unions[uid];
    const other = u.partners.find((p) => p && p !== pid);
    if (other && ix.tree.people[other]) out.push({ id: other, union: u });
  }
  return out.sort((a, b) => (sortKey(a.union.start) ?? 9999) - (sortKey(b.union.start) ?? 9999));
}

/** Children of a person: { id, union, rel }. Sorted by birth. */
export function childrenOf(ix, pid) {
  const out = [];
  for (const uid of ix.asPartner.get(pid) || []) {
    const u = ix.tree.unions[uid];
    for (const c of u.children) if (ix.tree.people[c.id]) out.push({ id: c.id, union: u, rel: relOf(c, pid) });
  }
  return sortByBirth(ix.tree, out);
}

/** Parents: { id, union, rel }. */
export function parentsOf(ix, pid) {
  const out = [];
  for (const uid of ix.asChild.get(pid) || []) {
    const u = ix.tree.unions[uid];
    const c = u.children.find((x) => x.id === pid);
    for (const p of u.partners) if (p && ix.tree.people[p]) out.push({ id: p, union: u, rel: relOf(c, p) });
  }
  return out;
}

/** Unions this person is a child of. */
export const parentUnionsOf = (ix, pid) => (ix.asChild.get(pid) || []).map((id) => ix.tree.unions[id]);

/** Siblings: full share all known parents of one union, half share one parent. */
export function siblingsOf(ix, pid) {
  const full = new Set(), half = new Set();
  const myParents = new Set(parentsOf(ix, pid).map((p) => p.id));
  for (const u of parentUnionsOf(ix, pid)) for (const c of u.children) if (c.id !== pid && ix.tree.people[c.id]) full.add(c.id);
  for (const par of myParents) {
    for (const ch of childrenOf(ix, par)) {
      if (ch.id === pid || full.has(ch.id)) continue;
      half.add(ch.id);
    }
  }
  const tree = ix.tree;
  const s = (ids) => sortByBirth(tree, [...ids].map((id) => ({ id }))).map((x) => x.id);
  return { full: s(full), half: s(half) };
}

/** Step-parents: partners of a parent who are not themselves a parent. */
export function stepParentsOf(ix, pid) {
  const parents = new Set(parentsOf(ix, pid).map((p) => p.id));
  const out = new Set();
  for (const par of parents) for (const pr of partnersOf(ix, par)) if (!parents.has(pr.id)) out.add(pr.id);
  return [...out];
}

export function sortByBirth(tree, list) {
  return list.sort((a, b) => {
    const ka = sortKey(tree.people[a.id]?.birth?.date), kb = sortKey(tree.people[b.id]?.birth?.date);
    if (ka == null && kb == null) return displayName(tree.people[a.id]).localeCompare(displayName(tree.people[b.id]));
    if (ka == null) return 1;
    if (kb == null) return -1;
    return ka - kb;
  });
}

/** Twins and other multiple births: same parents and the same exact birth day. */
export function multipleBirthOf(ix, pid) {
  const me = ix.tree.people[pid];
  const d = me?.birth?.date;
  if (!d || d.q !== "exact" || precision(d.v) !== "day") return [];
  return siblingsOf(ix, pid).full.filter((id) => {
    const o = ix.tree.people[id].birth?.date;
    return o && o.q === "exact" && o.v === d.v;
  });
}

/** Is `a` an ancestor of `b` (or the same person)? Used to refuse cycles. */
export function isAncestor(ix, a, b) {
  const seen = new Set();
  const stack = [b];
  while (stack.length) {
    const x = stack.pop();
    if (x === a) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const p of parentsOf(ix, x)) stack.push(p.id);
  }
  return false;
}

/** Would making `parent` a parent of `child` create a cycle? */
export const wouldCycle = (ix, parent, child) => parent === child || isAncestor(ix, child, parent);

// ── names and labels ──

/** The name used in the tree, the list and messages: nickname (else first name) and surname. */
// People may have no name at all (only a photo or a few facts). They show a word in the
// current language; the UI sets it (setUnnamedLabel), the model itself has no texts.
let unnamedLabel = () => "?";
export function setUnnamedLabel(fn) { unnamedLabel = fn; }
export const hasName = (p) => !!(str(p?.nickname) || str(p?.given) || str(p?.middle) || str(p?.surname) || str(p?.birthName));

// Placeholders that older versions stored as the first name, in the language of the time.
const PLACEHOLDER_NAMES = ["Unknown", "Unbekannt"];
/**
 * Clears stored placeholder names so they show in the current language, and removes a child's
 * lone-parent link when the same parent already has the child together with a partner
 * (older versions could create both). Returns how many fixes.
 */
export function tidyNames(tree) {
  let n = 0;
  for (const u of Object.values(tree?.unions || {})) {
    if (u.partners.filter(Boolean).length !== 2) continue;
    for (const c of [...u.children]) n += dropCoveredLinks(tree, u, c.id);
  }
  for (const p of Object.values(tree?.people || {})) {
    if (PLACEHOLDER_NAMES.includes(str(p.given)) && !str(p.surname) && !str(p.middle) && !str(p.nickname) && !str(p.birthName)) { p.given = ""; n++; }
  }
  return n;
}

export function displayName(p) {
  if (!p) return "";
  const name = [str(p.nickname) || str(p.given), str(p.surname)].filter(Boolean).join(" ");
  return name || str(p.birthName) || unnamedLabel();
}
/** First, middle and surname, for the detail panel. */
export function fullName(p) {
  if (!p) return "";
  return [str(p.given), str(p.middle), str(p.surname)].filter(Boolean).join(" ") || displayName(p);
}
export function firstName(p) { return str(p?.nickname) || str(p?.given).split(/\s+/)[0] || displayName(p); }
export function initials(p) {
  const g = (str(p?.nickname) || str(p?.given))[0] || "", s = str(p?.surname)[0] || str(p?.birthName)[0] || "";
  return ((g + s) || (hasName(p) ? displayName(p).slice(0, 2) : "?")).toUpperCase();
}

export const GENDERS = ["female", "male", "diverse"];
const GENDER_WORDS = {
  female: ["female", "weiblich", "w", "f", "frau", "woman"],
  male: ["male", "männlich", "maennlich", "m", "mann", "man"],
  diverse: ["diverse", "divers", "d", "x", "non-binary", "nonbinary", "non binary", "nicht-binär", "nichtbinär"],
};
/** "female" | "male" | "diverse" | "" — also understands free text from older entries. */
export function genderOf(p) {
  const g = str(p?.gender).toLowerCase();
  if (!g) return "";
  for (const [k, words] of Object.entries(GENDER_WORDS)) if (words.includes(g)) return k;
  return "";
}
export const isDeceased = (p) => !!(p && (p.deceased || p.death?.date || p.death?.place));

export function searchText(p) {
  // free text also in its translation, so "teacher" finds "Lehrerin"
  const both = (v, kind) => (v ? [v, translateText(v, "en", kind), translateText(v, "de", kind, p.gender)] : []);
  return [p.given, p.middle, p.surname, p.birthName, p.nickname, ...both(p.birth?.place, "place"), ...both(p.residence, "place"), ...both(p.occupation, "occupation"), ...(p.tags || [])]
    .filter(Boolean).join(" ").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// ── mutations (on a draft) ──

const now = () => new Date().toISOString();

export function addPerson(tree, fields = {}) {
  const p = blankPerson(fields);
  p.createdAt = p.updatedAt = now();
  tree.people[p.id] = p;
  if (!tree.meta.homeId) tree.meta.homeId = p.id;
  return p;
}

export function updatePerson(tree, id, patch) {
  const p = tree.people[id];
  if (!p) return null;
  Object.assign(p, patch, { updatedAt: now() });
  delete p.contact; // contact details are no longer kept
  return p;
}

/** Remove a person and every link to them. Empty unions disappear. */
export function deletePerson(tree, id) {
  if (!tree.people[id]) return;
  delete tree.people[id];
  for (const u of Object.values(tree.unions)) {
    u.partners = u.partners.map((p) => (p === id ? null : p));
    u.children = u.children.filter((c) => c.id !== id);
    for (const c of u.children) if (c.rel) delete c.rel[id];
    if (!u.partners.some(Boolean) && !u.children.length) delete tree.unions[u.id];
    else if (!u.partners.some(Boolean)) u.kind = "unknown";
  }
  if (tree.meta.homeId === id) tree.meta.homeId = Object.keys(tree.people)[0] || null;
}

export function addUnion(tree, a, b = null, fields = {}) {
  const u = { id: newId("u"), partners: [a || null, b || null], kind: b ? "married" : "unknown", start: null, end: null, children: [], ...fields };
  tree.unions[u.id] = u;
  return u;
}

/** The union of exactly these two partners (order-free), or of `a` alone. */
export function findUnion(tree, a, b = null) {
  return Object.values(tree.unions).find((u) => {
    const ps = u.partners.filter(Boolean);
    if (!b) return ps.length === 1 && ps[0] === a;
    return ps.length === 2 && ps.includes(a) && ps.includes(b);
  }) || null;
}

/** Union for partners a (+ b), created when missing. */
export function ensureUnion(tree, a, b = null) {
  return findUnion(tree, a, b) || addUnion(tree, a, b);
}

export function linkChild(tree, unionId, childId, rel = {}) {
  const u = tree.unions[unionId];
  if (!u || u.children.some((c) => c.id === childId)) return;
  const entry = { id: childId };
  const r = Object.fromEntries(Object.entries(rel).filter(([, v]) => v && v !== "biological"));
  if (Object.keys(r).length) entry.rel = r;
  u.children.push(entry);
  dropCoveredLinks(tree, u, childId);
}

/** The child is now in couple `u`: a lone-parent entry of one of the two for it is redundant. */
function dropCoveredLinks(tree, u, childId) {
  const ps = u.partners.filter(Boolean);
  if (ps.length < 2) return 0;
  let n = 0;
  for (const o of Object.values(tree.unions)) {
    if (o === u || !o.children.some((c) => c.id === childId)) continue;
    const ops = o.partners.filter(Boolean);
    if (ops.length !== 1 || !ps.includes(ops[0])) continue;
    o.children = o.children.filter((c) => c.id !== childId);
    if (!o.children.length) delete tree.unions[o.id];
    n++;
  }
  return n;
}

export function unlinkChild(tree, unionId, childId) {
  const u = tree.unions[unionId];
  if (!u) return;
  u.children = u.children.filter((c) => c.id !== childId);
  if (!u.children.length && u.partners.filter(Boolean).length < 2) delete tree.unions[unionId];
}

export function setChildRel(tree, unionId, childId, parentId, rel) {
  const c = tree.unions[unionId]?.children.find((x) => x.id === childId);
  if (!c) return;
  c.rel = { ...(c.rel || {}) };
  if (!rel || rel === "biological") delete c.rel[parentId]; else c.rel[parentId] = rel;
  if (!Object.keys(c.rel).length) delete c.rel;
}

/** Remove a partnership. Children stay with the remaining partner(s) through single-parent unions. */
export function removeUnion(tree, unionId) {
  const u = tree.unions[unionId];
  if (!u) return;
  delete tree.unions[unionId];
  if (!u.children.length) return;
  for (const p of u.partners.filter(Boolean)) {
    const single = ensureUnion(tree, p);
    for (const c of u.children) linkChild(tree, single.id, c.id, c.rel?.[p] ? { [p]: c.rel[p] } : {});
  }
}

/**
 * Give `childId` a new parent. If the child already has a single-parent union, the new
 * parent joins it as the second partner; otherwise the child gets a new single-parent union.
 */
export function addParent(tree, childId, parentId, rel = "biological") {
  const ix = buildIndex(tree);
  if (wouldCycle(ix, parentId, childId)) throw new Error("cycle");
  const single = parentUnionsOf(ix, childId).find((u) => u.partners.filter(Boolean).length === 1);
  if (single) {
    const other = single.partners.find(Boolean);
    if (other === parentId) return single;
    const existing = findUnion(tree, other, parentId);
    if (existing) {
      // move the child into the couple's union
      single.children = single.children.filter((c) => c.id !== childId);
      if (!single.children.length) delete tree.unions[single.id];
      linkChild(tree, existing.id, childId, rel !== "biological" ? { [parentId]: rel } : {});
      return existing;
    }
    if (single.children.length === 1) {
      single.partners = [other, parentId];
      if (single.kind === "unknown") single.kind = "partner";
      setChildRel(tree, single.id, childId, parentId, rel);
      return single;
    }
    single.children = single.children.filter((c) => c.id !== childId);
    const u = ensureUnion(tree, other, parentId);
    linkChild(tree, u.id, childId, rel !== "biological" ? { [parentId]: rel } : {});
    return u;
  }
  const u = ensureUnion(tree, parentId);
  linkChild(tree, u.id, childId, rel !== "biological" ? { [parentId]: rel } : {});
  return u;
}

// ── plausibility hints (never block saving) ──

/**
 * Hints for one person. Each: { code, vars } where code is an English message with {placeholders}.
 */
export function anomaliesOf(ix, pid) {
  const tree = ix.tree;
  const p = tree.people[pid];
  if (!p) return [];
  const out = [];
  const name = (id) => displayName(tree.people[id]);
  const b = p.birth?.date, d = p.death?.date;
  if (isDate(b) && isDate(d) && surelyBefore(d, b)) out.push({ code: "{name} died before being born.", vars: { name: name(pid) } });
  for (const par of parentsOf(ix, pid)) {
    if (par.rel !== "biological") continue;
    const pb = tree.people[par.id].birth?.date, pd = tree.people[par.id].death?.date;
    if (isDate(b) && isDate(pb)) {
      if (surelyBefore(b, pb) || sortKey(b) === sortKey(pb)) out.push({ code: "{name} is older than their parent {parent}.", vars: { name: name(pid), parent: name(par.id) } });
      else {
        const gap = yearsBetween(pb, b);
        const rb = range(b), rpb = range(pb);
        if (gap != null && rb && rpb && rb[1] - rpb[0] < 12) out.push({ code: "{parent} would have been younger than 12 when {name} was born.", vars: { name: name(pid), parent: name(par.id) } });
      }
    }
    // A child can be born up to about 10 months after the father died.
    if (isDate(b) && isDate(pd)) {
      const rpd = range(pd), rb = range(b);
      if (rpd && rb && rb[0] > rpd[1] + 0.85) out.push({ code: "{name} was born after their parent {parent} died.", vars: { name: name(pid), parent: name(par.id) } });
    }
  }
  for (const ch of childrenOf(ix, pid)) {
    if (ch.rel !== "biological") continue;
    const cb = tree.people[ch.id].birth?.date;
    if (isDate(b) && isDate(cb) && (surelyBefore(cb, b) || sortKey(cb) === sortKey(b))) out.push({ code: "Their child {name} is older than {parent}.", vars: { name: name(ch.id), parent: name(pid) } });
  }
  for (const pr of partnersOf(ix, pid)) {
    const s = pr.union.start;
    if (isDate(s) && isDate(b) && surelyBefore(s, b)) out.push({ code: "The partnership with {name} starts before {parent} was born.", vars: { name: name(pr.id), parent: name(pid) } });
    if (isDate(s) && isDate(pr.union.end) && surelyBefore(pr.union.end, s)) out.push({ code: "The partnership with {name} ends before it starts.", vars: { name: name(pr.id) } });
  }
  return out;
}

// ── import validation ──

/** Check a tree read from a file or the server. Returns a cleaned copy or throws with a reason. */
export function validateTree(input) {
  if (!input || typeof input !== "object") throw new Error("Not a family tree file");
  if (input.schema !== SCHEMA) throw new Error("Unknown file version");
  const t = emptyTree();
  t.meta = { ...t.meta, ...(input.meta && typeof input.meta === "object" ? input.meta : {}) };
  for (const [id, p] of Object.entries(input.people || {})) {
    if (!p || typeof p !== "object" || p.id !== id) throw new Error("Broken person entry");
    t.people[id] = blankPerson({ ...p, id });
    delete t.people[id].contact;
  }
  for (const [id, u] of Object.entries(input.unions || {})) {
    if (!u || u.id !== id || !Array.isArray(u.partners) || !Array.isArray(u.children)) throw new Error("Broken relationship entry");
    t.unions[id] = {
      id, kind: UNION_KINDS.includes(u.kind) ? u.kind : "unknown", start: u.start || null, end: u.end || null,
      partners: [u.partners[0] && t.people[u.partners[0]] ? u.partners[0] : null, u.partners[1] && t.people[u.partners[1]] ? u.partners[1] : null],
      children: u.children.filter((c) => c && t.people[c.id]).map((c) => (c.rel ? { id: c.id, rel: { ...c.rel } } : { id: c.id })),
    };
  }
  for (const [id, f] of Object.entries(input.files || {})) if (f && f.id === id) t.files[id] = { ...f };
  if (t.meta.homeId && !t.people[t.meta.homeId]) t.meta.homeId = Object.keys(t.people)[0] || null;
  // refuse cycles
  const ix = buildIndex(t);
  for (const id of Object.keys(t.people)) for (const par of parentsOf(ix, id)) if (isAncestor(ix, id, par.id)) throw new Error("The file contains a cycle");
  return t;
}

/** A copy without private people (and their files), for exports. */
export function withoutPrivate(tree) {
  const t = structuredClone(tree);
  for (const p of Object.values(tree.people)) if (p.private) deletePerson(t, p.id);
  const used = new Set();
  for (const p of Object.values(t.people)) {
    if (p.photo) used.add(p.photo);
    if (p.photoOriginal) used.add(p.photoOriginal);
    for (const f of [...(p.photos || []), ...(p.attachments || [])]) used.add(f);
  }
  for (const id of Object.keys(t.files)) if (!used.has(id)) delete t.files[id];
  return t;
}

/** All file ids a person refers to. */
export function filesOf(p) {
  return [...new Set([p.photo, p.photoOriginal, ...(p.photos || []), ...(p.attachments || [])].filter(Boolean))];
}

// Degree of kinship of one person to another, as a short localized phrase ("second cousin
// once removed", "Großtante", "Ehemann von Anna (Cousine)"). Used by the hover tooltip on the
// person cards. Close relations come from relationLabel (focus.js); this adds the general
// case: blood relatives through the nearest common ancestor, relatives by marriage and
// step-siblings. The words are built here (not in the i18n dictionary) because the degrees
// combine freely.

import { parentsOf, partnersOf, genderOf, displayName, multipleBirthOf, isFormerUnion } from "./model.js";
import { relationLabel } from "./focus.js";
import { t, getLang, titleCase } from "../i18n.js";

// per index, so that drawing many cards does not walk the same lines again
const cache = new WeakMap();

/** Ancestors by birth or adoption (not step or foster): id → generations up. No depth limit. */
function ancestors(ix, id) {
  let byId = cache.get(ix);
  if (!byId) cache.set(ix, (byId = new Map()));
  if (byId.has(id)) return byId.get(id);
  const out = new Map([[id, 0]]);
  byId.set(id, out);
  let front = [id];
  for (let d = 1; front.length; d++) {
    const next = [];
    for (const x of front) for (const p of parentsOf(ix, x)) {
      if (p.rel !== "biological" && p.rel !== "adopted") continue;
      if (out.has(p.id)) continue;
      out.set(p.id, d); next.push(p.id);
    }
    front = next;
  }
  return out;
}

/** Nearest common ancestor: { up, down } = generations from `me` up and from there down to `other`. */
export function bloodDistance(ix, me, other) {
  const a = ancestors(ix, me), b = ancestors(ix, other);
  let best = null;
  for (const [id, up] of a) {
    const down = b.get(id);
    if (down == null) continue;
    if (!best || up + down < best.up + best.down || (up + down === best.up + best.down && up < best.up)) best = { up, down, via: id };
  }
  return best;
}

// gendered word: [female, male, neutral]
const pick = (gender, f, m, n) => (gender === "female" ? f : gender === "male" ? m : n);

const EN_ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
const EN_TIMES = ["", "once", "twice", "three times", "four times", "five times", "six times"];

/** The blood relation as a phrase for generations up (from me) and down (to the other person). */
export function bloodWord(up, down, gender, lang = getLang()) {
  const w = bloodWordRaw(up, down, gender, lang);
  return lang === "de" ? w : titleCase(w);
}
function bloodWordRaw(up, down, gender, lang) {
  const de = lang === "de";
  const greats = (n) => (de ? "Ur".repeat(n) : "great-".repeat(n));
  const deCap = (prefix, word) => { if (!prefix) return word; const w = (prefix + word).toLowerCase(); return w[0].toUpperCase() + w.slice(1); };
  if (up === 0 && down === 0) return "";
  if (up === 0) {
    // descendant
    if (down === 1) return de ? pick(gender, "Tochter", "Sohn", "Kind") : pick(gender, "Daughter", "Son", "Child");
    if (de) return deCap(greats(down - 2), pick(gender, "Enkelin", "Enkel", "Enkelkind"));
    const w = pick(gender, "granddaughter", "grandson", "grandchild");
    const s = greats(down - 2) + w;
    return s[0].toUpperCase() + s.slice(1);
  }
  if (down === 0) {
    if (up === 1) return de ? pick(gender, "Mutter", "Vater", "Elternteil") : pick(gender, "Mother", "Father", "Parent");
    if (de) return deCap(greats(up - 2), pick(gender, "Großmutter", "Großvater", "Großelternteil"));
    const s = greats(up - 2) + pick(gender, "grandmother", "grandfather", "grandparent");
    return s[0].toUpperCase() + s.slice(1);
  }
  if (up === 1 && down === 1) return de ? pick(gender, "Schwester", "Bruder", "Geschwister") : pick(gender, "Sister", "Brother", "Sibling");
  if (up === 1) {
    // the other person descends from my sibling
    const n = down - 2; // 0 niece, 1 grand-niece, 2 great-grand-niece
    if (de) return deCap(n ? greats(n - 1) + "Groß" : "", pick(gender, "Nichte", "Neffe", "Nichte oder Neffe"));
    const w = pick(gender, "niece", "nephew", "niece or nephew");
    const s = (n ? greats(n - 1) + "grand-" : "") + w;
    return s[0].toUpperCase() + s.slice(1);
  }
  if (down === 1) {
    // a sibling of my ancestor
    const n = up - 2; // 0 aunt, 1 great-aunt, 2 great-great-aunt
    if (de) return deCap(n ? greats(n - 1) + "Groß" : "", pick(gender, "Tante", "Onkel", "Tante oder Onkel"));
    const s = greats(n) + pick(gender, "aunt", "uncle", "aunt or uncle");
    return s[0].toUpperCase() + s.slice(1);
  }
  // cousins
  const degree = Math.min(up, down) - 1, removed = Math.abs(up - down);
  if (de) {
    const base = pick(gender, "Cousine", "Cousin", "Cousin oder Cousine");
    const head = degree === 1 ? base : `${base} ${degree}. Grades`;
    return removed ? `${head}, ${removed === 1 ? "1 Generation" : `${removed} Generationen`} versetzt` : head;
  }
  const ord = EN_ORD[degree] || `${degree}th`;
  const times = EN_TIMES[removed] || `${removed} times`;
  const s = `${ord} cousin${removed ? ` ${times} removed` : ""}`;
  return s[0].toUpperCase() + s.slice(1);
}

function bloodOf(ix, me, other) {
  const d = bloodDistance(ix, me, other);
  if (!d || (d.up === 0 && d.down === 0)) return "";
  return bloodWord(d.up, d.down, genderOf(ix.tree.people[other]));
}

/** Kinship of `other` seen from `me`, localized; "" when none is known. */
export function kinship(ix, me, other) {
  if (!me || !other || !ix.tree.people[me] || !ix.tree.people[other]) return "";
  if (me === other) return t("Home Person");
  const de = getLang() === "de";
  const gender = genderOf(ix.tree.people[other]);
  const close = relationLabel(ix, me, other);
  if (close && close !== "Cousin" && close !== "Aunt or Uncle" && close !== "Niece or Nephew") return t(close);
  const blood = bloodOf(ix, me, other);
  if (blood) return blood;

  // In-law words only through a marriage that still stands (or a couple of unknown kind);
  // otherwise "partner of", "former husband of" ...
  const inLaw = (u) => u.kind === "married" || u.kind === "unknown";
  const roleWord = (u) => {
    if (u.kind === "divorced") return de ? pick(gender, "Ex-Frau", "Ex-Mann", "Ex-Ehepartner") : pick(gender, "Former Wife", "Former Husband", "Former Spouse");
    if (u.kind === "separated") return de ? pick(gender, "Ex-Partnerin", "Ex-Partner", "Ex-Partner") : "Former Partner";
    if (u.kind === "partner") return de ? pick(gender, "Partnerin", "Partner", "Partner") : "Partner";
    return de ? pick(gender, "Ehefrau", "Ehemann", "Partner") : pick(gender, "Wife", "Husband", "Partner");
  };
  const currentFirst = (list) => [...list].sort((x, y) => isFormerUnion(x.union) - isFormerUnion(y.union));

  // partner of one of my blood relatives
  for (const pr of currentFirst(partnersOf(ix, other))) {
    const d = bloodDistance(ix, me, pr.id);
    if (!d || (d.up === 0 && d.down === 0)) continue;
    const rel = bloodWord(d.up, d.down, genderOf(ix.tree.people[pr.id]));
    if (inLaw(pr.union)) {
      if (d.up === 0 && d.down === 1) return de ? pick(gender, "Schwiegertochter", "Schwiegersohn", "Schwiegerkind") : pick(gender, "Daughter-in-Law", "Son-in-Law", "Child-in-Law");
      if (d.up === 1 && d.down === 1) return de ? pick(gender, "Schwägerin", "Schwager", "Schwager oder Schwägerin") : pick(gender, "Sister-in-Law", "Brother-in-Law", "Sibling-in-Law");
      if (d.down === 1 && d.up >= 2) {
        const w = bloodWord(d.up, d.down, gender);
        return de ? `${w} (angeheiratet)` : `${w} by Marriage`;
      }
    }
    const who = displayName(ix.tree.people[pr.id]);
    const of = roleWord(pr.union);
    return de ? `${of} von ${who} (${rel})` : `${of} of ${who} (${rel})`;
  }

  // blood relative of my partner
  for (const pr of currentFirst(partnersOf(ix, me))) {
    const d = bloodDistance(ix, pr.id, other);
    if (!d || (d.up === 0 && d.down === 0)) continue;
    if (inLaw(pr.union)) {
      if (d.up === 1 && d.down === 0) return de ? pick(gender, "Schwiegermutter", "Schwiegervater", "Schwiegerelternteil") : pick(gender, "Mother-in-Law", "Father-in-Law", "Parent-in-Law");
      if (d.up === 1 && d.down === 1) return de ? pick(gender, "Schwägerin", "Schwager", "Schwager oder Schwägerin") : pick(gender, "Sister-in-Law", "Brother-in-Law", "Sibling-in-Law");
    }
    const rel = bloodWord(d.up, d.down, gender);
    const who = displayName(ix.tree.people[pr.id]);
    return de ? `${rel} von ${who}` : `${rel} of ${who}`;
  }

  // child of a step-parent: step-sibling
  for (const p of parentsOf(ix, other)) {
    for (const mine of parentsOf(ix, me)) {
      if (partnersOf(ix, mine.id).some((x) => x.id === p.id)) return de ? pick(gender, "Stiefschwester", "Stiefbruder", "Stiefgeschwister") : pick(gender, "Stepsister", "Stepbrother", "Step-Sibling");
    }
  }
  return "";
}

/**
 * Short relation tag for pills (cards, panel, list, search): the close relation words,
 * else the blood relation of any degree; "" without a line by birth or adoption.
 * Returns an i18n key or an already localized phrase; callers pass it through t().
 */
export function relationTag(ix, me, other) {
  const close = relationLabel(ix, me, other);
  if (close) return close;
  if (!me || !other || !ix.tree.people[me] || !ix.tree.people[other]) return "";
  return bloodOf(ix, me, other);
}

/** Short form for long "great" chains (list view): "Great-Great-Grandfather" → "Great²-Grandfather",
 *  "Urururgroßvater" → "Ur³-Großvater". One "great"/"Ur" stays as it is. */
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const sup = (n) => String(n).split("").map((d) => SUP[d]).join("");
export function compactGreats(label) {
  if (!label) return label;
  let m = /^((?:great-)+)(.*)$/i.exec(label);
  if (m) { const n = m[1].length / 6; return n < 2 ? label : `Great${sup(n)}-${m[2][0].toUpperCase()}${m[2].slice(1)}`; }
  m = /^Ur((?:ur)+)(.*)$/.exec(label);
  if (m) { const n = 1 + m[1].length / 2; return `Ur${sup(n)}-${m[2][0].toUpperCase()}${m[2].slice(1)}`; }
  return label;
}

/** Tooltip lines for a person card: kinship to the home person, twins. */
export function personTip(ix, home, id) {
  const lines = [];
  const k = home ? kinship(ix, home, id) : "";
  if (k && id !== home) lines.push(k);
  else if (home && id !== home) lines.push(t("No Known Relation to {name}", { name: displayName(ix.tree.people[home]) }));
  else if (id === home) lines.push(t("Home Person"));
  const twins = multipleBirthOf(ix, id);
  if (twins.length) {
    const names = twins.map((x) => displayName(ix.tree.people[x])).join(", ");
    lines.push(t(twins.length === 1 ? "Twin of {name}" : "Multiple Birth with {name}", { name: names }));
  }
  return lines;
}

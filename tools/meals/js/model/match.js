// Ingredients in step text. A step's text keeps explicit links as [word](ing:<id>): the
// word stays editable, the link points at the ingredient's id, so renames keep it. Words
// that are not linked are matched against each ingredient's name and aliases, also in
// other word forms (plural and case endings of the recipe's language; umlauts and ß folded).
// A word that fits two ingredients is ambiguous: never highlighted until someone links it.
// Pure module, tested with node --test.

const REF_RE = /\[([^\]\n]+)\]\(ing:([\w-]+)\)/g;

/** Markup → [{ text }, { text, ref }] (links only, no matching). */
export function parseRefs(markup) {
  const out = [];
  let last = 0;
  for (const m of String(markup || "").matchAll(REF_RE)) {
    if (m.index > last) out.push({ text: markup.slice(last, m.index) });
    out.push({ text: m[1], ref: m[2] });
    last = m.index + m[0].length;
  }
  if (last < String(markup || "").length) out.push({ text: markup.slice(last) });
  return out;
}

/** Segments → markup. Auto matches become plain text again unless linked: true. */
export function serialize(segs) {
  return segs.map((s) => (s.ref && (!s.auto || s.linked) ? `[${s.text.replace(/[[\]]/g, "")}](ing:${s.ref})` : s.text)).join("");
}

/** Plain text of markup (links reduced to their words), for search and the change log. */
export const plainText = (markup) => parseRefs(markup).map((s) => s.text).join("");

// ── word forms ──

export function fold(s) {
  return String(s || "").toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

const DE_ENDINGS = ["ern", "en", "er", "es", "e", "n", "s"];
/** A word's stem for comparison: folded, plural/case endings off (German or English). */
export function stem(word, lang = "de") {
  let w = fold(word);
  if (w.length <= 3) return w;
  if (lang === "en") {
    if (w.endsWith("ies") && w.length > 4) return `${w.slice(0, -3)}y`;
    if (w.endsWith("oes") && w.length > 4) return w.slice(0, -2);
    if (/(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
    if (w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  }
  for (const e of DE_ENDINGS) if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length);
  return w;
}

const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
const words = (s) => [...String(s).matchAll(WORD_RE)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));

/** Phrases to look for: every name and alias of every ingredient, as stem lists. */
export function buildMatcher(ingredients, lang = "de") {
  const phrases = new Map(); // "stem stem" → Set(ids)
  for (const ing of ingredients || []) {
    for (const n of [ing.name, ...(ing.aliases || [])]) {
      const st = words(n || "").map((x) => stem(x.w, lang));
      if (!st.length) continue;
      const key = st.join(" ");
      if (!phrases.has(key)) phrases.set(key, new Set());
      phrases.get(key).add(ing.id);
    }
  }
  const list = [...phrases.entries()].map(([key, ids]) => ({ stems: key.split(" "), ids: [...ids] }));
  list.sort((a, b) => b.stems.length - a.stems.length); // longest first
  return { lang, list };
}

/**
 * Finds ingredient words in plain text. Returns [{ start, end, text, ids }], non-overlapping,
 * longest phrase first; ids.length > 1 means ambiguous. noLink: folded phrases to skip.
 */
export function findMatches(text, matcher, { noLink = [] } = {}) {
  const ws = words(text);
  const st = ws.map((x) => stem(x.w, matcher.lang));
  const skip = new Set(noLink.map((p) => fold(p)));
  const used = new Array(ws.length).fill(false);
  const found = [];
  for (const ph of matcher.list) {
    const n = ph.stems.length;
    for (let i = 0; i + n <= ws.length; i++) {
      let ok = true;
      for (let k = 0; k < n && ok; k++) ok = !used[i + k] && st[i + k] === ph.stems[k];
      if (!ok) continue;
      const start = ws[i].at, end = ws[i + n - 1].end;
      const t = text.slice(start, end);
      if (skip.has(fold(t))) continue;
      for (let k = 0; k < n; k++) used[i + k] = true;
      found.push({ start, end, text: t, ids: ph.ids });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * A step's text as segments for display:
 *   { text }                          plain
 *   { text, ref }                     linked by someone (stored)
 *   { text, ref, auto: true }         matched by name, alias or word form
 *   { text, ambiguous: [ids] }        fits several ingredients; shown plain, offered in the editor
 * Links to ingredients that no longer exist become plain text.
 */
export function segmentStep(markup, ingredients, { lang = "de", noLink = [] } = {}) {
  const ids = new Set((ingredients || []).map((i) => i.id));
  const matcher = buildMatcher(ingredients, lang);
  const out = [];
  // links to ingredients that are gone count as plain text (and may match again)
  const segs = merge(parseRefs(markup).map((s) => (s.ref && !ids.has(s.ref) ? { text: s.text } : s)));
  for (const seg of segs) {
    if (seg.ref) { out.push(seg); continue; }
    let last = 0;
    for (const m of findMatches(seg.text, matcher, { noLink })) {
      if (m.start > last) out.push({ text: seg.text.slice(last, m.start) });
      out.push(m.ids.length === 1 ? { text: m.text, ref: m.ids[0], auto: true } : { text: m.text, ambiguous: m.ids });
      last = m.end;
    }
    if (last < seg.text.length) out.push({ text: seg.text.slice(last) });
  }
  return merge(out);
}

function merge(segs) {
  const out = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && !prev.ref && !prev.ambiguous && !s.ref && !s.ambiguous) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

/** Suggestions for the editor: unlinked words that match (auto) or could match (ambiguous). */
export function suggestions(markup, ingredients, opts) {
  return segmentStep(markup, ingredients, opts)
    .map((s, index) => ({ ...s, index }))
    .filter((s) => (s.ref && s.auto) || s.ambiguous);
}

/** Links the segment at index to an ingredient and returns the new markup. */
export function linkSegment(markup, ingredients, index, id, opts) {
  const segs = segmentStep(markup, ingredients, opts);
  return serialize(segs.map((s, i) => (i === index ? { text: s.text, ref: id } : s)));
}

/** Ingredient ids a step refers to (links and unambiguous matches). */
export function usedIn(markup, ingredients, opts) {
  return [...new Set(segmentStep(markup, ingredients, opts).filter((s) => s.ref).map((s) => s.ref))];
}

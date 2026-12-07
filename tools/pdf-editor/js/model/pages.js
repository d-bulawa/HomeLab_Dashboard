// Page list of the working document (pure, no DOM): every entry points at a page of a source
// PDF ({ key, src, index, rot }). Operations return new arrays, so history can keep snapshots.

let seq = 0;
export const newKey = (prefix = "p") => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Pages of the given sources in order: [{ id, pageCount }] → page entries. */
export function pagesFromSources(sources) {
  return sources.flatMap((s) => Array.from({ length: s.pageCount }, (_, index) => ({ key: newKey(), src: s.id, index, rot: 0 })));
}

const keySet = (keys) => new Set(Array.isArray(keys) ? keys : [keys]);

/** Moves the given pages (kept in their current order) so the first one lands at toIndex of the remaining list. */
export function movePages(pages, keys, toIndex) {
  const ks = keySet(keys);
  const moving = pages.filter((p) => ks.has(p.key));
  if (!moving.length) return pages;
  const rest = pages.filter((p) => !ks.has(p.key));
  const at = Math.max(0, Math.min(toIndex, rest.length));
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** Moves one page by delta places (keyboard: Alt+Arrow). */
export function moveBy(pages, key, delta) {
  const i = pages.findIndex((p) => p.key === key);
  if (i < 0) return pages;
  const j = Math.max(0, Math.min(pages.length - 1, i + delta));
  if (i === j) return pages;
  const out = pages.slice();
  const [p] = out.splice(i, 1);
  out.splice(j, 0, p);
  return out;
}

/** Adds delta degrees (multiples of 90) to the given pages' rotation, kept in 0..270. */
export function rotatePages(pages, keys, delta) {
  const ks = keySet(keys);
  return pages.map((p) => (ks.has(p.key) ? { ...p, rot: (((p.rot + delta) % 360) + 360) % 360 } : p));
}

export function deletePages(pages, keys) {
  const ks = keySet(keys);
  return pages.filter((p) => !ks.has(p.key));
}

/** Copies every given page right after itself; returns { pages, added } (keys of the copies). */
export function duplicatePages(pages, keys) {
  const ks = keySet(keys);
  const added = [];
  const out = pages.flatMap((p) => {
    if (!ks.has(p.key)) return [p];
    const copy = { ...p, key: newKey() };
    added.push(copy.key);
    return [p, copy];
  });
  return { pages: out, added };
}

/** Keeps only the given pages (extract into a new document). */
export function keepPages(pages, keys) {
  const ks = keySet(keys);
  return pages.filter((p) => ks.has(p.key));
}

/**
 * "1-3, 5, 8-" → 0-based indices in the order written (duplicates dropped).
 * Returns { ok: true, indices } or { ok: false, error } with an English message for t().
 */
export function parseRange(text, count) {
  const src = String(text || "").trim();
  if (!src) return { ok: false, error: "Enter pages, e.g. 1-3, 5" };
  const out = [];
  const seen = new Set();
  for (const part of src.split(/[,;]+/)) {
    const s = part.trim();
    if (!s) continue;
    const m = s.match(/^(\d+)?\s*(?:(-|–)\s*(\d+)?)?$/);
    if (!m || (!m[1] && !m[3])) return { ok: false, error: "Use numbers and ranges, e.g. 1-3, 5" };
    const a = m[1] ? Number(m[1]) : 1;
    const b = m[2] ? (m[3] ? Number(m[3]) : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) return { ok: false, error: "Pages must be between 1 and {n}" };
    const step = a <= b ? 1 : -1;
    for (let i = a; step > 0 ? i <= b : i >= b; i += step) if (!seen.has(i)) { seen.add(i); out.push(i - 1); }
  }
  if (!out.length) return { ok: false, error: "Enter pages, e.g. 1-3, 5" };
  return { ok: true, indices: out };
}

/** Compact description of 0-based indices: [0,1,2,4] → "1-3, 5". */
export function formatRange(indices) {
  const s = [...new Set(indices)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    parts.push(i === j ? `${s[i] + 1}` : `${s[i] + 1}-${s[j] + 1}`);
    i = j;
  }
  return parts.join(", ");
}

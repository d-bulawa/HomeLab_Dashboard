// Lyrics helpers: LRC parsing/formatting and the retiming tools of the lyrics editor
// (shift, two-point rescale), plus the search helpers ported from Mp3MetaMaster
// (lib/lrc.js, lib/searchQuery.js and the duration grouping of public/app.js).
// Pure functions, no DOM.

const STAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;

/** Parse LRC text into [{ time, text }] sorted by time (empty lines kept as breaks). */
export function parseLrc(lrc) {
  const out = [];
  for (const line of String(lrc || "").split(/\r?\n/)) {
    const stamps = [...line.matchAll(STAMP)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) out.push({ time: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** True when the text has at least one LRC time stamp. */
export const isLrc = (text) => /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(String(text || ""));

/**
 * Editor lines from any lyrics text: LRC lines keep their times; plain text gets one
 * line per non-empty row without a time (time = null). Metadata tags are dropped.
 */
export function toEditLines(text) {
  if (isLrc(text)) return parseLrc(text).map((l) => ({ time: l.time, text: l.text }));
  return String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    .filter((s) => !/^\[[a-z]+:.*\]$/i.test(s)).map((s) => ({ time: null, text: s }));
}

/** Seconds → "mm:ss.xx" (no brackets). */
export function fmtStamp(sec) {
  const cs = Math.max(0, Math.round((Number(sec) || 0) * 100));
  const m = Math.floor(cs / 6000);
  const s = ((cs % 6000) / 100).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
}

/** "m:ss", "mm:ss.xx", "ss.x" or "[mm:ss.xx]" → seconds, or null when it does not parse. */
export function parseStamp(str) {
  const s = String(str || "").trim().replace(/^\[|\]$/g, "").replace(",", ".");
  if (!s) return null;
  const m = s.match(/^(?:(\d{1,3}):)?(\d{1,2}(?:\.\d{1,3})?)$/);
  if (!m) return null;
  return Number(m[1] || 0) * 60 + Number(m[2]);
}

/** Editor lines → LRC text (lines without a time are left out). */
export function toLrc(lines) {
  return lines.filter((l) => l.time != null && isFinite(l.time))
    .sort((a, b) => a.time - b.time)
    .map((l) => `[${fmtStamp(l.time)}]${l.text}`).join("\n");
}

/** Editor lines → plain lyrics (one row per line). */
export const toPlain = (lines) => lines.map((l) => l.text).join("\n");

/** Shift every time by delta seconds (clamped at 0). */
export function shiftLines(lines, delta) {
  return lines.map((l) => (l.time == null ? l : { ...l, time: Math.max(0, l.time + delta) }));
}

/**
 * Two-point rescale: line a should start at ta and line b at tb; every time is mapped
 * linearly through those two points (corrects a different tempo or start offset).
 * Returns null when the points do not define a mapping.
 */
export function rescaleLines(lines, a, ta, b, tb) {
  const fa = lines[a]?.time, fb = lines[b]?.time;
  if (fa == null || fb == null || fa === fb || ta == null || tb == null) return null;
  const k = (tb - ta) / (fb - fa);
  if (!(k > 0)) return null;
  return lines.map((l) => (l.time == null ? l : { ...l, time: Math.max(0, ta + (l.time - fa) * k) }));
}

// ── lyrics search (lrclib) ──

/** "In Da Club (Soul Version) [Live]" → "In Da Club". */
export function stripBracketed(title) {
  let s = String(title || "").trim(), prev;
  do { prev = s; s = s.replace(/\s*[([][^()[\]]*[)\]]\s*$/, "").trim(); } while (s !== prev && s);
  return s;
}
/** "Artist feat. Someone" → "Artist". */
export const stripFeaturing = (artist) => String(artist || "").replace(/\s*\b(feat\.?|ft\.?|featuring)\b.*$/i, "").trim();

/** Most common duration: the value shared by the largest cluster within ±1 s. */
export function commonDuration(durations) {
  let best = null, bestN = 0;
  for (const d of durations) {
    const n = durations.filter((x) => Math.abs(x - d) <= 1).length;
    if (n > bestN || (n === bestN && best != null && d < best)) { best = d; bestN = n; }
  }
  return best;
}

/**
 * Group lrclib results by duration: shorter / common / longer than the most common
 * length, each sorted by duration. The group closest to `own` (the track length) is
 * marked `near`.
 */
export function durationGroups(results, own) {
  const ds = results.map((r) => r.duration).filter((d) => d > 0);
  const common = commonDuration(ds);
  const groups = { shorter: [], common: [], longer: [] };
  for (const r of results) {
    const d = r.duration || 0;
    const g = common == null || Math.abs(d - common) <= 1 ? "common" : d < common ? "shorter" : "longer";
    groups[g].push(r);
  }
  for (const k of Object.keys(groups)) groups[k].sort((a, b) => (a.duration || 0) - (b.duration || 0));
  let near = "common";
  if (own > 0) {
    let bestDiff = Infinity;
    for (const [k, list] of Object.entries(groups)) {
      for (const r of list) { const diff = Math.abs((r.duration || 0) - own); if (diff < bestDiff) { bestDiff = diff; near = k; } }
    }
  }
  return { groups, common, near };
}

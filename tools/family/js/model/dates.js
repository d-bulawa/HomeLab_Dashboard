// Fuzzy dates: genealogy dates are often incomplete or uncertain.
// Stored shape: { q, v, v2? }
//   q  = "exact" | "about" | "before" | "after" | "between"
//   v  = "YYYY" | "YYYY-MM" | "YYYY-MM-DD"   (precision follows from the length)
//        Parts may be unknown: "????" for the year, "??" for the month, so day and month
//        without a year ("????-04-07"), a month alone ("????-04"), a day alone
//        ("????-??-07") or day and year ("1948-??-07") are valid too. Without a year a date
//        has no range: no age, no sorting, no plausibility checks.
//   v2 = second value for "between"
// Everything here is pure and works on plain objects, so the backend and the tests
// can rely on the same rules.

export const QUALIFIERS = ["exact", "about", "before", "after", "between"];

const ISO = /^(\d{1,4}|\?{4})(?:-(\d{1,2}|\?\?)(?:-(\d{1,2}))?)?$/;
const DOTTED = /^(?:(\d{1,2})\.)?(\d{1,2})\.(\d{3,4})$/;      // 14.05.1931 or 05.1931
const SLASHED = /^(\d{1,2})\/(\d{1,2})\/(\d{3,4})$/;           // 5/14/1931 (US)

const pad = (n, l = 2) => String(n).padStart(l, "0");

// Date.UTC maps years 0–99 to 1900–1999, so set the full year explicitly.
function utc(y, m, d) { const dt = new Date(0); dt.setUTCFullYear(y, m - 1, d); return dt; }

function validDay(y, m, d) {
  const dt = utc(y, m, d);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const num = (x) => (x == null || x === "" || /^\?+$/.test(String(x)) ? null : Number(x));

function build(y, m, d) {
  y = num(y); m = num(m); d = num(d);
  if (y == null && m == null && d == null) return null;
  if (y != null && (!Number.isInteger(y) || y < 1 || y > 9999)) return null;
  if (m != null && (!Number.isInteger(m) || m < 1 || m > 12)) return null;
  if (d != null) {
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    // without a year, allow 29 February (2000 is a leap year)
    if (m != null && !validDay(y ?? 2000, m, d)) return null;
  }
  const Y = y == null ? "????" : pad(y, 4), M = m == null ? "??" : pad(m);
  if (d != null) return `${Y}-${M}-${pad(d)}`;
  if (m != null) return `${Y}-${M}`;
  return Y;
}

/** Build a value from separate day, month and year (each may be empty). Null when nothing or invalid. */
export function buildDateValue({ y = null, m = null, d = null } = {}) { return build(y, m, d); }

/** Parse what a person typed: 1931, 1931-05, 1931-05-14, 14.05.1931, 05.1931, 5/14/1931. Returns the normalized value or null. */
export function parseDateValue(input) {
  const s = String(input ?? "").trim();
  if (!s) return null;
  let m = s.match(ISO);
  if (m) return build(m[1], m[2], m[3]);
  m = s.match(DOTTED);
  if (m) return build(m[3], m[2], m[1]);
  m = s.match(SLASHED);
  if (m) return build(m[3], m[1], m[2]);
  return null;
}

export function precision(v) {
  if (!v || !hasYear(v)) return null;
  const { m, d } = parts(v);
  return d && m ? "day" : m ? "month" : "year";
}

function parts(v) {
  const [y, m, d] = v.split("-").map(num);
  return { y: y || null, m: m || null, d: d || null };
}

/** True when the value (or fuzzy date) has a known year. */
export function hasYear(x) {
  const v = typeof x === "string" ? x : x?.v;
  return !!v && !v.startsWith("?");
}

/** True when the object is a usable fuzzy date. */
export function isDate(d) {
  return !!(d && QUALIFIERS.includes(d.q) && parseDateValue(d.v) === d.v && (d.q !== "between" || parseDateValue(d.v2) === d.v2));
}

/** Normalize anything date-like into a fuzzy date or null. */
export function makeDate(q, v, v2) {
  const nv = parseDateValue(v);
  if (!nv) return null;
  const out = { q: QUALIFIERS.includes(q) ? q : "exact", v: nv };
  if (out.q === "between") {
    const nv2 = parseDateValue(v2);
    if (!nv2) out.q = "exact"; else out.v2 = nv2;
  }
  return out;
}

// Fractional years: 1931 → [1931, 1932), 1931-05 → [1931.33, 1931.42), …
function span(v) {
  const { y, m, d } = parts(v);
  if (!y) return null;
  if (!m) return [y, y + 1];
  if (!d) return [y + (m - 1) / 12, y + m / 12];
  const start = utc(y, 1, 1).getTime(), len = utc(y + 1, 1, 1).getTime() - start;
  const t = (utc(y, m, d).getTime() - start) / len;
  return [y + t, y + t + 1 / 366];
}

/** Earliest and latest possible moment as fractional years (±Infinity for open ends). "about" means ±2 years. */
export function range(d) {
  if (!isDate(d) || !hasYear(d.v) || (d.q === "between" && !hasYear(d.v2))) return null;
  const [a, b] = span(d.v);
  switch (d.q) {
    case "about": return [a - 2, b + 2];
    case "before": return [-Infinity, a];
    case "after": return [b, Infinity];
    case "between": { const [, b2] = span(d.v2); return [Math.min(a, b2), Math.max(b, b2)]; }
    default: return [a, b];
  }
}

/** One number for sorting (siblings by birth, list by year). Null when unknown. */
export function sortKey(d) {
  if (!isDate(d) || !hasYear(d.v) || (d.q === "between" && !hasYear(d.v2))) return null;
  const [a, b] = span(d.v);
  if (d.q === "between") { const [, b2] = span(d.v2); return (a + b2) / 2; }
  return (a + b) / 2;
}

/** Approximate year as an integer, null when unknown. */
export function yearOf(d) { const k = sortKey(d); return k == null ? null : Math.floor(k); }

/** Strictly earlier: every possible a lies before every possible b. */
export function surelyBefore(a, b) {
  const ra = range(a), rb = range(b);
  return !!(ra && rb && ra[1] <= rb[0]);
}

/** Difference b - a in years, using midpoints. */
export function yearsBetween(a, b) {
  const ka = sortKey(a), kb = sortKey(b);
  return ka == null || kb == null ? null : kb - ka;
}

/** Today as an exact date (for ages of living people). */
export function today() {
  const n = new Date();
  return { q: "exact", v: build(n.getFullYear(), n.getMonth() + 1, n.getDate()) };
}

// ── formatting ──

const WORDS = {
  en: { about: "about {d}", before: "before {d}", after: "after {d}", between: "between {d} and {d2}", circa: "c. {d}", born: "b. {d}", died: "d. {d}" },
  de: { about: "etwa {d}", before: "vor {d}", after: "nach {d}", between: "zwischen {d} und {d2}", circa: "ca. {d}", born: "geb. {d}", died: "gest. {d}" },
};
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
const locale = (lang) => (lang === "de" ? "de-DE" : "en-GB");

/** Format one value: style "long" (14 March 1989 / 14. März 1989) or "short" (14 Mar 1989 / 14.03.1989). */
export function formatValue(v, lang = "en", style = "long") {
  if (!v) return "";
  const { y, m, d } = parts(v);
  const opt = { timeZone: "UTC" };
  if (!y || (d && !m)) {
    // partly unknown: day and month, month, day, or day and year
    const mon = m ? new Intl.DateTimeFormat(locale(lang), { ...opt, month: style === "short" ? "short" : "long" }).format(utc(2000, m, 1)) : "";
    if (d && m) return style === "short" && lang === "de" ? `${pad(d)}.${pad(m)}.` : new Intl.DateTimeFormat(locale(lang), { ...opt, day: "numeric", month: style === "short" ? "short" : "long" }).format(utc(2000, m, d));
    if (m) return mon;
    if (d) return lang === "de" ? (y ? `${d}. (Monat unbekannt) ${y}` : `Tag ${d}`) : (y ? `day ${d}, month unknown, ${y}` : `day ${d}`);
    return "";
  }
  const dt = utc(y, m || 1, d || 1);
  if (!m) return String(y);
  if (!d) return new Intl.DateTimeFormat(locale(lang), { ...opt, month: style === "short" && lang !== "de" ? "short" : "long", year: "numeric" }).format(dt);
  if (style === "short" && lang === "de") return `${pad(d)}.${pad(m)}.${y}`;
  return new Intl.DateTimeFormat(locale(lang), { ...opt, day: "numeric", month: style === "short" ? "short" : "long", year: "numeric" }).format(dt);
}

/** Format a fuzzy date with its qualifier. compact: "c. 1931" instead of "about 1931". */
export function formatDate(d, lang = "en", { style = "long", compact = false } = {}) {
  if (!isDate(d)) return "";
  const w = WORDS[lang] || WORDS.en;
  const v = formatValue(d.v, lang, style);
  switch (d.q) {
    case "about": return fill(compact ? w.circa : w.about, { d: v });
    case "before": return fill(w.before, { d: v });
    case "after": return fill(w.after, { d: v });
    case "between": return fill(w.between, { d: v, d2: formatValue(d.v2, lang, style) });
    default: return v;
  }
}

/** Year only, with a compact qualifier: "1931", "c. 1931", "< 1950", "> 1900", "1920–1925". */
export function formatYear(d, lang = "en") {
  if (!isDate(d) || !hasYear(d.v)) return "";
  const y = parts(d.v).y;
  switch (d.q) {
    case "about": return fill((WORDS[lang] || WORDS.en).circa, { d: y });
    case "before": return `< ${y}`;
    case "after": return `> ${y}`;
    case "between": return `${y}–${parts(d.v2).y || "?"}`;
    default: return String(y);
  }
}

/** Age in whole years between two fuzzy dates, with "about" when uncertain. Returns { years, approx } or null. */
export function age(birth, at) {
  if (!isDate(birth) || !isDate(at)) return null;
  const rb = range(birth), ra = range(at);
  if (!rb || !ra) return null;
  if (!Number.isFinite(rb[0]) || !Number.isFinite(rb[1]) || !Number.isFinite(ra[0]) || !Number.isFinite(ra[1])) return null;
  const lo = Math.floor(ra[0] - rb[1]), hi = Math.floor(ra[1] - rb[0]);
  const mid = Math.floor(sortKey(at) - sortKey(birth));
  if (mid < 0) return null;
  return { years: Math.max(0, mid), approx: hi - lo > 1 || birth.q !== "exact" || at.q !== "exact" || precision(birth.v) !== "day" };
}

export { parts as dateParts, pad };

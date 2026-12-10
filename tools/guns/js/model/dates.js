// Dates are ISO strings (YYYY-MM-DD) in the book; shown in the interface language.
export const todayIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const loc = (lang) => (lang === "de" ? "de-DE" : "en-US");
export function fmtDate(iso, lang, opts = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00`);
  return isNaN(d) ? iso : d.toLocaleDateString(loc(lang), opts);
}
/** "2026-03" → "Mar 2026" / "März 2026" (style "short" → "Mar 26"). */
export function monthLabel(ym, lang, style = "long") {
  const d = new Date(`${ym}-15T12:00:00`);
  return d.toLocaleDateString(loc(lang), style === "short" ? { month: "short", year: "2-digit" } : { month: "long", year: "numeric" });
}
export const monthOf = (iso) => String(iso || "").slice(0, 7);
/** The months from..to inclusive as ["2026-01", …]. */
export function monthRange(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m += 1; if (m > 12) { m = 1; y += 1; } if (out.length > 600) break; }
  return out;
}
export function addDays(iso, n) { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function daysBetween(a, b) { return Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000); }

// Statistics (stage 3), pure functions: result trend per discipline/gun with spread, best values, shots and
// costs per month and per gun, how long the ammunition lasts. Money in cents; costs come from the weighted
// cost per shot of the ammunition a session used (stock.js).
import { costPerShot, stockOf } from "./stock.js";
import { seriesTotal } from "./sessions.js";
import { monthOf, monthRange, addDays, daysBetween } from "./dates.js";

/** Sessions matching { gunId, discipline, from (ISO), to (ISO) }, oldest first. */
export function filterSessions(book, { gunId = "", discipline = "", from = "", to = "" } = {}) {
  return Object.values(book.sessions || {})
    .filter((s) => (!gunId || s.gunId === gunId) && (!discipline || s.discipline === discipline) && (!from || s.date >= from) && (!to || s.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
/** Standard deviation (population) of a list, or null for fewer than two values. */
export function stdev(list) {
  if (list.length < 2) return null;
  const m = list.reduce((a, b) => a + b, 0) / list.length;
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / list.length);
}

/**
 * Result trend: one point per session with series: { id, date, avg (per series), min, max, sd (spread of the
 * series), total, n }. Sessions without series are left out.
 */
export function resultTrend(sessions) {
  return sessions.filter((s) => s.series?.length).map((s) => {
    const v = s.series;
    return { id: s.id, date: s.date, total: seriesTotal(s), n: v.length, avg: round(v.reduce((a, b) => a + b, 0) / v.length), min: Math.min(...v), max: Math.max(...v), sd: stdev(v) == null ? null : round(stdev(v)) };
  });
}

/** Best values per discipline: { discipline, total, series, avg } each { value, sessionId, date }. */
export function bests(sessions) {
  const out = new Map();
  for (const s of sessions) {
    if (!s.series?.length) continue;
    const key = s.discipline || "";
    const b = out.get(key) || { discipline: key, total: null, series: null, avg: null, count: 0 };
    b.count += 1;
    const tot = seriesTotal(s), avg = round(tot / s.series.length), top = Math.max(...s.series);
    const better = (cur, v) => !cur || v > cur.value || (v === cur.value && s.date < cur.date);
    if (better(b.total, tot)) b.total = { value: tot, sessionId: s.id, date: s.date, n: s.series.length };
    if (better(b.series, top)) b.series = { value: top, sessionId: s.id, date: s.date };
    if (better(b.avg, avg)) b.avg = { value: avg, sessionId: s.id, date: s.date };
    out.set(key, b);
  }
  return [...out.values()].sort((a, b) => a.discipline.localeCompare(b.discipline));
}

/** Cost of one session in cents (shots × cost per shot of its ammunition), or null when unknown. */
export function sessionCost(book, s) {
  if (!s.ammoId || !s.shots) return s.shots ? null : 0;
  const cps = costPerShot(book, s.ammoId);
  return cps == null ? null : Math.round(cps * s.shots);
}

/** Per month from..to: { ym, shots, cents, unpriced } (unpriced = shots whose cost is unknown). */
export function byMonth(book, sessions, from, to) {
  const months = monthRange(from, to);
  const map = new Map(months.map((ym) => [ym, { ym, shots: 0, cents: 0, unpriced: 0, sessions: 0 }]));
  for (const s of sessions) {
    const m = map.get(monthOf(s.date));
    if (!m) continue;
    m.shots += s.shots; m.sessions += 1;
    const c = sessionCost(book, s);
    if (c == null) m.unpriced += s.shots; else m.cents += c;
  }
  return months.map((ym) => map.get(ym));
}

/** Per gun: { gunId, shots, cents, unpriced, sessions }, most shots first. */
export function byGun(book, sessions) {
  const map = new Map();
  for (const s of sessions) {
    const g = map.get(s.gunId) || { gunId: s.gunId, shots: 0, cents: 0, unpriced: 0, sessions: 0 };
    g.shots += s.shots; g.sessions += 1;
    const c = sessionCost(book, s);
    if (c == null) g.unpriced += s.shots; else g.cents += c;
    map.set(s.gunId, g);
  }
  return [...map.values()].sort((a, b) => b.shots - a.shots);
}

/**
 * How long the ammunition lasts at the recent pace: use of the last `days` days (default 180) per 30 days.
 * → { stock, perMonth, months (null without use), until (ISO date or null) }
 */
export function ammoRange(book, ammoId, { today, days = 180 } = {}) {
  const from = addDays(today, -days);
  let used = 0;
  for (const b of Object.values(book.bookings || {})) if (b.ammoId === ammoId && b.kind === "use" && b.date > from && b.date <= today) used += b.qty;
  const stock = stockOf(book, ammoId);
  const perMonth = round((used / days) * 30, 1);
  if (!perMonth || stock <= 0) return { stock, perMonth, months: perMonth ? 0 : null, until: perMonth ? today : null };
  const months = round(stock / perMonth, 1);
  return { stock, perMonth, months, until: addDays(today, Math.floor((stock / used) * days)) };
}

/** Ticks for an axis from min to max (also decimals), about `count` steps. */
export function niceTicks(min, max, count = 4) {
  if (!(max > min)) { const v = Number.isFinite(max) ? max : 0; min = v - 1; max = v + 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw - 1e-9) || 10 * mag;
  const digits = Math.max(0, -Math.floor(Math.log10(step)) + (step / mag === 2.5 ? 1 : 0));
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Number(v.toFixed(digits)));
  return out;
}

export { daysBetween };

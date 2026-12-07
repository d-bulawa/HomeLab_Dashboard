// Figures for the overview (pure, tested). Money is whole cents. Internal transfers between the user's own
// accounts ("transfer") are neither income nor spending and stay out of every sum.
import { addMonths, addDays, monthOf, toDate, fromDate } from "./dates.js";
import { categorize } from "./categories.js";

export const PERIODS = [["latest", "Latest Month"], ["3m", "Last 3 Months"], ["12m", "Last 12 Months"], ["ytd", "Year to Date"], ["all", "All Time"], ["custom", "Custom Range"]];

const monthEnd = (ym) => addDays(addMonths(`${ym}-01`, 1), -1);

/** The newest booking date (presets count back from there, not from today: an old import still shows data). */
export function latestDate(txns, cap = null) {
  let max = "";
  for (const t of txns) if (t.date > max && (!cap || t.date <= cap)) max = t.date;
  return max || null;
}

/** { from, to } (ISO, inclusive; null = open) for a period preset. */
export function periodRange(period, anchor, custom = {}) {
  if (period === "custom") return { from: custom.from || null, to: custom.to || null };
  if (!anchor || period === "all") return { from: null, to: null };
  const ym = monthOf(anchor);
  const to = monthEnd(ym);
  if (period === "latest") return { from: `${ym}-01`, to };
  if (period === "3m") return { from: addMonths(`${ym}-01`, -2), to };
  if (period === "12m") return { from: addMonths(`${ym}-01`, -11), to };
  if (period === "ytd") return { from: `${ym.slice(0, 4)}-01-01`, to };
  return { from: null, to: null };
}

/** Bookings with their category: [{ ...txn, category }]. */
export const annotate = (txns, ctx) => txns.map((t) => ({ ...t, category: categorize(t, ctx) }));

export function matchesQuery(t, q) {
  if (!q) return true;
  const hay = `${t.payee} ${t.purpose} ${t.note || ""}`.toLowerCase();
  return String(q).toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** f: { from, to, cats (Set|null), q, transfers (bool: keep own transfers) } on annotated rows. */
export function filterRows(rows, f = {}) {
  return rows.filter((r) => (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to)
    && (!f.cats || f.cats.has(r.category)) && matchesQuery(r, f.q)
    && (f.transfers || f.cats?.has("transfer") || r.category !== "transfer"));
}

export function totals(rows) {
  let income = 0, expenses = 0, count = 0;
  for (const r of rows) {
    if (r.category === "transfer") continue;
    count++;
    if (r.amount > 0) income += r.amount; else expenses += -r.amount;
  }
  return { income, expenses, net: income - expenses, count };
}

/** Every month from..to (inclusive) with income and expenses; from/to default to the rows' own span. */
export function byMonth(rows, from = null, to = null) {
  const real = rows.filter((r) => r.category !== "transfer");
  if (!real.length && !(from && to)) return [];
  const lo = monthOf(from || real.reduce((m, r) => (r.date < m ? r.date : m), real[0].date));
  const hi = monthOf(to || real.reduce((m, r) => (r.date > m ? r.date : m), real[0].date));
  const map = new Map();
  for (let ym = lo; ym <= hi; ym = monthOf(addMonths(`${ym}-01`, 1))) map.set(ym, { ym, income: 0, expenses: 0 });
  for (const r of real) { const m = map.get(monthOf(r.date)); if (!m) continue; if (r.amount > 0) m.income += r.amount; else m.expenses += -r.amount; }
  return [...map.values()];
}

/** Spending (direction "out") or income ("in") per category, biggest first: [{ cat, total, share }]. */
export function byCategory(rows, direction = "out") {
  const map = new Map();
  for (const r of rows) {
    if (r.category === "transfer") continue;
    if (direction === "out" ? r.amount >= 0 : r.amount <= 0) continue;
    map.set(r.category, (map.get(r.category) || 0) + Math.abs(r.amount));
  }
  const list = [...map].map(([cat, total]) => ({ cat, total })).sort((a, b) => b.total - a.total || a.cat.localeCompare(b.cat));
  const sum = list.reduce((s, x) => s + x.total, 0);
  return list.map((x) => ({ ...x, share: sum ? x.total / sum : 0 }));
}

/** Keep the n biggest, fold the rest into one { cat: "__rest" } entry. */
export function topN(list, n) {
  if (list.length <= n) return list;
  const rest = list.slice(n - 1);
  const total = rest.reduce((s, x) => s + x.total, 0), share = rest.reduce((s, x) => s + x.share, 0);
  return [...list.slice(0, n - 1), { cat: "__rest", total, share, count: rest.length }];
}

/**
 * Balance over time for the chosen accounts (docs of one currency): [{ date, balance }] at every booking day.
 * Anchored on the newest statement closing balance of each account; without one the curve starts at
 * the account's opening balance or 0 and `estimated` is true.
 */
export function balanceSeries(docs, { from = null, to = null } = {}) {
  let estimated = false;
  const perAccount = [];
  for (const d of docs) {
    const txns = Object.values(d.txns || {}).sort((a, b) => a.date.localeCompare(b.date));
    if (!txns.length) continue;
    const anchors = (d.statements || []).filter((s) => Number.isSafeInteger(s.closing) && s.to);
    const anchor = anchors.sort((a, b) => b.to.localeCompare(a.to))[0];
    let base;
    if (anchor) base = anchor.closing - txns.filter((t) => t.date <= anchor.to).reduce((s, t) => s + t.amount, 0);
    else { base = Number.isSafeInteger(d.openingBalance) ? d.openingBalance : 0; if (!Number.isSafeInteger(d.openingBalance)) estimated = true; }
    perAccount.push({ base, txns });
  }
  const dates = [...new Set(perAccount.flatMap((a) => a.txns.map((t) => t.date)))].sort();
  const cursor = perAccount.map(() => 0);
  const bal = perAccount.map((a) => a.base);
  const points = [];
  for (const date of dates) {
    perAccount.forEach((a, i) => { while (cursor[i] < a.txns.length && a.txns[cursor[i]].date <= date) bal[i] += a.txns[cursor[i]++].amount; });
    points.push({ date, balance: bal.reduce((s, v) => s + v, 0) });
  }
  return { points: points.filter((p) => (!from || p.date >= from) && (!to || p.date <= to)), estimated };
}

/** Last balance of each month: for the table alternative of the balance chart. */
export function monthEndBalances(points) {
  const map = new Map();
  for (const p of points) map.set(monthOf(p.date), p);
  return [...map].map(([ym, p]) => ({ ym, balance: p.balance }));
}

/** Round tick values (in cents) covering [min, max] with about `count` steps; always includes 0 when the range spans it. */
export function niceTicks(min, max, count = 4) {
  if (min === max) { if (max === 0) return [0, 1]; min = Math.min(0, min); max = Math.max(0, max); }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v));
  return out;
}

/** The currency most selected accounts use, and the accounts left out because they differ. */
export function mainCurrency(docs) {
  const count = new Map();
  for (const d of docs) count.set(d.currency, (count.get(d.currency) || 0) + 1);
  const cur = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || "EUR";
  return { currency: cur, used: docs.filter((d) => d.currency === cur), skipped: docs.filter((d) => d.currency !== cur) };
}

export { toDate, fromDate };

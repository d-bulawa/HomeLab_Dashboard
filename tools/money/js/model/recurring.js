// Recurring costs (pure, tested): bookings of the same payee and purpose that come back at a steady interval
// with a steady amount. Only expenses; own-account transfers are ignored. Nothing here acts on a contract:
// it detects, sums up and predicts, the user decides.
import { addMonths, addDays, diffDays } from "./dates.js";
import { hash } from "./txn.js";
import { payeeKey } from "./categories.js";

export const INTERVALS = [
  // id, nominal days, accepted gap range (days), months (for calendar steps), minimum occurrences
  { id: "weekly", days: 7, lo: 6, hi: 8, months: 0, min: 4, perYear: 52 },
  { id: "monthly", days: 30, lo: 26, hi: 35, months: 1, min: 3, perYear: 12 },
  { id: "quarterly", days: 91, lo: 85, hi: 97, months: 3, min: 3, perYear: 4 },
  { id: "yearly", days: 365, lo: 350, hi: 380, months: 12, min: 2, perYear: 1 },
];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Purpose without numbers and noise, so "Miete 03/2026" and "Miete 04/2026" are one contract. */
export function purposeKey(txn) {
  return String(txn.purpose || "").toLowerCase().replace(/[0-9]+/g, " ").replace(/[^a-zäöüß ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ");
}

/** How well the gaps (days) fit one interval: { interval, share } or null. */
function fitInterval(gaps) {
  const med = median(gaps);
  let best = null;
  for (const iv of INTERVALS) {
    if (med < iv.lo || med > iv.hi) continue;
    const share = gaps.filter((g) => g >= iv.lo && g <= iv.hi).length / gaps.length;
    if (share >= 0.7 && (!best || share > best.share)) best = { iv, share };
  }
  return best;
}

/** Consecutive amounts close to each other (a step now and then is fine, noise is not). */
function steady(amounts) {
  if (amounts.length < 2) return true;
  let ok = 0;
  for (let i = 1; i < amounts.length; i++) if (Math.abs(amounts[i] - amounts[i - 1]) <= Math.max(amounts[i - 1], amounts[i]) * 0.15) ok++;
  return ok / (amounts.length - 1) >= 0.7;
}

function nextAfter(last, iv) { return iv.months ? addMonths(last, iv.months) : addDays(last, iv.days); }

/** Cost per month for one amount at an interval (cents, rounded). */
export const perMonth = (amount, iv) => Math.round((amount * iv.perYear) / 12);

function series(rows, key, group) {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  // two bookings of the same amount on one day (double charge) are one step of the series, not a second one
  const steps = [];
  for (const r of sorted) { const prev = steps[steps.length - 1]; if (prev && prev.date === r.date) prev.extra.push(r); else steps.push({ date: r.date, row: r, extra: [] }); }
  if (steps.length < 2) return null;
  const gaps = steps.slice(1).map((s, i) => diffDays(s.date, steps[i].date));
  const fit = fitInterval(gaps);
  if (!fit || steps.length < fit.iv.min) return null;
  const amounts = steps.map((s) => -s.row.amount);
  if (!steady(amounts)) return null;
  return { steps, amounts, iv: fit.iv, regular: fit.share };
}

/**
 * Detect recurring expenses. rows: annotated bookings ({ ...txn, category }), anchor: newest booking date
 * (the series is "active" when its next debit is not long overdue at that date).
 * Returns series sorted by monthly cost, biggest first.
 */
export function detectRecurring(rows, anchor) {
  const groups = new Map();
  for (const r of rows) {
    if (r.amount >= 0 || r.category === "transfer") continue;
    const pk = payeeKey(r);
    if (!pk) continue;
    const key = `${pk}|${purposeKey(r)}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(r);
  }
  const found = [];
  const used = new Set();
  for (const [key, list] of groups) {
    const s = series(list, key);
    if (!s) continue;
    list.forEach((r) => used.add(r.id));
    found.push(build(key, s, anchor));
  }
  // second chance: the purpose text changes every time (dates, reference numbers): group by payee alone
  const rest = new Map();
  for (const r of rows) {
    if (r.amount >= 0 || r.category === "transfer" || used.has(r.id)) continue;
    const pk = payeeKey(r); if (!pk) continue;
    (rest.get(pk) || rest.set(pk, []).get(pk)).push(r);
  }
  for (const [pk, list] of rest) {
    const s = series(list, pk);
    if (s) found.push(build(`${pk}|`, s, anchor));
  }
  return found.sort((a, b) => b.perMonth - a.perMonth || a.payee.localeCompare(b.payee));
}

function build(key, s, anchor) {
  const { steps, amounts, iv } = s;
  const last = steps[steps.length - 1];
  const lastRow = last.row;
  const next = nextAfter(last.date, iv);
  const grace = Math.max(7, Math.round(iv.days * 0.4));
  const active = !anchor || diffDays(anchor, next) <= grace;
  const amount = amounts[amounts.length - 1], prev = amounts.length > 1 ? amounts[amounts.length - 2] : amount;
  // the latest change of the amount (a price increase or cut), if the last steps differ clearly
  let change = null;
  for (let i = amounts.length - 1; i > 0; i--) {
    if (Math.abs(amounts[i] - amounts[i - 1]) > amounts[i - 1] * 0.03) { change = { from: amounts[i - 1], to: amounts[i], date: steps[i].date, pct: (amounts[i] - amounts[i - 1]) / amounts[i - 1] }; break; }
  }
  return {
    id: hash(`recurring|${key}`), key, payee: lastRow.payee || lastRow.purpose || key, purpose: lastRow.purpose || "",
    interval: iv.id, count: steps.length, firstDate: steps[0].date, lastDate: last.date, nextDate: next,
    amount, prevAmount: prev, change, category: lastRow.category, account: lastRow.account, currency: lastRow.currency,
    perMonth: perMonth(amount, iv), perYear: amount * iv.perYear, active,
    history: steps.map((x, i) => ({ id: x.row.id, date: x.date, amount: amounts[i], twice: x.extra.length > 0 })),
    txnIds: steps.flatMap((x) => [x.row.id, ...x.extra.map((e) => e.id)]),
  };
}

/** Totals for the active series: { perMonth, perYear, count }. */
export function recurringTotals(list) {
  const act = list.filter((x) => x.active);
  return { count: act.length, perMonth: act.reduce((s, x) => s + x.perMonth, 0), perYear: act.reduce((s, x) => s + x.perYear, 0) };
}

/** The next debits first: active series sorted by their expected date. */
export const upcoming = (list, limit = 5) => list.filter((x) => x.active).sort((a, b) => a.nextDate.localeCompare(b.nextDate) || b.amount - a.amount).slice(0, limit);

/** Categories where a cancellation is the user's choice (shown with a hint; never acted on). */
export const CANCELLABLE = new Set(["subscriptions", "leisure", "insurance", "utilities", "other", "shopping"]);

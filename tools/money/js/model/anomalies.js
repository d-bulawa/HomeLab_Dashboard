// Anomalies (pure, tested): things worth a second look, each with a reason. Nothing is blocked or changed;
// the user can mark an alert "in order" (dismiss). Alert ids are stable (kind + booking/series ids), so a
// dismissed alert stays dismissed after the next import.
//   high booking     an expense far above what is usual in its category
//   double charge    the same payee debits the same amount twice within two days
//   fee              bank fees (a recurring fee is one alert for the series)
//   price increase   a recurring cost went up
//   new recurring    a recurring cost that appeared recently
//   balance          overdraft, or less money than the fixed costs of the next month
import { addDays, diffDays } from "./dates.js";
import { hash } from "./txn.js";
import { payeeKey } from "./categories.js";
import { detectRecurring, INTERVALS } from "./recurring.js";
import { balanceSeries } from "./stats.js";

export const LEVELS = { error: 0, warn: 1, info: 2 };
const SKIP_HIGH = new Set(["housing", "taxes", "insurance", "transfer", "travel", "salary", "income"]);
const RECENT_DAYS = 90, NEW_DAYS = 120, PRICE_DAYS = 365;

const quantile = (sorted, q) => { const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
const abs = Math.abs;
const mk = (kind, level, key, o) => ({ id: `${kind}:${hash(key)}`, kind, level, ...o });

/** Expenses far above the usual of their category (robust: quartiles, not the mean). */
function highBookings(rows, recurringIds, since) {
  const byCat = new Map();
  for (const r of rows) {
    if (r.amount >= 0 || SKIP_HIGH.has(r.category) || recurringIds.has(r.id)) continue;
    (byCat.get(r.category) || byCat.set(r.category, []).get(r.category)).push(r);
  }
  const out = [];
  for (const [cat, list] of byCat) {
    if (list.length < 9) continue;
    for (const r of list) {
      if (r.date < since) continue;
      const rest = list.filter((x) => x !== r).map((x) => abs(x.amount)).sort((a, b) => a - b);
      const q1 = quantile(rest, 0.25), q3 = quantile(rest, 0.75), med = quantile(rest, 0.5);
      const limit = Math.max(5000, 2 * q3, q3 + 3 * (q3 - q1));
      if (abs(r.amount) > limit) out.push(mk("high", "warn", r.id, { date: r.date, account: r.account, amount: abs(r.amount), payee: r.payee || r.purpose, category: cat, typical: Math.round(med), txnIds: [r.id] }));
    }
  }
  return out;
}

/** The same payee and amount twice within two days (amounts from 10 € up, so two coffees do not count). */
function doubleCharges(rows, since) {
  const groups = new Map();
  for (const r of rows) {
    if (r.amount >= 0 || r.category === "transfer" || r.date < addDays(since, -2) || abs(r.amount) < 1000) continue;
    const pk = payeeKey(r); if (!pk) continue;
    const key = `${r.account}|${pk}|${r.amount}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(r);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    let cluster = [list[0]];
    const flush = () => {
      if (cluster.length > 1 && cluster[cluster.length - 1].date >= since) {
        const last = cluster[cluster.length - 1];
        out.push(mk("double", "warn", cluster.map((c) => c.id).sort().join(","), { date: last.date, account: last.account, amount: abs(last.amount), payee: last.payee || last.purpose, count: cluster.length, txnIds: cluster.map((c) => c.id) }));
      }
    };
    for (const r of list.slice(1)) {
      if (diffDays(r.date, cluster[cluster.length - 1].date) <= 2) cluster.push(r); else { flush(); cluster = [r]; }
    }
    flush();
  }
  return out;
}

function fees(rows, seriesList, since) {
  const inSeries = new Map();
  for (const s of seriesList) for (const id of s.txnIds) inSeries.set(id, s);
  const out = [], seen = new Set();
  for (const r of rows) {
    if (r.category !== "fees" || r.amount >= 0 || r.date < since) continue;
    const s = inSeries.get(r.id);
    if (s) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(mk("fee", "info", `series:${s.id}`, { date: s.lastDate, account: s.account, amount: s.amount, payee: s.payee, recurring: true, perYear: s.perYear, interval: s.interval, txnIds: [] }));
    } else out.push(mk("fee", "info", r.id, { date: r.date, account: r.account, amount: abs(r.amount), payee: r.payee || r.purpose, purpose: r.purpose, recurring: false, txnIds: [r.id] }));
  }
  return out;
}

function priceAndNew(seriesList, rows, anchor) {
  const first = new Map();
  for (const r of rows) if (!first.has(r.account) || r.date < first.get(r.account)) first.set(r.account, r.date);
  const out = [];
  for (const s of seriesList) {
    if (!s.active) continue;
    if (s.change && s.change.pct > 0.03 && s.change.date >= addDays(anchor, -PRICE_DAYS)) {
      const iv = INTERVALS.find((i) => i.id === s.interval);
      out.push(mk("price", "warn", `${s.id}|${s.change.date}`, { date: s.change.date, account: s.account, payee: s.payee, from: s.change.from, to: s.change.to, pct: s.change.pct, perYearMore: (s.change.to - s.change.from) * iv.perYear, interval: s.interval, txnIds: [] }));
    }
    const iv = INTERVALS.find((i) => i.id === s.interval);
    const hadHistory = first.has(s.account) && first.get(s.account) <= addDays(s.firstDate, -90);
    if (s.count <= iv.min + 1 && s.firstDate >= addDays(anchor, -NEW_DAYS) && hadHistory) {
      out.push(mk("new", "info", s.id, { date: s.firstDate, account: s.account, payee: s.payee, amount: s.amount, interval: s.interval, perMonth: s.perMonth, txnIds: [] }));
    }
  }
  return out;
}

function balances(docs, seriesList, anchor, since) {
  const out = [];
  for (const d of docs) {
    if (!["giro", "savings"].includes(d.kind)) continue;
    if (!(d.statements || []).some((s) => Number.isSafeInteger(s.closing))) continue;   // without a statement balance the curve is a guess
    const pts = balanceSeries([d]).points;
    if (!pts.length) continue;
    const recent = pts.filter((p) => p.date >= since);
    const neg = recent.filter((p) => p.balance < 0);
    if (neg.length) {
      // start of the latest negative stretch
      let i = pts.findIndex((p) => p === neg[neg.length - 1]);
      while (i > 0 && pts[i - 1].balance < 0) i--;
      out.push(mk("overdraft", "error", `${d.id}|${pts[i].date}`, { date: pts[i].date, account: d.id, amount: abs(Math.min(...neg.map((p) => p.balance))), txnIds: [] }));
      continue;
    }
    const now = pts[pts.length - 1];
    const fixed = seriesList.filter((s) => s.active && s.account === d.id).reduce((sum, s) => sum + s.perMonth, 0);
    if (d.kind === "giro" && fixed > 0 && now.balance < fixed) {
      out.push(mk("low", "warn", `${d.id}|${anchor.slice(0, 7)}`, { date: now.date, account: d.id, amount: now.balance, fixed, txnIds: [] }));
    }
  }
  return out;
}

/**
 * rows: annotated bookings of the chosen accounts (newest first or any order), docs: those accounts' documents.
 * Returns the alerts, most serious first, then newest.
 */
export function detectAnomalies(rows, docs) {
  if (!rows.length) return [];
  const anchor = rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0].date);
  const since = addDays(anchor, -RECENT_DAYS);
  const series = detectRecurring(rows, anchor);
  const recurringIds = new Set(series.flatMap((s) => s.txnIds));
  const all = [
    ...highBookings(rows, recurringIds, since),
    ...doubleCharges(rows, since),
    ...fees(rows, series, since),
    ...priceAndNew(series, rows, anchor),
    ...balances(docs, series, anchor, since),
  ];
  return all.sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Dismissals of all accounts plus the local ones (for accounts the user can only read): a Set of ids. */
export function dismissedIds(docs, local = []) {
  const set = new Set(local);
  for (const d of docs) for (const k of Object.keys(d.dismissed || {})) set.add(k);
  return set;
}

export const splitDismissed = (alerts, ids) => ({ open: alerts.filter((a) => !ids.has(a.id)), dismissed: alerts.filter((a) => ids.has(a.id)) });

// Ammunition stock as bookings, never as a stored number: purchase (+), use (−, from a session or by hand) and
// correction (±, e.g. after counting). The stock, the history and the cost per shot are all derived from them.

const SIGN = { purchase: 1, use: -1, correction: 1 };
export const delta = (b) => (SIGN[b.kind] ?? 0) * b.qty;

/** Bookings of one ammunition, oldest first (same day: purchases before use), each with the running balance. */
export function ledger(book, ammoId) {
  const order = { purchase: 0, correction: 1, use: 2 };
  const list = Object.values(book.bookings || {}).filter((b) => b.ammoId === ammoId)
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || a.id.localeCompare(b.id));
  let bal = 0;
  return list.map((b) => ({ ...b, balance: (bal += delta(b)) }));
}

export function stockOf(book, ammoId) {
  let n = 0;
  for (const b of Object.values(book.bookings || {})) if (b.ammoId === ammoId) n += delta(b);
  return n;
}

/**
 * Cost per shot in cents (not rounded), as the weighted average over all priced purchases of this ammunition:
 * sum of prices / sum of purchased rounds. null when nothing was bought with a price.
 */
export function costPerShot(book, ammoId) {
  let cents = 0, qty = 0;
  for (const b of Object.values(book.bookings || {})) if (b.ammoId === ammoId && b.kind === "purchase" && b.cents > 0) { cents += b.cents; qty += b.qty; }
  return qty > 0 ? cents / qty : null;
}

/** All ammunition with stock and cost, for lists. */
export function ammoRows(book) {
  return Object.values(book.ammo || {}).map((m) => ({ ...m, stock: stockOf(book, m.id), cps: costPerShot(book, m.id) }))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.caliber.localeCompare(b.caliber) || a.maker.localeCompare(b.maker));
}

/** A booking entry, validated the way guns-api checks it (so the UI fails early with the same rule). */
export function makeBooking({ id, ammoId, date, kind, qty, cents = 0, sessionId = "", note = "" }) {
  if (!["purchase", "use", "correction"].includes(kind)) throw new Error("Bad booking kind");
  if (!Number.isSafeInteger(qty) || (kind !== "correction" && qty <= 0) || qty === 0) throw new Error("Bad quantity");
  return { id, ammoId, date, kind, qty, cents: kind === "purchase" ? Math.max(0, Math.round(cents || 0)) : 0, sessionId, note };
}

/** Correction that brings the stock to a counted number (null when it already matches). */
export function correctionTo(book, ammoId, counted) {
  const d = counted - stockOf(book, ammoId);
  return d === 0 ? null : d;
}

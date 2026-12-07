// Transactions: normalising imported rows, stable ids and duplicate detection.
//
// A stored transaction:
//   { id, account, date, valuta, amount (cents, + income / - expense), currency, payee, purpose,
//     type (booking text of the bank), iban (counterparty), ref, src (import format), cat (category id
//     chosen by the user or null), note }
// The category from the rule set is not stored: it is computed, so changing a rule re-sorts everything.

export const clean = (s, n = 400) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** Two 32-bit hashes (cyrb53 style) → 16 hex characters. Not secret, only a stable id. */
export function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

const tokens = (t) => new Set(clean(`${t.payee} ${t.purpose}`).toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) || /^\d{5,}$/.test(w)));

/** 0..1 similarity of the texts of two bookings (word overlap). */
export function similarity(a, b) {
  const x = tokens(a), y = tokens(b);
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both || 1);
}

/** Validate and normalise one parsed row; returns { txn } or { error }. */
export function normalize(row, { account, currency, src }) {
  const date = row.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return { error: "date" };
  if (!Number.isSafeInteger(row.amount)) return { error: "amount" };
  return {
    txn: {
      id: "", account, date, valuta: /^\d{4}-\d{2}-\d{2}$/.test(row.valuta || "") ? row.valuta : date,
      amount: row.amount, currency: row.currency || currency,
      payee: clean(row.payee, 160), purpose: clean(row.purpose, 600), type: clean(row.type, 80),
      iban: clean(row.iban, 40).replace(/\s+/g, "").toUpperCase(), ref: clean(row.ref, 80), src,
      cat: row.cat || null, note: clean(row.note, 300),
    },
  };
}

/**
 * Decide which incoming rows are new. `existing` = stored transactions of the account.
 * Rows are grouped by booking date and amount. An incoming row is a duplicate when it pairs with a
 * stored row of the same group by similar text (so re-importing a file changes nothing, while two
 * identical coffees on one day stay two bookings). A row with unrelated text still counts as the same
 * booking when it comes from another file format and the group has an unpaired stored row left
 * (the same statement as PDF and as CSV words the text differently).
 * Returns { add: [txn with id], duplicates: [txn], rows: [{ txn, status: "new" | "duplicate" }] }.
 */
export function planImport(existing, incoming) {
  const groups = new Map();      // "date|amount" → [{ txn, used }]
  const key = (t) => `${t.date}|${t.amount}`;
  for (const t of existing) { const k = key(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ txn: t, used: false }); }
  const taken = new Set(existing.map((t) => t.id));
  const rows = [], add = [], duplicates = [];
  for (const t of incoming) {
    const k = key(t);
    const g = groups.get(k) || [];
    let best = null, bestScore = 0.3;
    for (const e of g) {
      if (e.used) continue;
      const s = similarity(t, e.txn);
      if (s >= bestScore) { best = e; bestScore = s; }
    }
    if (!best) best = g.find((e) => !e.used && e.txn.src !== t.src && !e.fresh) || null;
    if (best) { best.used = true; duplicates.push(t); rows.push({ txn: t, status: "duplicate" }); continue; }
    let n = g.length;
    let id;
    do { id = hash(`${t.account}|${t.date}|${t.amount}|${n++}`); } while (taken.has(id));
    taken.add(id);
    const fresh = { ...t, id };
    add.push(fresh);
    rows.push({ txn: fresh, status: "new" });
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ txn: fresh, used: true, fresh: true });
  }
  return { add, duplicates, rows };
}

/** Opening balance + sum of the rows should equal the closing balance of the statement. */
export function checkBalance({ opening, closing, amounts }) {
  if (opening == null || closing == null) return { state: "unchecked", diff: null };
  const diff = opening + amounts.reduce((a, b) => a + b, 0) - closing;
  return { state: diff === 0 ? "ok" : "mismatch", diff };
}

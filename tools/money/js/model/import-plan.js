// The preview before saving: a parsed statement becomes an editable item; rows can be corrected or skipped;
// the plan says which rows are new, which are already stored and whether the sum check passes.

import { normalize, planImport, checkBalance, hash } from "./txn.js";

let seq = 0;

/** Parsed statement → preview item. `accounts`: the writable accounts (docs) to match the IBAN against. */
export function prepareItem(st, { name, kind, accounts = [] } = {}) {
  const match = st.iban ? accounts.find((a) => a.iban && a.iban === st.iban) : null;
  return {
    key: `i${++seq}`, name: name || "", kind, st,
    accountId: match?.id || "",                 // "" = new account
    newAccount: { name: defaultName(st), kind: "giro" },
    rows: st.rows.map((r, i) => ({ key: `r${i}`, ...r, valuta: r.valuta || r.date, skip: false, invalid: "" })),
  };
}

function defaultName(st) {
  const bank = st.bank ? st.bank[0].toUpperCase() + st.bank.slice(1) : "Account";
  return st.iban ? `${bank} ${st.iban.slice(-4)}` : bank;
}

/** → { rows: [{ row, txn, status: "new" | "duplicate" | "skip" | "invalid" }], counts, check, chain } */
export function planItem(item, doc) {
  const account = doc?.id || "new";
  const currency = doc?.currency || item.st.currency;
  const live = [];
  for (const row of item.rows) {
    if (row.skip) continue;
    if (row.invalid) continue;
    const { txn } = normalize(row, { account, currency, src: item.st.format });
    if (txn) live.push({ row, txn });
  }
  const plan = planImport(Object.values(doc?.txns || {}), live.map((x) => x.txn));
  const byRow = new Map(live.map((x, i) => [x.row.key, plan.rows[i]]));
  const rows = item.rows.map((row) => {
    if (row.skip) return { row, status: "skip" };
    if (row.invalid) return { row, status: "invalid" };
    const p = byRow.get(row.key);
    return p ? { row, txn: p.txn, status: p.status } : { row, status: "invalid" };
  });
  const amounts = item.rows.filter((r) => !r.skip && !r.invalid).map((r) => r.amount);
  const check = checkBalance({ opening: item.st.opening, closing: item.st.closing, amounts });
  const counts = { new: plan.add.length, duplicate: plan.duplicates.length, skip: item.rows.filter((r) => r.skip).length, invalid: item.rows.filter((r) => r.invalid).length };
  return { rows, counts, check, chain: chainNote(doc, item.st), plan };
}

/** The opening balance should equal the closing balance of the stored statement just before. */
export function chainNote(doc, st) {
  if (!doc || st.opening == null || !st.from) return null;
  const prev = (doc.statements || []).filter((s) => s.to && s.to < st.from && s.closing != null).sort((a, b) => b.to.localeCompare(a.to))[0];
  if (!prev) return null;
  return prev.closing === st.opening ? "ok" : "gap";
}

/** Apply the item to a copy of an account's data ({ txns, statements, ... }); returns { added, duplicates }. */
export function mergeItem(data, item, doc, { by = "", at = new Date().toISOString() } = {}) {
  const p = planItem(item, { ...doc, txns: data.txns, statements: data.statements });
  for (const t of p.plan.add) data.txns[t.id] = t;
  const amounts = item.rows.filter((r) => !r.skip && !r.invalid).map((r) => r.amount);
  const id = hash(`${doc.id}|${item.st.from}|${item.st.to}|${item.st.opening}|${item.st.closing}|${amounts.length}`);
  if (!data.statements.some((s) => s.id === id)) {
    data.statements.push({ id, at, by, format: item.st.format, from: item.st.from, to: item.st.to, opening: item.st.opening, closing: item.st.closing, count: amounts.length, added: p.plan.add.length, check: p.check.state });
  }
  return { added: p.plan.add.length, duplicates: p.plan.duplicates.length };
}

// Checks for what the browser sends. The server never trusts the client's shape: every transaction is
// re-validated, and fields are cut to length, so a broken or hostile client cannot corrupt an account.

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const str = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validIso = (s) => { if (!ISO.test(s)) return false; const d = new Date(`${s}T00:00:00Z`); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };

export const KINDS = ["giro", "savings", "card", "depot"];
export const LIMITS = { txns: 100_000, statements: 2_000, rules: 1_000, dismissed: 5_000 };

export function checkMeta(m, { partial = false } = {}) {
  if (!isObj(m)) throw new Error("Bad account");
  const out = {};
  if (!partial || m.name !== undefined) { out.name = str(m.name, 80); if (!out.name) throw new Error("The account needs a name"); }
  if (!partial || m.bank !== undefined) out.bank = str(m.bank, 40);
  if (!partial || m.kind !== undefined) { out.kind = KINDS.includes(m.kind) ? m.kind : "giro"; }
  if (!partial || m.currency !== undefined) { out.currency = /^[A-Z]{3}$/.test(m.currency) ? m.currency : "EUR"; }
  if (!partial || m.iban !== undefined) { out.iban = str(m.iban, 40).replace(/\s+/g, "").toUpperCase(); if (out.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(out.iban)) throw new Error("That does not look like an IBAN"); }
  return out;
}

export function checkTxn(id, t, account) {
  if (!isObj(t) || t.id !== id || !/^[a-f0-9]{16}$/.test(id)) throw new Error("Broken booking entry");
  if (t.account !== account.id) throw new Error("Booking belongs to another account");
  if (!validIso(t.date) || (t.valuta && !validIso(t.valuta))) throw new Error("Booking with a bad date");
  if (!Number.isSafeInteger(t.amount)) throw new Error("Booking amounts must be whole cents");
  if (t.currency !== account.currency) throw new Error("Booking currency differs from the account");
  return {
    id, account: account.id, date: t.date, valuta: t.valuta || t.date, amount: t.amount, currency: account.currency,
    payee: str(t.payee, 160), purpose: str(t.purpose, 600), type: str(t.type, 80), iban: str(t.iban, 40), ref: str(t.ref, 80),
    src: str(t.src, 30), cat: t.cat ? str(t.cat, 40) : null, note: str(t.note, 300),
    ...(isObj(t.link) && t.link.id ? { link: { src: str(t.link.src, 20), id: str(t.link.id, 40), title: str(t.link.title, 120) } } : {}),
  };
}

export function checkData(body, account) {
  if (!isObj(body)) throw new Error("Bad data");
  if (!isObj(body.txns) || Object.keys(body.txns).length > LIMITS.txns) throw new Error("Bookings missing or too many");
  const txns = {};
  for (const [id, t] of Object.entries(body.txns)) txns[id] = checkTxn(id, t, account);
  const list = (x, max, what) => { if (x === undefined) return []; if (!Array.isArray(x) || x.length > max) throw new Error(`Bad ${what}`); return x; };
  const statements = list(body.statements, LIMITS.statements, "statements").map((s) => {
    if (!isObj(s)) throw new Error("Bad statement entry");
    const n = (v) => (Number.isSafeInteger(v) ? v : null);
    return { id: str(s.id, 40), at: str(s.at, 30), by: str(s.by, 60), format: str(s.format, 30), from: validIso(s.from) ? s.from : null, to: validIso(s.to) ? s.to : null,
      opening: n(s.opening), closing: n(s.closing), count: n(s.count) ?? 0, added: n(s.added) ?? 0, check: ["ok", "mismatch", "unchecked"].includes(s.check) ? s.check : "unchecked" };
  });
  const rules = list(body.rules, LIMITS.rules, "rules").map((r) => {
    if (!isObj(r) || !r.cat) throw new Error("Bad rule");
    return { id: str(r.id, 40), cat: str(r.cat, 40), match: str(r.match, 120).toLowerCase(), field: ["any", "payee", "purpose"].includes(r.field) ? r.field : "any", sign: ["any", "in", "out"].includes(r.sign) ? r.sign : "any" };
  });
  const customCats = list(body.categories, 100, "categories").map((c) => ({ id: str(c.id, 40), name: str(c.name, 40), color: str(c.color, 20) }));
  const dismissed = isObj(body.dismissed) ? Object.fromEntries(Object.entries(body.dismissed).slice(0, LIMITS.dismissed).map(([k, v]) => [str(k, 120), str(v, 30)])) : {};
  return { txns, statements, rules, categories: customCats, dismissed };
}

// Categories and the rule set (pure, tested). A booking's category is COMPUTED, never stored by rules:
// changing a rule re-sorts everything. Order of precedence:
//   1. txn.cat            the user chose it for this one booking
//   2. user rules         doc.rules of all loaded accounts, the newest first
//   3. own transfer       the counterparty IBAN belongs to one of the user's accounts
//   4. built-in rules     keywords below (German and English)
//   5. fallback           "income" / "other"
// "transfer" is not income or spending: the overview leaves it out.

export const DEFAULT_CATEGORIES = [
  { id: "salary", name: "Salary", income: true },
  { id: "income", name: "Other Income", income: true },
  { id: "housing", name: "Housing" },
  { id: "utilities", name: "Utilities" },
  { id: "groceries", name: "Groceries" },
  { id: "dining", name: "Dining Out" },
  { id: "transport", name: "Transport" },
  { id: "shopping", name: "Shopping" },
  { id: "health", name: "Health" },
  { id: "insurance", name: "Insurance" },
  { id: "subscriptions", name: "Subscriptions" },
  { id: "leisure", name: "Leisure" },
  { id: "travel", name: "Travel" },
  { id: "cash", name: "Cash" },
  { id: "fees", name: "Fees" },
  { id: "taxes", name: "Taxes" },
  { id: "transfer", name: "Transfers" },
  { id: "other", name: "Other" },
];

/** [category, sign ("any"|"in"|"out"), keywords]: a keyword matches inside payee + purpose + booking type (lower case). */
const BUILTIN = [
  ["salary", "in", ["gehalt", "lohn", "bezüge", "salary", "payroll", "besoldung"]],
  ["income", "in", ["erstattung", "rückzahlung", "zinsen", "dividende", "kindergeld", "refund", "interest"]],
  ["transfer", "any", ["eigenes tagesgeld", "eigenes girokonto", "umbuchung", "sparrate", "eigenübertrag", "own account"]],
  ["housing", "out", ["miete", "hausverwaltung", "hausgeld", "nebenkosten", "darlehen", "baufinanz", "rent"]],
  ["utilities", "out", ["stadtwerke", "strom", "gas ", "wasser", "internet", "telekom", "vodafone", "o2 ", "mobilfunk", "rundfunk", "beitragsservice", "netzkom"]],
  ["insurance", "out", ["versicherung", "haftpflicht", "hausrat", "krankenkasse", "insurance", "allianz"]],
  ["subscriptions", "out", ["abo ", "streambox", "netflix", "spotify", "disney", "prime video", "cloudspeicher", "icloud", "google one", "subscription"]],
  ["leisure", "out", ["fitplus", "fitness", "studio", "kino", "verein", "mitgliedsbeitrag", "theater", "museum", "konzert", "cinema"]],
  ["health", "out", ["apotheke", "arzt", "zahnarzt", "praxis", "klinik", "optiker", "pharmacy"]],
  ["groceries", "out", ["markt", "bäckerei", "biohof", "supermarkt", "edeka", "rewe", "aldi", "lidl", "penny", "netto", "drogerie", "dm ", "rossmann", "grocer"]],
  ["dining", "out", ["pizzeria", "restaurant", "cafe", "café", "bistro", "imbiss", "lieferando", "mcdonald", "burger", "kantine"]],
  ["transport", "out", ["tankstelle", "aral", "shell", "esso", "deutsche bahn", "db vertrieb", "bahn", "parkhaus", "parken", "taxi", "bvg", "mvv", "hvv", "nahverkehr", "fuel"]],
  ["travel", "out", ["hotel", "booking", "airbnb", "lufthansa", "flug", "airline", "ferien"]],
  ["cash", "out", ["bargeld", "geldautomat", "auszahlung", "atm", "cash"]],
  ["fees", "out", ["entgelt", "gebühr", "kontoführung", "provision", "fee", "charge"]],
  ["taxes", "out", ["finanzamt", "steuer", "gewerbe", "tax"]],
  ["shopping", "out", ["online shop", "amazon", "paypal", "ebay", "zalando", "otto", "ikea", "spielwaren", "bestellung", "order"]],
];

const clean = (s) => String(s || "").toLowerCase();

/** What a rule is matched against. */
function haystack(txn, field) {
  if (field === "payee") return clean(txn.payee);
  if (field === "purpose") return clean(txn.purpose);
  return `${clean(txn.payee)} ${clean(txn.purpose)} ${clean(txn.type)}`;
}
const signOk = (sign, amount) => sign === "any" || !sign || (sign === "in" ? amount > 0 : amount < 0);

function matchesRule(txn, r) {
  const m = clean(r.match).trim();
  return !!m && signOk(r.sign, txn.amount) && haystack(txn, r.field || "any").includes(m);
}

/** All categories: built-in plus the user's own ({ id, name }), as { id, name, income?, custom? }. */
export function allCategories(docs) {
  const out = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => c.id));
  for (const d of Object.values(docs || {})) for (const c of d.categories || []) if (c.id && c.name && !seen.has(c.id)) { seen.add(c.id); out.push({ id: c.id, name: c.name, custom: true }); }
  return out;
}

/** Rules of the accounts listed after `accountId` rank above its own rules (allRules reverses the whole list). */
export function rulesAbove(docs, accountId) {
  const list = Object.values(docs || {});
  const i = list.findIndex((d) => d.id === accountId);
  return list.slice(i + 1).reverse().flatMap((d) => [...(d.rules || [])].reverse().map((r) => ({ ...r, account: d.id })));
}

/** User rules of all accounts, the newest (last saved) first so a later rule beats an earlier one. */
export function allRules(docs) {
  const out = [];
  for (const d of Object.values(docs || {})) for (const r of d.rules || []) out.push({ ...r, account: d.id });
  return out.reverse();
}

/** IBANs of the user's own accounts (counterparty of an internal transfer). */
export const ownIbans = (docs) => new Set(Object.values(docs || {}).map((d) => d.iban).filter(Boolean));

/** The category id of one booking. ctx: { rules (newest first), own (Set of IBANs) }. */
export function categorize(txn, ctx = {}) {
  if (txn.cat) return txn.cat;
  for (const r of ctx.rules || []) if (matchesRule(txn, r)) return r.cat;
  if (txn.iban && ctx.own?.has(String(txn.iban).replace(/\s+/g, "").toUpperCase())) return "transfer";
  for (const [cat, sign, words] of BUILTIN) {
    if (!signOk(sign, txn.amount)) continue;
    const hay = `${haystack(txn, "any")} `;
    if (words.some((w) => hay.includes(w))) return cat;
  }
  return txn.amount > 0 ? "income" : "other";
}

/** Context for categorize() from the loaded documents. */
export const categoryContext = (docs) => ({ rules: allRules(docs), own: ownIbans(docs) });

/** The part of the payee that identifies "similar bookings": lower case, no digits or reference noise. */
export function payeeKey(txn) {
  const base = clean(txn.payee || txn.purpose || "");
  return base.replace(/[0-9]+/g, " ").replace(/[^a-zäöüß& ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 4).join(" ");
}

/** A rule for "remember for similar bookings": same payee, same direction. */
export function ruleFromTxn(txn, cat, id) {
  return { id, cat, match: payeeKey(txn), field: txn.payee ? "payee" : "purpose", sign: txn.amount > 0 ? "in" : "out" };
}

export const countMatches = (txns, rule) => txns.filter((x) => matchesRule(x, rule)).length;
export { matchesRule };

/** Uncategorised = fell through to the fallback. */
export const isUncategorised = (txn, ctx) => { const c = categorize(txn, ctx); return c === "other" || c === "income"; };

/**
 * The data change for "this booking belongs to <cat>" (edits the account's data copy in place).
 *  - remember: add a rule for similar bookings (replacing an older rule for the same payee) instead of
 *    marking this single booking; the booking only gets an explicit category when the rule would not win
 *    (a newer rule of another account matches first).
 *  - otherwise the booking is marked; choosing what the rules would give anyway clears the mark.
 * opts: { remember, newName (create the custom category `cat` with this name), ruleId, above (rules of other
 * accounts that rank above this account's own, see rulesAbove), own (Set of IBANs) }.
 */
export function applyChoice(data, txn, cat, opts = {}) {
  const { remember = false, newName = "", ruleId = "", above = [], own } = opts;
  if (newName) {
    data.categories ||= [];
    if (!data.categories.some((c) => c.id === cat)) data.categories.push({ id: cat, name: newName, color: "" });
  }
  const stored = data.txns[txn.id];
  if (!stored) return;
  data.rules ||= [];
  if (remember && payeeKey(txn)) {
    const rule = ruleFromTxn(txn, cat, ruleId);
    data.rules = data.rules.filter((r) => !(r.match === rule.match && r.field === rule.field && r.sign === rule.sign));
    data.rules.push(rule);
    delete stored.cat;
    const ctx = { rules: [...above, ...[...data.rules].reverse()], own };
    if (categorize(stored, ctx) !== cat) stored.cat = cat;
    return;
  }
  delete stored.cat;
  const auto = categorize(stored, { rules: [...above, ...[...data.rules].reverse()], own });
  if (auto !== cat) stored.cat = cat;
}

/** Back to automatic categorisation for one booking. */
export function clearChoice(data, txnId) { if (data.txns[txnId]) delete data.txns[txnId].cat; }

/** A custom category id from its name (stable, ASCII, collision-free against the existing ids). */
export function customId(name, existing) {
  const base = `c_${String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "x"}`;
  let id = base, n = 2;
  while (existing.has(id)) id = `${base}_${n++}`;
  return id;
}

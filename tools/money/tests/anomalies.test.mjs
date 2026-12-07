import test from "node:test";
import assert from "node:assert/strict";
import { detectAnomalies, dismissedIds, splitDismissed } from "../js/model/anomalies.js";
import { annotate } from "../js/model/stats.js";
import { addMonths, addDays } from "../js/model/dates.js";
import { makeSample } from "../js/data/sample.js";
import { categoryContext } from "../js/model/categories.js";

let n = 0;
const tx = (o) => ({ id: `t${String(++n).padStart(14, "0")}`, account: "a", currency: "EUR", amount: -1000, payee: "", purpose: "", type: "", iban: "", ...o });
const doc = (o = {}) => ({ id: "a", kind: "giro", currency: "EUR", statements: [], txns: {}, dismissed: {}, ...o });
const run = (list, docs = [doc()]) => detectAnomalies(annotate(list, {}), docs);
const kinds = (a) => a.map((x) => x.kind);
// ~30 ordinary grocery bookings over 8 months, the last of them on `lastDate`
const groceries = (extra = []) => {
  const list = [];
  for (let i = 0; i < 30; i++) list.push(tx({ payee: "MusterMarkt", amount: -(1500 + (i * 977) % 4500), date: addDays("2026-01-03", i * 7) }));
  return [...list, ...extra];
};

test("a booking far above the category's usual is flagged with the typical value; ordinary ones are not", () => {
  assert.deepEqual(run(groceries()), []);
  const big = tx({ payee: "MusterMarkt", amount: -31250, date: "2026-08-10" });
  const [a, ...rest] = run(groceries([big]));
  assert.equal(rest.length, 0);
  assert.deepEqual([a.kind, a.level, a.amount, a.txnIds[0]], ["high", "warn", 31250, big.id]);
  assert.ok(a.typical > 1500 && a.typical < 6000);
});

test("high bookings: not for housing, not for small amounts, not for old ones, not without history", () => {
  const rent = Array.from({ length: 10 }, (_, i) => tx({ payee: "Hausverwaltung", purpose: "Miete", amount: i === 9 ? -300000 : -98000, date: addMonths("2026-01-01", i) }));
  assert.ok(!kinds(run(rent)).includes("high"));
  const cheap = Array.from({ length: 12 }, (_, i) => tx({ payee: "Kiosk", amount: i === 11 ? -2400 : -300, date: addDays("2026-01-01", i * 9) }));
  assert.deepEqual(run(cheap), [], "under 50 € is never worth an alert");
  assert.deepEqual(run(groceries([tx({ payee: "MusterMarkt", amount: -31250, date: "2026-02-01" })])), [], "older than 90 days at the newest booking");
  assert.deepEqual(run([tx({ payee: "MusterMarkt", amount: -31250, date: "2026-08-10" })]), []);
});

test("double charge: same payee and amount within two days; not coffee, not far apart, not different amounts", () => {
  const two = [tx({ payee: "Online Shop", amount: -4990, date: "2026-11-20" }), tx({ payee: "Online Shop", amount: -4990, date: "2026-11-20" })];
  const [a] = run(two);
  assert.deepEqual([a.kind, a.count, a.amount, a.txnIds.length], ["double", 2, 4990, 2]);
  assert.equal(run([two[0], tx({ payee: "Online Shop", amount: -4990, date: "2026-11-22" })]).length, 1);
  assert.deepEqual(run([two[0], tx({ payee: "Online Shop", amount: -4990, date: "2026-11-25" })]), []);
  assert.deepEqual(run([tx({ payee: "Cafe", amount: -250, date: "2026-11-20" }), tx({ payee: "Cafe", amount: -250, date: "2026-11-20" })]), []);
  assert.deepEqual(run([two[0], tx({ payee: "Online Shop", amount: -5000, date: "2026-11-20" })]), []);
});

test("fees: one alert per booking, one per series when the fee recurs; old ones are left out", () => {
  const one = tx({ payee: "Sparkasse", purpose: "Entgelt Auslandseinsatz", amount: -175, date: "2026-11-22" });
  const old = tx({ payee: "Sparkasse", purpose: "Entgelt Kreditkarte", amount: -490, date: "2026-02-04" });
  assert.deepEqual(run([one, old]).map((a) => [a.kind, a.amount, a.recurring]), [["fee", 175, false]]);
  const monthlyFee = Array.from({ length: 5 }, (_, i) => tx({ payee: "Sparkasse", purpose: "Kontoführung", amount: -599, date: addMonths("2026-07-01", i) }));
  const r = run(monthlyFee);
  assert.deepEqual([r.length, r[0].kind, r[0].recurring, r[0].perYear], [1, "fee", true, 599 * 12]);
});

test("price increase and new recurring cost", () => {
  const sub = Array.from({ length: 8 }, (_, i) => tx({ payee: "StreamBox", purpose: "Abo", amount: i < 5 ? -999 : -1299, date: addMonths("2026-01-12", i) }));
  const old = [tx({ payee: "Hausverwaltung", amount: -98000, date: "2025-06-01", purpose: "Miete" })];
  const p = run([...old, ...sub]).find((a) => a.kind === "price");
  assert.deepEqual([p.from, p.to, p.perYearMore, p.date], [999, 1299, 3600, "2026-06-12"]);
  const fresh = Array.from({ length: 3 }, (_, i) => tx({ payee: "NeuAbo GmbH", purpose: "Abo", amount: -799, date: addMonths("2026-05-02", i) }));
  const [nw] = run([...old, ...fresh], [doc()]).filter((a) => a.kind === "new");
  assert.deepEqual([nw.payee, nw.amount, nw.perMonth, nw.interval], ["NeuAbo GmbH", 799, 799, "monthly"]);
  assert.ok(!run(fresh).some((a) => a.kind === "new"), "a freshly imported account has no history: nothing is 'new'");
});

test("balance: overdraft is an error, a balance below next month's fixed costs a warning, no statement balance no verdict", () => {
  const rent = Array.from({ length: 5 }, (_, i) => tx({ payee: "Hausverwaltung", purpose: "Miete", amount: -98000, date: addMonths("2026-07-01", i) }));
  const docOf = (closing, list) => doc({ statements: [{ from: "2026-07-01", to: "2026-11-30", opening: 0, closing }], txns: Object.fromEntries(list.map((t) => [t.id, t])) });
  const low = detectAnomalies(annotate(rent, {}), [docOf(50000, rent)]);
  assert.deepEqual(low.map((a) => [a.kind, a.level, a.amount, a.fixed]), [["low", "warn", 50000, 98000]]);
  const over = detectAnomalies(annotate(rent, {}), [docOf(-12000, rent)]);
  assert.deepEqual(over.map((a) => [a.kind, a.level]), [["overdraft", "error"]]);
  assert.equal(over[0].amount > 0, true);
  assert.deepEqual(detectAnomalies(annotate(rent, {}), [docOf(500000, rent)]), []);
  assert.deepEqual(detectAnomalies(annotate(rent, {}), [doc({ txns: Object.fromEntries(rent.map((t) => [t.id, t])) })]), []);
});

test("alerts are stable across runs, sorted by seriousness, and dismissals split them", () => {
  const list = [tx({ payee: "Online Shop", amount: -4990, date: "2026-11-20" }), tx({ payee: "Online Shop", amount: -4990, date: "2026-11-20" }), tx({ payee: "Sparkasse", purpose: "Entgelt", amount: -175, date: "2026-11-22" })];
  const a = run(list), b = run([...list].reverse());
  assert.deepEqual(a.map((x) => x.id), b.map((x) => x.id));
  assert.deepEqual(kinds(a), ["double", "fee"]);
  assert.ok(a.every((x) => x.id.length < 100));
  const ids = dismissedIds([doc({ dismissed: { [a[0].id]: "2026-12-01" } })], [a[1].id]);
  const { open, dismissed } = splitDismissed(a, ids);
  assert.deepEqual([open.length, dismissed.length], [0, 2]);
  assert.deepEqual(splitDismissed(a, new Set()).open.length, 2);
});

test("sample data: exactly the four planted anomalies", () => {
  const s = makeSample();
  const docs = s.accounts.map((a) => ({ ...a, txns: Object.fromEntries(s.txns.filter((t) => t.account === a.id).map((t) => [t.id, t])), statements: [{ from: "2025-10-01", to: "2026-11-30", opening: a.opening, closing: a.balance }], dismissed: {} }));
  const rows = annotate(s.txns, categoryContext(Object.fromEntries(docs.map((d) => [d.id, d]))));
  assert.deepEqual(kinds(detectAnomalies(rows, docs)).sort(), ["double", "fee", "high", "price"]);
});

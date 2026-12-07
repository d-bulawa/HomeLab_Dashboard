import test from "node:test";
import assert from "node:assert/strict";
import { categorize, categoryContext, payeeKey, ruleFromTxn, countMatches, allCategories, allRules } from "../js/model/categories.js";
import { annotate, filterRows, totals, byMonth, byCategory, topN, balanceSeries, monthEndBalances, periodRange, latestDate, mainCurrency } from "../js/model/stats.js";
import { makeSample } from "../js/data/sample.js";

const tx = (o) => ({ id: "x", date: "2026-03-05", amount: -1000, payee: "", purpose: "", type: "", iban: "", currency: "EUR", ...o });

test("built-in rules: German and English keywords, direction matters", () => {
  const c = {};
  assert.equal(categorize(tx({ payee: "MusterMarkt Nord", purpose: "Kartenzahlung" }), c), "groceries");
  assert.equal(categorize(tx({ payee: "Apotheke am Markt" }), c), "health");
  assert.equal(categorize(tx({ payee: "Beispiel GmbH", purpose: "Gehalt 03/2026", amount: 285000 }), c), "salary");
  assert.equal(categorize(tx({ payee: "Hausverwaltung", purpose: "Miete 03" }), c), "housing");
  assert.equal(categorize(tx({ payee: "Finanzamt", purpose: "Erstattung", amount: 5000 }), c), "income");   // in: a refund, not a tax payment
  assert.equal(categorize(tx({ payee: "Unbekannt AG", amount: -500 }), c), "other");
  assert.equal(categorize(tx({ payee: "Unbekannt AG", amount: 500 }), c), "income");
});

test("precedence: own choice > user rule (newest first) > own transfer > built-in", () => {
  const rules = [{ id: "r2", cat: "leisure", match: "musterm", field: "payee", sign: "out" }, { id: "r1", cat: "shopping", match: "musterm", field: "payee", sign: "out" }];
  const own = new Set(["DE02120300000000202051"]);
  const t = tx({ payee: "MusterMarkt Nord" });
  assert.equal(categorize(t, { rules, own }), "leisure");
  assert.equal(categorize({ ...t, cat: "dining" }, { rules, own }), "dining");
  assert.equal(categorize(tx({ payee: "Spar", iban: "de02 1203 0000 0000 2020 51" }), { own }), "transfer");
  assert.equal(categorize(tx({ payee: "MusterMarkt Nord", amount: 500 }), { rules }), "income");   // rule is for expenses only
});

test("a rule from a booking matches similar ones, not other payees or the other direction", () => {
  const t = tx({ payee: "Online Shop Beispiel 4711", purpose: "Bestellung 778812" });
  const r = ruleFromTxn(t, "leisure", "r1");
  assert.equal(r.match, "online shop beispiel");
  const list = [t, tx({ payee: "Online Shop Beispiel 9", purpose: "x" }), tx({ payee: "Online Shop Beispiel", amount: 900 }), tx({ payee: "Other" })];
  assert.equal(countMatches(list, r), 2);
  assert.equal(payeeKey(tx({ payee: "REWE Markt GmbH 1234 Köln" })), "rewe markt gmbh köln");
});

test("custom categories and rules of all accounts are merged, newest rule first", () => {
  const docs = { a: { id: "a", categories: [{ id: "c_pets", name: "Pets" }], rules: [{ id: "1", cat: "c_pets", match: "tierarzt" }] }, b: { id: "b", rules: [{ id: "2", cat: "health", match: "x" }] } };
  assert.ok(allCategories(docs).some((c) => c.id === "c_pets" && c.custom));
  assert.deepEqual(allRules(docs).map((r) => r.id), ["2", "1"]);
  assert.equal(categorize(tx({ payee: "Tierarzt Dr. Muster" }), categoryContext(docs)), "c_pets");
});

const rows = (list) => annotate(list, {});

test("totals leave out own transfers; byMonth fills empty months", () => {
  const r = rows([tx({ amount: 285000, payee: "Gehalt", date: "2026-01-28" }), tx({ amount: -20000, payee: "Eigenes Tagesgeld", date: "2026-01-02" }), tx({ amount: -5000, payee: "MusterMarkt", date: "2026-03-04" })]);
  assert.deepEqual(totals(r), { income: 285000, expenses: 5000, net: 280000, count: 2 });
  const m = byMonth(r);
  assert.deepEqual(m.map((x) => x.ym), ["2026-01", "2026-02", "2026-03"]);
  assert.deepEqual(m.map((x) => [x.income, x.expenses]), [[285000, 0], [0, 0], [0, 5000]]);
  assert.equal(byMonth(r, "2025-12-01", "2026-01-31").length, 2);
});

test("byCategory sums expenses, sorted, shares add up; topN folds the rest", () => {
  const r = rows([tx({ payee: "MusterMarkt", amount: -3000 }), tx({ payee: "MusterMarkt", amount: -1000 }), tx({ payee: "Kino", amount: -2000 }), tx({ payee: "Hotel", amount: -500 }), tx({ payee: "Gehalt", amount: 9999 })]);
  const c = byCategory(r, "out");
  assert.deepEqual(c.map((x) => [x.cat, x.total]), [["groceries", 4000], ["leisure", 2000], ["travel", 500]]);
  assert.ok(Math.abs(c.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  const t = topN(c, 2);
  assert.deepEqual(t.map((x) => x.cat), ["groceries", "__rest"]);
  assert.equal(t[1].total, 2500);
  assert.deepEqual(byCategory(r, "in").map((x) => x.cat), ["salary"]);
});

test("period presets count back from the newest booking", () => {
  assert.equal(latestDate([{ date: "2026-11-30" }, { date: "2026-02-01" }]), "2026-11-30");
  assert.deepEqual(periodRange("latest", "2026-11-14"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(periodRange("3m", "2026-11-14"), { from: "2026-09-01", to: "2026-11-30" });
  assert.deepEqual(periodRange("12m", "2026-02-14"), { from: "2025-03-01", to: "2026-02-28" });
  assert.deepEqual(periodRange("ytd", "2026-11-14"), { from: "2026-01-01", to: "2026-11-30" });
  assert.deepEqual(periodRange("all", "2026-11-14"), { from: null, to: null });
  assert.deepEqual(periodRange("custom", null, { from: "2026-01-01", to: "2026-01-31" }), { from: "2026-01-01", to: "2026-01-31" });
});

test("filterRows: period, category, search; transfers hidden unless asked for", () => {
  const r = rows([tx({ payee: "MusterMarkt", date: "2026-03-01" }), tx({ payee: "Kino", date: "2026-04-01" }), tx({ payee: "Eigenes Girokonto", date: "2026-04-02" })]);
  assert.equal(filterRows(r, { from: "2026-04-01" }).length, 1);
  assert.equal(filterRows(r, { cats: new Set(["groceries"]) }).length, 1);
  assert.equal(filterRows(r, { q: "kino" }).length, 1);
  assert.equal(filterRows(r, { transfers: true }).length, 3);
  assert.equal(filterRows(r, { cats: new Set(["transfer"]) }).length, 1);
});

test("balance curve is anchored on the newest statement closing balance", () => {
  const d = { id: "a", currency: "EUR", statements: [{ from: "2026-01-01", to: "2026-01-31", opening: 1000, closing: 4000 }], txns: {
    1: tx({ id: "1", date: "2026-01-10", amount: 3000 }), 2: tx({ id: "2", date: "2026-01-31", amount: 0 }), 3: tx({ id: "3", date: "2026-02-05", amount: -500 }) } };
  const { points, estimated } = balanceSeries([d]);
  assert.equal(estimated, false);
  assert.deepEqual(points.map((p) => p.balance), [4000, 4000, 3500]);
  assert.deepEqual(monthEndBalances(points), [{ ym: "2026-01", balance: 4000 }, { ym: "2026-02", balance: 3500 }]);
  const noAnchor = balanceSeries([{ id: "b", txns: { 1: tx({ id: "1", amount: 100 }) } }]);
  assert.equal(noAnchor.estimated, true);
  assert.equal(balanceSeries([d, { id: "c", openingBalance: 100, txns: { 1: tx({ id: "1", date: "2026-02-01", amount: 50 }) } }]).points.at(-1).balance, 3500 + 150);
});

test("sample data: every account ends at its stated balance, categories look sensible", () => {
  const s = makeSample();
  const docs = Object.fromEntries(s.accounts.map((a) => [a.id, { ...a, statements: [{ from: "2025-10-01", to: "2026-11-30", opening: a.opening, closing: a.balance }], txns: Object.fromEntries(s.txns.filter((t) => t.account === a.id).map((t) => [t.id, t])) }]));
  for (const d of Object.values(docs)) assert.equal(balanceSeries([d]).points.at(-1).balance, d.balance);
  const cat = byCategory(annotate(s.txns, categoryContext(docs)), "out");
  assert.ok(cat.length >= 8 && cat[0].cat === "housing");
  assert.ok(!cat.some((c) => c.cat === "other"), "nothing in the sample should fall through");
  assert.equal(mainCurrency(Object.values(docs)).skipped.length, 0);
});

import { applyChoice, clearChoice, customId } from "../js/model/categories.js";

test("applyChoice: one booking, or a rule for similar ones; choosing the automatic result clears the mark", () => {
  const mk = () => ({ txns: { a: tx({ id: "a", payee: "Online Shop Beispiel 1", purpose: "x" }), b: tx({ id: "b", payee: "Online Shop Beispiel 2" }) }, rules: [], categories: [] });
  let d = mk();
  applyChoice(d, d.txns.a, "leisure");
  assert.equal(d.txns.a.cat, "leisure"); assert.equal(d.rules.length, 0);
  applyChoice(d, d.txns.a, "shopping");             // that is what the built-in rules say: no mark needed
  assert.equal(d.txns.a.cat, undefined);
  d = mk();
  applyChoice(d, d.txns.a, "leisure", { remember: true, ruleId: "r1" });
  assert.equal(d.txns.a.cat, undefined);            // the rule covers it
  assert.equal(categorize(d.txns.b, { rules: d.rules }), "leisure");
  applyChoice(d, d.txns.a, "dining", { remember: true, ruleId: "r2" });
  assert.equal(d.rules.length, 1, "same payee: the rule is replaced, not duplicated");
  assert.equal(categorize(d.txns.b, { rules: d.rules }), "dining");
  // a rule of another account that ranks above wins: the booking then gets an explicit category
  d = mk();
  applyChoice(d, d.txns.a, "dining", { remember: true, ruleId: "r3", above: [{ id: "z", cat: "travel", match: "online shop", field: "payee", sign: "out" }] });
  assert.equal(d.txns.a.cat, "dining");
  // new custom category
  d = mk();
  applyChoice(d, d.txns.a, "c_pets", { newName: "Pets" });
  assert.deepEqual(d.categories.map((c) => c.id), ["c_pets"]); assert.equal(d.txns.a.cat, "c_pets");
  clearChoice(d, "a"); assert.equal(d.txns.a.cat, undefined);
  assert.equal(customId("Haustiere & Co", new Set()), "c_haustiere_co");
  assert.equal(customId("Pets", new Set(["c_pets"])), "c_pets_2");
});

import { niceTicks } from "../js/model/stats.js";
import { buildView, DEFAULT_FILTERS, activeFilterCount } from "../js/model/view.js";

test("niceTicks: round steps that cover the range", () => {
  assert.deepEqual(niceTicks(0, 285000, 4), [0, 100000, 200000, 300000]);
  assert.deepEqual(niceTicks(0, 0), [0, 1]);
  const t = niceTicks(-12000, 47000, 4);
  assert.ok(t[0] <= -12000 && t.at(-1) >= 47000 && t.includes(0));
});

test("buildView: selection, one currency, period from the newest booking, category filter", () => {
  const s = makeSample();
  const docs = Object.fromEntries(s.accounts.map((a) => [a.id, { ...a, role: "owner", txns: Object.fromEntries(s.txns.filter((t) => t.account === a.id).map((t) => [t.id, t])) }]));
  docs.a_save.currency = "USD";
  const all = buildView({ docs }, { ...DEFAULT_FILTERS, period: "all" });
  assert.equal(all.currency, "EUR"); assert.deepEqual(all.skipped.map((d) => d.id), ["a_save"]);
  assert.ok(all.all.every((r) => r.account !== "a_save"));
  const latest = buildView({ docs }, { ...DEFAULT_FILTERS, period: "latest" });
  assert.deepEqual(latest.range, { from: "2026-11-01", to: "2026-11-30" });
  assert.ok(latest.rows.length > 0 && latest.rows.every((r) => r.date.startsWith("2026-11")));
  const groc = buildView({ docs }, { ...DEFAULT_FILTERS, period: "latest", cats: ["groceries"] });
  assert.ok(groc.rows.length && groc.rows.every((r) => r.category === "groceries"));
  assert.equal(groc.periodRows.length, latest.periodRows.length, "category chart keeps all categories of the period");
  const one = buildView({ docs }, { ...DEFAULT_FILTERS, period: "all", accountIds: ["a_com"] });
  assert.ok(one.all.every((r) => r.account === "a_com"));
  assert.equal(activeFilterCount({ ...DEFAULT_FILTERS, period: "all", cats: ["x"], accountIds: ["a"] }), 3);
  assert.equal(activeFilterCount(DEFAULT_FILTERS), 0);
});

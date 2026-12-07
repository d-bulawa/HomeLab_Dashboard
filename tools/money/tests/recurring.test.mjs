import test from "node:test";
import assert from "node:assert/strict";
import { detectRecurring, recurringTotals, upcoming, purposeKey, perMonth, INTERVALS } from "../js/model/recurring.js";
import { annotate, latestDate } from "../js/model/stats.js";
import { categoryContext } from "../js/model/categories.js";
import { addMonths, addDays } from "../js/model/dates.js";
import { makeSample } from "../js/data/sample.js";

let n = 0;
const tx = (o) => ({ id: `t${String(++n).padStart(14, "0")}`, account: "a", currency: "EUR", amount: -1000, payee: "", purpose: "", type: "", iban: "", ...o });
const monthly = (payee, amount, start, count, o = {}) => Array.from({ length: count }, (_, i) => tx({ payee, amount: typeof amount === "function" ? amount(i) : amount, date: addMonths(start, i), purpose: `Beitrag ${i + 1}/2026`, ...o }));
const run = (list, anchor) => detectRecurring(annotate(list, {}), anchor || latestDate(list));

test("monthly series: interval, amount, cost per month and year, next debit", () => {
  const [s, ...more] = run(monthly("Gym Studio Mitte", -2990, "2026-01-05", 6));
  assert.equal(more.length, 0);
  assert.deepEqual([s.interval, s.count, s.amount, s.perMonth, s.perYear, s.nextDate, s.active], ["monthly", 6, 2990, 2990, 35880, "2026-07-05", true]);
  assert.equal(s.change, null);
});

test("month-end dates clamp: 31 Jan + 1 month", () => {
  const rows = [tx({ payee: "Verein X", amount: -500, date: "2026-01-31" }), tx({ payee: "Verein X", amount: -500, date: "2026-02-28" }), tx({ payee: "Verein X", amount: -500, date: "2026-03-31" })];
  assert.equal(run(rows)[0].nextDate, "2026-04-30");
});

test("price increase stays one series and is reported", () => {
  const [s] = run(monthly("StreamBox", (i) => (i < 5 ? -999 : -1299), "2026-01-12", 8));
  assert.equal(s.count, 8);
  assert.deepEqual([s.change.from, s.change.to, s.change.date], [999, 1299, "2026-06-12"]);
  assert.ok(Math.abs(s.change.pct - 0.3) < 0.01);
  assert.equal(s.perMonth, 1299);
});

test("quarterly and yearly series; a yearly one needs only two bookings", () => {
  const q = run([0, 3, 6, 9].map((m) => tx({ payee: "Muster Versicherung", purpose: "Hausrat", amount: -11840, date: addMonths("2025-10-01", m) })));
  assert.deepEqual([q[0].interval, q[0].perMonth, q[0].nextDate], ["quarterly", 3947, "2026-10-01"]);
  const y = run([tx({ payee: "Haftpflicht AG", amount: -24000, date: "2025-03-10" }), tx({ payee: "Haftpflicht AG", amount: -24000, date: "2026-03-10" })], "2026-06-01");
  assert.deepEqual([y[0].interval, y[0].perMonth, y[0].nextDate, y[0].active], ["yearly", 2000, "2027-03-10", true]);
  assert.equal(run([tx({ payee: "Haftpflicht AG", amount: -24000, date: "2026-03-10" })]).length, 0, "one booking proves nothing");
});

test("weekly series needs four bookings", () => {
  const w = (k) => Array.from({ length: k }, (_, i) => tx({ payee: "Wochenmarkt Abo", amount: -1500, date: addDays("2026-01-02", 7 * i) }));
  assert.equal(run(w(3)).length, 0);
  assert.deepEqual([run(w(5))[0].interval, run(w(5))[0].perMonth], ["weekly", 6500]);
});

test("irregular shopping, varying amounts, income and own transfers are not recurring", () => {
  const shop = ["2026-01-03", "2026-01-09", "2026-02-20", "2026-02-21", "2026-04-14", "2026-05-30"].map((date, i) => tx({ payee: "MusterMarkt", amount: -(1000 + i * 3700), date }));
  const varying = monthly("Handel Nord", (i) => -[1200, 5400, 800, 9100, 2300][i], "2026-01-10", 5);
  const salary = monthly("Beispiel GmbH", 285000, "2026-01-28", 6, { purpose: "Gehalt" });
  const own = monthly("Eigenes Tagesgeld", -20000, "2026-01-02", 6, { purpose: "Sparrate" });
  assert.deepEqual(run([...shop, ...varying, ...salary, ...own], "2026-06-01"), []);
});

test("a double charge counts as one step, not as a second series", () => {
  const rows = monthly("Online Dienst", -4990, "2026-01-20", 4);
  rows.push(tx({ payee: "Online Dienst", amount: -4990, date: "2026-03-20", purpose: "Beitrag 3/2026" }));
  const [s] = run(rows);
  assert.equal(s.count, 4);
  assert.equal(s.history.filter((h) => h.twice).length, 1);
  assert.equal(s.txnIds.length, 5);
});

test("a series whose next debit is long overdue is ended", () => {
  const list = monthly("Alter Vertrag", -1500, "2025-01-05", 6);
  assert.equal(run(list, "2025-07-01")[0].active, true);
  assert.equal(run(list, "2026-03-01")[0].active, false);
  const t = recurringTotals(run([...list, ...monthly("Neuer Vertrag", -1000, "2026-01-01", 4)], "2026-05-02"));
  assert.deepEqual([t.count, t.perMonth, t.perYear], [1, 1000, 12000]);
});

test("purpose text that changes every time still groups by payee", () => {
  const rows = ["2026-01-04", "2026-02-03", "2026-03-04", "2026-04-04"].map((date, i) => tx({ payee: "Mobilfunk GmbH", amount: -1999, date, purpose: `Rechnung ${900 + i * 17} vom ${i + 1}. Monat Kundennummer ${5550 + i}` }));
  const r = run(rows);
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 4);
});

test("helpers: purposeKey, perMonth, upcoming order", () => {
  assert.equal(purposeKey({ purpose: "Miete 03/2026 Wohnung 4" }), "miete wohnung");
  assert.equal(perMonth(1000, INTERVALS.find((i) => i.id === "yearly")), 83);
  const list = [...monthly("A Dienst", -1000, "2026-01-15", 4), ...monthly("B Dienst", -2000, "2026-01-05", 4), ...monthly("C Dienst", -500, "2026-01-05", 4)];
  assert.deepEqual(upcoming(run(list, "2026-04-20")).map((x) => x.payee), ["B Dienst", "C Dienst", "A Dienst"]);
});

test("sample data: the contracts are found, shopping is not", () => {
  const s = makeSample();
  const docs = Object.fromEntries(s.accounts.map((a) => [a.id, { ...a, txns: {} }]));
  const rows = annotate(s.txns, categoryContext(docs));
  const r = detectRecurring(rows, latestDate(rows));
  assert.deepEqual(r.map((x) => x.payee).sort(), ["Cloudspeicher24", "FitPlus Studio", "Hausverwaltung Muster", "Muster Versicherung AG", "NetzKom GmbH", "StreamBox", "Stadtwerke Musterstadt"].sort());
  assert.equal(r.find((x) => x.payee === "StreamBox").change.to, 1299);
  assert.equal(r.find((x) => x.payee === "Muster Versicherung AG").interval, "quarterly");
  assert.ok(r.every((x) => x.active));
});

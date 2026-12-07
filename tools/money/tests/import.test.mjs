// Parsers (synthetic statements only), money/date helpers, duplicate detection, sum check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, formatCents, amountToInput } from "../js/model/money.js";
import { parseDate, addMonths, addDays, fmtDate } from "../js/model/dates.js";
import { normalize, planImport, checkBalance, similarity } from "../js/model/txn.js";
import { parseXml } from "../js/import/xml.js";
import { parseCsv } from "../js/import/csv.js";
import { parseCamt } from "../js/import/camt.js";
import { parseCsvStatements, splitComdirectText } from "../js/import/csv-formats.js";
import { parsePdfStatement, detectBank } from "../js/import/pdf-statement.js";
import { buildRows, diagnose } from "../js/import/pdf-rows.js";
import { readStatementFile, ImportError } from "../js/import/index.js";
import * as S from "./synth.mjs";

const sample = S.sample();
const strip = (rows) => rows.map((r) => [r.date, r.amount]);
const ownRows = (st) => st.rows.map((t) => [t.date, t.amount]);

test("amounts: German and English notation, signs, never floats", () => {
  assert.equal(parseAmount("1.234,56"), 123456);
  assert.equal(parseAmount("-12,3"), -1230);
  assert.equal(parseAmount("12,34-"), -1234);
  assert.equal(parseAmount("12,34 +"), 1234);
  assert.equal(parseAmount("45,00 S"), -4500);
  assert.equal(parseAmount("45,00 H"), 4500);
  assert.equal(parseAmount("EUR 5,00"), 500);
  assert.equal(parseAmount("1,234.56", { decimal: "." }), 123456);
  assert.equal(parseAmount("0,07"), 7);
  assert.equal(parseAmount("19.99", { decimal: "." }), 1999);
  assert.equal(parseAmount("1,234"), null);       // three decimals: not an amount
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount("-5,00-"), null);
  assert.equal(0.1 + 0.2 === 0.3, false);           // why we do not use floats
  assert.equal(parseAmount("0,10") + parseAmount("0,20"), parseAmount("0,30"));
});

test("formatting follows the language, minus is a real minus", () => {
  assert.equal(formatCents(123456, { lang: "de" }), "1.234,56 €");
  assert.equal(formatCents(-123456, { lang: "en" }), "−€1,234.56");
  assert.equal(formatCents(5, { lang: "de", symbol: false }), "0,05");
  assert.equal(formatCents(100000000, { lang: "en", symbol: false }), "1,000,000.00");
  assert.equal(formatCents(250, { lang: "en", sign: true }), "+€2.50");
  assert.equal(amountToInput(-1234, "de"), "-12,34");
});

test("dates", () => {
  assert.equal(parseDate("01.02.2024"), "2024-02-01");
  assert.equal(parseDate("1.2.24"), "2024-02-01");
  assert.equal(parseDate("31.02.2024"), null);
  assert.equal(parseDate("01.02.", { year: 2025 }), "2025-02-01");
  assert.equal(parseDate("2024-02-01T00:00:00"), "2024-02-01");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2024-11-30", 3), "2025-02-28");
  assert.equal(addDays("2024-02-28", 2), "2024-03-01");
  assert.equal(fmtDate("2024-02-01", "de"), "01.02.2024");
});

test("xml: namespaces dropped, entities decoded, broken input refused", () => {
  const r = parseXml('<?xml version="1.0"?><a:Doc xmlns:a="x"><a:N Ccy="EUR">1 &amp; 2</a:N><E/></a:Doc>');
  assert.equal(r.children[0].name, "Doc");
  assert.equal(r.children[0].children[0].text, "1 & 2");
  assert.equal(r.children[0].children[0].attrs.Ccy, "EUR");
  assert.throws(() => parseXml("<a><b></a>"));
});

test("csv: quotes, delimiter, line breaks in cells", () => {
  assert.deepEqual(parseCsv('a;b;c\r\n"x;y";"he said ""hi""";\r\n"two\nlines";2;3'), [["a", "b", "c"], ["x;y", 'he said "hi"', ""], ["two\nlines", "2", "3"]]);
  assert.deepEqual(parseCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
});

for (const [bank, make] of [["sparkasse", S.sparkasseItems], ["comdirect", S.comdirectItems]]) {
  const acct = bank === "sparkasse" ? "a_giro" : "a_com";
  for (const ym of ["2026-03", "2026-11"]) {
    test(`${bank} PDF ${ym}: bookings, balances and the sum check match`, () => {
      const st = S.monthStatement(sample, acct, ym);
      const parsed = parsePdfStatement(make(st));
      assert.equal(parsed.bank, bank);
      assert.equal(parsed.iban, st.iban);
      assert.equal(parsed.from, st.from);
      assert.equal(parsed.to, st.to);
      assert.equal(parsed.opening, st.opening);
      assert.equal(parsed.closing, st.closing);
      assert.deepEqual(strip(parsed.rows), ownRows(st));
      assert.equal(checkBalance({ opening: parsed.opening, closing: parsed.closing, amounts: parsed.rows.map((r) => r.amount) }).state, "ok");
      parsed.rows.forEach((r, i) => { assert.equal(r.payee, st.rows[i].payee); assert.equal(r.purpose, st.rows[i].purpose || ""); });
    });
  }
}

test("sparkasse PDF: dates without year roll back across New Year", () => {
  const st = { iban: "DE89370400440532013000", opening: 10000, closing: 10000 - 1500 + 500, from: "2025-12-15", to: "2026-01-14",
    rows: [{ date: "2025-12-28", valuta: "2025-12-28", amount: -1500, payee: "Muster", purpose: "A", type: "LASTSCHRIFT" }, { date: "2026-01-05", valuta: "2026-01-05", amount: 500, payee: "Beispiel GmbH", purpose: "B", type: "GUTSCHRIFT" }] };
  const p = parsePdfStatement(S.sparkasseItems(st));
  assert.deepEqual(p.rows.map((r) => r.date), ["2025-12-28", "2026-01-05"]);
  assert.equal(checkBalance({ opening: p.opening, closing: p.closing, amounts: p.rows.map((r) => r.amount) }).state, "ok");
});

test("pdf: a second page and a carry-over row do not become bookings", () => {
  const st = S.monthStatement(sample, "a_giro", "2026-03");
  const pages = S.sparkasseItems(st);
  const cut = pages[0].items.filter((i) => i.y < 400), keep = pages[0].items.filter((i) => i.y >= 400);
  const second = cut.map((i) => ({ ...i, y: i.y + 380 }));
  second.push({ str: "Übertrag auf Seite 2", x: 40, y: 400, w: 90, h: 9 }, { str: "1.000,00 +", x: 480, y: 400, w: 48, h: 9 });
  const parsed = parsePdfStatement([{ width: S.W, height: S.H, items: keep }, { width: S.W, height: S.H, items: second }]);
  assert.deepEqual(strip(parsed.rows), ownRows(st));
});

test("pdf: unknown bank and unknown layout give a clear error, not numbers", () => {
  assert.throws(() => parsePdfStatement([{ width: S.W, height: S.H, items: [{ str: "Rechnung 4711", x: 40, y: 700, w: 60, h: 9 }] }]), (e) => e instanceof ImportError && e.code === "unknown-layout");
  assert.throws(() => parsePdfStatement([{ width: S.W, height: S.H, items: [{ str: "Sparkasse Musterstadt", x: 40, y: 800, w: 90, h: 9 }, { str: "Kontoauszug", x: 40, y: 780, w: 50, h: 9 }] }]), (e) => e instanceof ImportError && e.code === "layout");
  assert.equal(detectBank([{ items: [{ str: "comdirect bank" }] }]).id, "comdirect");
});

test("pdf: a changed booking breaks the sum check (shown as mismatch)", () => {
  const st = S.monthStatement(sample, "a_com", "2026-05");
  const p = parsePdfStatement(S.comdirectItems(st));
  const amounts = p.rows.map((r) => r.amount);
  amounts[0] += 100;
  const c = checkBalance({ opening: p.opening, closing: p.closing, amounts });
  assert.equal(c.state, "mismatch");
  assert.equal(c.diff, 100);
  assert.equal(checkBalance({ opening: null, closing: 5, amounts }).state, "unchecked");
});

test("diagnosis hides digits and unknown words", () => {
  const d = diagnose(S.sparkasseItems(S.monthStatement(sample, "a_giro", "2026-03")));
  assert.match(d, /Kontoauszug/);
  assert.doesNotMatch(d, /DE89|3704|Musterstadt|Stadtwerke/);
  assert.match(d, /99\.99\./);
});

test("CSV: Sparkasse and comdirect presets, generic columns", () => {
  const st = S.monthStatement(sample, "a_giro", "2026-03");
  const [sp] = parseCsvStatements(S.sparkasseCsv(st));
  assert.equal(sp.format, "sparkasse-csv");
  assert.equal(sp.iban, st.iban);
  assert.deepEqual(strip(sp.rows), ownRows(st));
  assert.equal(sp.opening, null);

  const sc = S.monthStatement(sample, "a_com", "2026-03");
  const [cd] = parseCsvStatements(S.comdirectCsv(sc));
  assert.equal(cd.format, "comdirect-csv");
  assert.equal(cd.opening, sc.opening);
  assert.equal(cd.closing, sc.closing);
  assert.deepEqual(strip(cd.rows), ownRows(sc));
  assert.equal(cd.rows[1].payee, sc.rows[1].payee);

  const [g] = parseCsvStatements("Datum,Beschreibung,Betrag\n2026-03-01,Miete,-980.00\n2026-03-02,Gehalt,2850.00\n");
  assert.equal(g.format, "csv");
  assert.deepEqual(strip(g.rows), [["2026-03-01", -98000], ["2026-03-02", 285000]]);
  const [g2] = parseCsvStatements("Datum;Text;Soll;Haben\n01.03.2026;Miete;980,00;\n02.03.2026;Gehalt;;2.850,00\n");
  assert.deepEqual(strip(g2.rows), [["2026-03-01", -98000], ["2026-03-02", 285000]]);
  assert.throws(() => parseCsvStatements("foo;bar\n1;2\n"), (e) => e.code === "csv-columns");
});

test("comdirect booking text is split into labelled parts", () => {
  const r = splitComdirectText("Empfänger: Stadtwerke Muster Kto/IBAN: DE02 1203 BLZ/BIC: BYLADEM1001 Buchungstext: Abschlag 03 Ref. AB12");
  assert.equal(r.payee, "Stadtwerke Muster");
  assert.equal(r.purpose, "Abschlag 03");
  assert.equal(r.ref, "AB12");
  assert.equal(splitComdirectText("einfach nur Text").purpose, "einfach nur Text");
});

test("CAMT.053: balances, signs, counterparty by direction", () => {
  const st = S.monthStatement(sample, "a_giro", "2026-03");
  const [c] = parseCamt(S.camt(st));
  assert.equal(c.iban, st.iban);
  assert.equal(c.opening, st.opening);
  assert.equal(c.closing, st.closing);
  assert.equal(c.to, st.to);
  assert.deepEqual(strip(c.rows), ownRows(st));
  assert.equal(c.rows[0].payee, st.rows[0].payee);
  assert.equal(checkBalance({ opening: c.opening, closing: c.closing, amounts: c.rows.map((r) => r.amount) }).state, "ok");
  assert.throws(() => parseCamt("<Document><x>"), (e) => e.code === "camt-xml");
  assert.throws(() => parseCamt('<Document><BkToCstmrStmt></BkToCstmrStmt></Document>'), (e) => e.code === "camt-empty");
});

test("file entry: type by content, clear errors", async () => {
  const enc = (s) => new TextEncoder().encode(s);
  const st = S.monthStatement(sample, "a_giro", "2026-03");
  assert.equal((await readStatementFile(enc(S.camt(st)))).kind, "camt");
  assert.equal((await readStatementFile(enc(S.sparkasseCsv(st)))).kind, "csv");
  await assert.rejects(readStatementFile(new Uint8Array(0)), (e) => e.code === "empty");
  await assert.rejects(readStatementFile(new Uint8Array([1, 2, 0, 3])), (e) => e.code === "type");
  await assert.rejects(readStatementFile(enc("<html><body>hi</body></html>")), (e) => e.code === "xml-not-camt");
  await assert.rejects(readStatementFile(enc("%PDF-1.4 ...")), (e) => e.code === "no-pdf");
  const pages = S.comdirectItems(S.monthStatement(sample, "a_com", "2026-03"));
  const r = await readStatementFile(enc("%PDF-1.4"), { extractPdfPages: async () => pages });
  assert.equal(r.statements[0].bank, "comdirect");
  await assert.rejects(readStatementFile(enc("%PDF-1.4"), { extractPdfPages: async () => [{ width: 1, height: 1, items: [{ str: "x", x: 0, y: 0, w: 1 }] }] }), (e) => e.code === "unknown-layout" && typeof e.extra.diagnosis === "function");
});

// ── duplicate detection ──
const toTxns = (st, src) => st.rows.map((r) => normalize(r, { account: "a1", currency: "EUR", src }).txn);

test("re-import changes nothing; a new month only adds that month", () => {
  const march = parsePdfStatement(S.sparkasseItems(S.monthStatement(sample, "a_giro", "2026-03")));
  const first = planImport([], toTxns(march, "sparkasse-pdf"));
  assert.equal(first.add.length, march.rows.length);
  assert.equal(new Set(first.add.map((t) => t.id)).size, first.add.length);
  const again = planImport(first.add, toTxns(march, "sparkasse-pdf"));
  assert.equal(again.add.length, 0);
  assert.equal(again.duplicates.length, march.rows.length);
  const april = parsePdfStatement(S.sparkasseItems(S.monthStatement(sample, "a_giro", "2026-04")));
  const next = planImport(first.add, toTxns(april, "sparkasse-pdf"));
  assert.equal(next.add.length, april.rows.length);
});

test("two identical bookings on one day stay two; re-import keeps them two", () => {
  const rows = [{ date: "2026-03-05", amount: -350, payee: "Cafe Lindenhof", purpose: "Karte" }, { date: "2026-03-05", amount: -350, payee: "Cafe Lindenhof", purpose: "Karte" }];
  const t = (r) => rows.map((x) => normalize(x, { account: "a1", currency: "EUR", src: "csv" }).txn);
  const first = planImport([], t());
  assert.equal(first.add.length, 2);
  assert.notEqual(first.add[0].id, first.add[1].id);
  assert.equal(planImport(first.add, t()).add.length, 0);
  // a third one on a later import IS new
  const three = [...t(), t()[0]];
  assert.equal(planImport(first.add, three).add.length, 1);
});

test("same booking from another format (PDF then CSV) is recognised, different text same day is kept", () => {
  const st = S.monthStatement(sample, "a_giro", "2026-03");
  const pdf = planImport([], toTxns(parsePdfStatement(S.sparkasseItems(st)), "sparkasse-pdf")).add;
  const csv = toTxns(parseCsvStatements(S.sparkasseCsv(st))[0], "sparkasse-csv");
  assert.equal(planImport(pdf, csv).add.length, 0);
  const other = normalize({ date: st.rows[0].date, amount: st.rows[0].amount, payee: "Völlig Anders AG", purpose: "xyz" }, { account: "a1", currency: "EUR", src: "sparkasse-pdf" }).txn;
  assert.equal(planImport(pdf, [other]).add.length, 1);     // same format, text unrelated: a different booking
});

test("normalize rejects rows without date or integer amount", () => {
  assert.ok(normalize({ date: "2026-01-01", amount: 5 }, { account: "a", currency: "EUR", src: "x" }).txn);
  assert.equal(normalize({ date: "2026-01-01", amount: 5.5 }, { account: "a", currency: "EUR", src: "x" }).error, "amount");
  assert.equal(normalize({ date: "01.01.2026", amount: 5 }, { account: "a", currency: "EUR", src: "x" }).error, "date");
  assert.ok(similarity({ payee: "Stadtwerke Muster", purpose: "Abschlag" }, { payee: "Stadtwerke Muster", purpose: "Abschlag 03" }) > 0.5);
});

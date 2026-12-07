// Enrichment: Paperless matching (pure part, mock client) and PayPal / Amazon file import. All files are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchDocuments, docAmounts, makeLink, MockPaperless, mockDocs } from "../js/enrich/paperless.js";
import { parsePaypal, parseAmazon, matchExternal, noteText, withNote, EnrichError } from "../js/enrich/external.js";

const enc = (s) => new TextEncoder().encode(s);
const txn = (o) => ({ id: "t" + Math.random(), account: "a", currency: "EUR", payee: "", purpose: "", note: "", ...o });

test("docAmounts reads monetary custom fields and money in the text", () => {
  const a = docAmounts({ content: "Summe 1.234,56 EUR, davon MwSt 197,13 EUR. Tel 0171 5551234. Total 12.50", custom_fields: [{ field: 1, value: "EUR45.90" }] });
  for (const c of [123456, 19713, 1250, 4590]) assert.ok(a.includes(c), String(c));
  assert.ok(!a.includes(1234), "phone numbers and years are not amounts");
});

test("a document matches by amount, date and correspondent; weak ones are not offered", async () => {
  const docs = await new MockPaperless(mockDocs()).candidates();
  const t1 = txn({ date: "2026-11-20", amount: -4990, payee: "Online Shop Beispiel", purpose: "Bestellung 778812" });
  const m = matchDocuments(t1, docs);
  assert.equal(m[0].doc.id, 102);
  assert.deepEqual(m[0].why.sort(), ["amount", "correspondent", "date"]);
  // same correspondent and date but another amount is still offered (lower), the unrelated ones are not
  const t2 = txn({ date: "2026-11-20", amount: -9999, payee: "Online Shop Beispiel", purpose: "" });
  const m2 = matchDocuments(t2, docs);
  assert.deepEqual(m2.map((x) => x.doc.id), [102]);
  assert.ok(m2[0].score < m[0].score);
  // nothing in common
  assert.deepEqual(matchDocuments(txn({ date: "2026-11-20", amount: -777, payee: "Unbekannt" }), docs), []);
  // a date far outside the window is out unless the amount fits
  assert.deepEqual(matchDocuments(txn({ date: "2027-06-01", amount: -4990, payee: "Online Shop Beispiel" }), docs).map((x) => x.doc.id), [102]);
  assert.deepEqual(matchDocuments(txn({ date: "2027-06-01", amount: -9999, payee: "Online Shop Beispiel" }), docs), []);
});

test("income bookings match the absolute amount; makeLink cuts and stringifies", () => {
  const m = matchDocuments(txn({ date: "2026-11-02", amount: 3999, payee: "NetzKom" }), mockDocs());
  assert.equal(m[0].doc.id, 104);
  assert.deepEqual(makeLink({ id: 7, title: "t".repeat(300) }), { src: "paperless", id: "7", title: "t".repeat(120) });
});

const PAYPAL_DE = `"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Entgelt","Netto","Transaktionscode","Artikelbezeichnung"
"03.11.2026","10:11:12","CET","Fahrradladen Beispiel","Express-Checkout-Zahlung","Abgeschlossen","EUR","-39,90","0,00","-39,90","TX1","Fahrradklingel"
"05.11.2026","09:00:00","CET","Bank","Bankgutschrift auf PayPal-Konto","Abgeschlossen","EUR","100,00","0,00","100,00","TX2",""
"06.11.2026","09:00:00","CET","Musterbuch Verlag","Zahlung","Ausstehend","EUR","-12,00","0,00","-12,00","TX3","Buch"
"08.11.2026","12:00:00","CET","Musterbuch Verlag","Zahlung","Abgeschlossen","EUR","-1.012,00","0,00","-1.012,00","TX4","Regal"
`;
const PAYPAL_EN = `Date,Time,TimeZone,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID,Item Title
11/03/2026,10:11:12,PST,Bike Shop Example,Express Checkout Payment,Completed,EUR,-39.90,0.00,-39.90,TX1,Bell
11/20/2026,10:11:12,PST,Bike Shop Example,Payment Refund,Completed,EUR,39.90,0.00,39.90,TX9,Bell
`;

test("PayPal activity file: German and English layout, only completed payments", () => {
  const de = parsePaypal(enc(PAYPAL_DE));
  assert.deepEqual(de.map((r) => [r.date, r.amount, r.name, r.item]), [["2026-11-03", -3990, "Fahrradladen Beispiel", "Fahrradklingel"], ["2026-11-08", -101200, "Musterbuch Verlag", "Regal"]]);
  const en = parsePaypal(enc(PAYPAL_EN));
  assert.deepEqual(en.map((r) => [r.date, r.amount]), [["2026-11-03", -3990], ["2026-11-20", 3990]]);
});

const AMAZON = `"Order ID","Order Date","Currency","Total Owed","Product Name","Quantity"
"302-1111111-2222222","2026-11-04T08:01:00Z","EUR","12.99","USB Kabel","1"
"302-1111111-2222222","2026-11-04T08:01:00Z","EUR","7.01","Batterien","1"
"302-3333333-4444444","2026-11-10T08:01:00Z","EUR","25.00","Lampe","1"
`;

test("Amazon order history: lines of one order are added up", () => {
  const o = parseAmazon(enc(AMAZON));
  assert.equal(o.length, 2);
  assert.deepEqual([o[0].amount, o[0].date, o[0].item], [-2000, "2026-11-04", "USB Kabel, Batterien"]);
  assert.equal(o[1].amount, -2500);
});

test("other files are refused with a message, never guessed", () => {
  assert.throws(() => parsePaypal(enc("a;b;c\n1;2;3\n")), EnrichError);
  assert.throws(() => parseAmazon(enc("Datum;Betrag\n01.01.2026;5,00\n")), EnrichError);
  assert.throws(() => parsePaypal(enc(`Date,Gross,Status\n11/03/2026,-5.00,Pending\n`)), /no completed/);
});

test("matching: amount, date window and the service name; one to one", () => {
  const rows = parsePaypal(enc(PAYPAL_DE));
  const bank = [
    txn({ id: "b1", date: "2026-11-04", amount: -3990, payee: "PayPal (Europe) S.a.r.l.", purpose: "1234 PP.1111.PP . Fahrradladen" }),
    txn({ id: "b2", date: "2026-11-04", amount: -3990, payee: "Supermarkt", purpose: "" }),        // right amount, not PayPal
    txn({ id: "b3", date: "2026-11-20", amount: -101200, payee: "PayPal", purpose: "" }),           // too far from 2026-11-08
  ];
  const r = matchExternal(rows, bank);
  assert.deepEqual(r.matches.map((m) => [m.txn.id, m.row.id, m.days]), [["b1", "TX1", 1]]);
  assert.equal(r.unmatched.length, 1);
  // two equal bookings and two equal rows are paired once each, nearest first
  const rows2 = [{ src: "paypal", id: "x", date: "2026-11-01", amount: -500, currency: "EUR" }, { src: "paypal", id: "y", date: "2026-11-05", amount: -500, currency: "EUR" }];
  const bank2 = [txn({ id: "c1", date: "2026-11-05", amount: -500, payee: "PayPal" }), txn({ id: "c2", date: "2026-11-02", amount: -500, payee: "PayPal" })];
  const r2 = matchExternal(rows2, bank2);
  assert.deepEqual(r2.matches.map((m) => [m.row.id, m.txn.id]).sort(), [["x", "c2"], ["y", "c1"]]);
  const amz = matchExternal(parseAmazon(enc(AMAZON)), [txn({ id: "d1", date: "2026-11-06", amount: -2000, payee: "AMAZON PAYMENTS EUROPE S.C.A." }), txn({ id: "d2", date: "2026-11-10", amount: -2500, payee: "Lastschrift", purpose: "AMZN Mktp DE" })]);
  assert.equal(amz.matches.length, 2);
  // currency must agree
  assert.equal(matchExternal([{ src: "paypal", id: "z", date: "2026-11-01", amount: -500, currency: "USD" }], [txn({ date: "2026-11-01", amount: -500, payee: "PayPal" })]).matches.length, 0);
});

test("notes: kept, never repeated, within 300 characters", () => {
  const text = noteText({ src: "paypal", name: "Fahrradladen", item: "Klingel" });
  assert.equal(text, "PayPal: Fahrradladen – Klingel");
  assert.equal(withNote("", text), text);
  assert.equal(withNote("mein Vermerk", text), `mein Vermerk | ${text}`);
  assert.equal(withNote(`mein Vermerk | ${text}`, text), `mein Vermerk | ${text}`);
  assert.ok(withNote("y".repeat(290), text).length <= 300);
});

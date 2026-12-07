// Synthetic statements for the parser tests: made-up bookings rendered as the layouts the parsers expect
// (text items with positions, CSV, CAMT.053) and as real PDF files (pdf-lib) for the browser test.
// No real statements are used anywhere in this repository.

import { makeSample } from "../js/data/sample.js";
import { formatCents } from "../js/model/money.js";

export const W = 595, H = 842;
export const approxWidth = (s) => s.length * 4.8;

/** One month of an account: { opening, closing, rows, from, to, iban }. */
export function monthStatement(sample, accountId, ym) {
  const a = sample.accounts.find((x) => x.id === accountId);
  const mine = sample.txns.filter((t) => t.account === accountId).sort((x, y) => x.date.localeCompare(y.date));
  const before = mine.filter((t) => t.date.slice(0, 7) < ym);
  const rows = mine.filter((t) => t.date.slice(0, 7) === ym);
  const opening = a.opening + before.reduce((s, t) => s + t.amount, 0);
  const closing = opening + rows.reduce((s, t) => s + t.amount, 0);
  const [y, m] = ym.split("-").map(Number);
  const to = `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  return { account: a, iban: a.iban, opening, closing, rows, from: `${ym}-01`, to };
}

const de = (c) => formatCents(c, { lang: "de", symbol: false }).replace("−", "-");
const dmy = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const dm = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.`;
const spacedIban = (i) => i.replace(/(.{4})/g, "$1 ").trim();

/** Positioned items: text(x, str) left aligned, right(str) right aligned to the amount column. */
function pager() {
  const items = []; let y = H - 60;
  const text = (x, s) => items.push({ str: s, x, y, w: approxWidth(s), h: 9 });
  const right = (s, edge = 545) => items.push({ str: s, x: edge - approxWidth(s), y, w: approxWidth(s), h: 9 });
  const next = (dy = 14) => { y -= dy; };
  return { items, text, right, next, get y() { return y; }, pages: () => [{ width: W, height: H, items }] };
}

/** Sparkasse-style statement: Buchung | Wert | Vorgang/Text ... Betrag with trailing sign, dates without year. */
export function sparkasseItems(st, nr = 1) {
  const p = pager();
  p.text(40, "Sparkasse Musterstadt"); p.next(24);
  p.text(40, `Kontoauszug Nr. ${nr}/${st.from.slice(0, 4)}`); p.next();
  p.text(40, `vom ${dmy(st.from)} bis ${dmy(st.to)}`); p.next();
  p.text(40, `IBAN ${spacedIban(st.iban)}`); p.next(24);
  p.text(40, "Buchung"); p.text(85, "Wert"); p.text(130, "Vorgang / Verwendungszweck"); p.right("Betrag EUR"); p.next(18);
  const sign = (c) => `${de(Math.abs(c))} ${c < 0 ? "-" : "+"}`;
  p.text(40, `Alter Kontostand vom ${dmy(st.from)}`); p.right(sign(st.opening)); p.next(18);
  for (const t of st.rows) {
    p.text(40, dm(t.date)); p.text(85, dm(t.valuta || t.date)); p.text(130, (t.type || "LASTSCHRIFT")); p.right(sign(t.amount)); p.next();
    p.text(130, t.payee); p.next();
    if (t.purpose) { p.text(130, t.purpose); p.next(); }
    p.next(6);
  }
  p.text(40, `Neuer Kontostand vom ${dmy(st.to)}`); p.right(sign(st.closing)); p.next(24);
  p.text(40, "Seite 1 von 1");
  return p.pages();
}

/** comdirect-style: Buchungstag | Wertstellung (Valuta) | Vorgang | Buchungstext | Umsatz in EUR, labelled text. */
export function comdirectItems(st) {
  const p = pager();
  p.text(40, "comdirect bank AG"); p.next(24);
  p.text(40, `Kontoauszug vom ${dmy(st.from)} bis ${dmy(st.to)}`); p.next();
  p.text(40, `Girokonto IBAN ${spacedIban(st.iban)}`); p.next(24);
  p.text(40, "Alter Kontostand"); p.right(de(st.opening) + " EUR"); p.next(18);
  p.text(40, "Buchungstag"); p.text(100, "Wertstellung (Valuta)"); p.text(200, "Vorgang"); p.text(260, "Buchungstext"); p.right("Umsatz in EUR"); p.next(18);
  for (const t of st.rows) {
    p.text(40, dmy(t.date)); p.text(100, dmy(t.valuta || t.date)); p.text(200, t.type || "Lastschrift"); p.text(260, `Empfänger: ${t.payee}`); p.right(de(t.amount)); p.next();
    p.text(260, `Buchungstext: ${t.purpose || "-"} Ref. R${t.id.slice(0, 6)}`); p.next(18);
  }
  p.text(40, "Neuer Kontostand"); p.right(de(st.closing) + " EUR"); p.next(24);
  p.text(40, "Seite 1 von 1");
  return p.pages();
}

const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

export function sparkasseCsv(st) {
  const head = ["Auftragskonto", "Buchungstag", "Valutadatum", "Buchungstext", "Verwendungszweck", "Glaeubiger ID", "Mandatsreferenz", "Kundenreferenz (End-to-End)", "Sammlerreferenz", "Lastschrift Ursprungsbetrag", "Auslagenersatz Ruecklastschrift", "Beguenstigter/Zahlungspflichtiger", "Kontonummer/IBAN", "BIC (SWIFT-Code)", "Betrag", "Waehrung", "Info"];
  const d2 = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`;
  const lines = [head.map(q).join(";")];
  for (const t of st.rows) lines.push([st.iban, d2(t.date), d2(t.valuta || t.date), t.type || "LASTSCHRIFT", t.purpose, "", "", "", "", "", "", t.payee, "", "", de(t.amount), "EUR", "Umsatz gebucht"].map(q).join(";"));
  return lines.join("\r\n") + "\r\n";
}

export function comdirectCsv(st) {
  const lines = [";", `"Umsätze Girokonto";"Zeitraum: ${dmy(st.from)} - ${dmy(st.to)}";`, `"Neuer Kontostand";"${de(st.closing)} EUR";`, `"Alter Kontostand";"${de(st.opening)} EUR";`, ";",
    ["Buchungstag", "Wertstellung (Valuta)", "Vorgang", "Buchungstext", "Umsatz in EUR"].map(q).join(";") + ";"];
  for (const t of st.rows) lines.push([dmy(t.date), dmy(t.valuta || t.date), t.type || "Lastschrift", `Empfänger: ${t.payee} Buchungstext: ${t.purpose} Ref. R${t.id.slice(0, 6)}`, de(t.amount)].map(q).join(";") + ";");
  return lines.join("\r\n") + "\r\n";
}

const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const dec = (c) => `${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

export function camt(st) {
  const bal = (code, v, d) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${dec(v)}</Amt><CdtDbtInd>${v < 0 ? "DBIT" : "CRDT"}</CdtDbtInd><Dt><Dt>${d}</Dt></Dt></Bal>`;
  const entries = st.rows.map((t) => {
    const cr = t.amount >= 0;
    return `<Ntry><Amt Ccy="EUR">${dec(t.amount)}</Amt><CdtDbtInd>${cr ? "CRDT" : "DBIT"}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${t.date}</Dt></BookgDt><ValDt><Dt>${t.valuta || t.date}</Dt></ValDt><BkTxCd><Prtry><Cd>${x(t.type || "NTRF")}</Cd></Prtry></BkTxCd><NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs><RltdPties>${cr ? "<Dbtr>" : "<Cdtr>"}<Nm>${x(t.payee)}</Nm>${cr ? "</Dbtr>" : "</Cdtr>"}</RltdPties><RmtInf><Ustrd>${x(t.purpose)}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>TEST</MsgId></GrpHdr><Stmt><Id>1</Id><Acct><Id><IBAN>${st.iban}</IBAN></Id><Ccy>EUR</Ccy></Acct>${bal("OPBD", st.opening, st.from)}${bal("CLBD", st.closing, st.to)}${entries}</Stmt></BkToCstmrStmt></Document>`;
}

/** Real PDF bytes from positioned items (pdf-lib, Helvetica) for the browser test. */
export async function toPdf(pages) {
  const { PDFDocument, StandardFonts } = await import("../../pdf-editor/vendor/pdf-lib/pdf-lib.esm.min.js");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const clean = (s) => s.replace(/[^ -ÿ]/g, "?");
  for (const pg of pages) {
    const page = doc.addPage([pg.width, pg.height]);
    for (const it of pg.items) {
      const s = clean(it.str), w = font.widthOfTextAtSize(s, 9);
      const right = it.w && Math.abs(it.x + it.w - 545) < 0.01;          // right aligned items keep their edge
      page.drawText(s, { x: right ? 545 - w : it.x, y: it.y, size: 9, font });
    }
  }
  return doc.save();
}

export const sample = () => makeSample({ end: "2026-11-30", months: 14, seed: 7 });

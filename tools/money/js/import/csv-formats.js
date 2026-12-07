// CSV exports. Presets for Sparkasse ("CSV-CAMT") and comdirect, plus a generic reader that finds
// the columns by header name. Layouts are written from public descriptions and not yet checked
// against real files (see tools/money/CLAUDE.md); the balance check in the preview catches errors.

import { parseCsv } from "./csv.js";
import { statement, ImportError } from "./errors.js";
import { parseAmount } from "../model/money.js";
import { parseDate } from "../model/dates.js";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[ \s]+/g, " ").replace(/[^a-z0-9äöüß ./()]/g, "").trim();
const find = (head, ...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));

function headerRow(rows, test) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) if (test(rows[i].map(norm))) return i;
  return -1;
}

/** Sparkasse "CSV-CAMT": Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;…;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;BIC;Betrag;Waehrung;Info */
function sparkasse(rows) {
  const hi = headerRow(rows, (h) => h.includes("auftragskonto") && h.includes("buchungstag") && h.includes("betrag"));
  if (hi < 0) return null;
  const head = rows[hi].map(norm);
  const col = {
    acct: head.indexOf("auftragskonto"), date: head.indexOf("buchungstag"), val: find(head, "valutadatum"), type: find(head, "buchungstext"),
    purpose: find(head, "verwendungszweck"), payee: find(head, "beguenstigter", "begünstigter"), iban: find(head, "kontonummer/iban", "kontonummer"),
    ref: find(head, "kundenreferenz"), amount: head.indexOf("betrag"), cur: find(head, "waehrung", "währung"), info: head.indexOf("info"),
  };
  const byAcct = new Map();
  const warnings = [];
  let pending = 0;
  for (const r of rows.slice(hi + 1)) {
    const date = parseDate(r[col.date]);
    const amount = parseAmount(r[col.amount]);
    if (!date || amount == null) { warnings.push({ code: "row", text: "A line without a valid date or amount was skipped." }); continue; }
    if (col.info >= 0 && /vorgemerkt|umsatz vorgemerkt/i.test(r[col.info] || "")) { pending++; continue; }
    const acct = (r[col.acct] || "").replace(/\s+/g, "").toUpperCase();
    if (!byAcct.has(acct)) byAcct.set(acct, { iban: acct, currency: (r[col.cur] || "EUR").trim() || "EUR", rows: [] });
    byAcct.get(acct).rows.push({
      date, valuta: parseDate(r[col.val]) || date, amount, type: r[col.type] || "", purpose: r[col.purpose] || "", payee: r[col.payee] || "",
      iban: r[col.iban] || "", ref: r[col.ref] || "",
    });
  }
  if (pending) warnings.push({ code: "pending", text: "Entries marked as pending were skipped." });
  warnings.push({ code: "no-balance", text: "This CSV has no balances, so the sum check is not possible." });
  return [...byAcct.values()].map((a) => statement({ format: "sparkasse-csv", label: "Sparkasse CSV", bank: "sparkasse", ...a, warnings }));
}

/** comdirect: preamble ("Umsätze Girokonto";"Zeitraum: …", "Alter/Neuer Kontostand";"…") then Buchungstag;Wertstellung (Valuta);Vorgang;Buchungstext;Umsatz in EUR */
function comdirect(rows) {
  const hi = headerRow(rows, (h) => h.includes("buchungstag") && h.some((x) => x.startsWith("wertstellung")) && h.some((x) => x.startsWith("umsatz")));
  if (hi < 0) return null;
  const head = rows[hi].map(norm);
  const col = { date: head.indexOf("buchungstag"), val: find(head, "wertstellung"), type: find(head, "vorgang"), text: find(head, "buchungstext"), amount: find(head, "umsatz") };
  let opening = null, closing = null, from = null, to = null;
  for (const r of rows.slice(0, hi)) {
    const k = norm(r[0]);
    const v = parseAmount(String(r[1] ?? "").replace(/\s*EUR$/i, ""));
    if (k.startsWith("alter kontostand") && v != null) opening = v;
    else if (k.startsWith("neuer kontostand") && v != null) closing = v;
    else if (k.startsWith("umsätze") || k.startsWith("ums")) {
      const m = /(\d{2}\.\d{2}\.\d{4})\s*-\s*(\d{2}\.\d{2}\.\d{4})/.exec(r.join(" "));
      if (m) { from = parseDate(m[1]); to = parseDate(m[2]); }
    }
  }
  const out = [], warnings = [];
  let pending = 0;
  for (const r of rows.slice(hi + 1)) {
    if (norm(r[0]).startsWith("alter kontostand") || norm(r[0]).startsWith("neuer kontostand")) {      // balances sometimes follow the table
      const v = parseAmount(String(r[1] ?? "").replace(/\s*EUR$/i, ""));
      if (v != null) { if (norm(r[0]).startsWith("alter")) opening = v; else closing = v; }
      continue;
    }
    const date = parseDate(r[col.date]);
    const amount = parseAmount(r[col.amount]);
    if (!date) { if (/offen/i.test(r[col.date] || "")) pending++; else if ((r[col.date] || "").trim()) warnings.push({ code: "row", text: "A line without a valid date was skipped." }); continue; }
    if (amount == null) { warnings.push({ code: "row", text: "A line without a valid amount was skipped." }); continue; }
    out.push({ date, valuta: parseDate(r[col.val]) || date, amount, type: r[col.type] || "", ...splitComdirectText(r[col.text] || "") });
  }
  if (pending) warnings.push({ code: "pending", text: "Entries marked as pending were skipped." });
  return [statement({ format: "comdirect-csv", label: "comdirect CSV", bank: "comdirect", from, to, opening, closing, rows: out, warnings })];
}

/** comdirect booking text: "Empfänger: X Kto/IBAN: DE… BLZ/BIC: … Buchungstext: … Ref. …" (also "Auftraggeber:"). */
export function splitComdirectText(text) {
  const labels = ["Auftraggeber", "Empfänger", "Kto/IBAN", "BLZ/BIC", "Buchungstext", "Ref."];
  const re = new RegExp(`(${labels.map((l) => l.replace(/[./]/g, "\\$&")).join("|")}):?\\s`, "g");
  const parts = {};
  const hits = [...text.matchAll(re)];
  if (!hits.length) return { payee: "", purpose: text.trim() };
  hits.forEach((m, i) => { parts[m[1]] = text.slice(m.index + m[0].length, hits[i + 1]?.index ?? text.length).trim(); });
  return { payee: parts["Empfänger"] || parts["Auftraggeber"] || "", purpose: parts["Buchungstext"] || "", iban: (parts["Kto/IBAN"] || "").replace(/\s+/g, ""), ref: parts["Ref."] || "" };
}

const SYN = {
  date: ["buchungstag", "buchungsdatum", "booking date", "datum", "date", "bookingdate", "valuta", "wertstellung"],
  amount: ["betrag", "umsatz", "amount", "umsatz in eur", "wert"],
  debit: ["soll", "belastung", "debit", "ausgabe"],
  credit: ["haben", "gutschrift", "credit", "einnahme"],
  purpose: ["verwendungszweck", "buchungstext", "beschreibung", "description", "purpose", "text", "details", "vorgang"],
  payee: ["beguenstigter/zahlungspflichtiger", "begünstigter/zahlungspflichtiger", "empfänger", "empfaenger", "auftraggeber", "name", "payee", "zahlungsempfänger", "beneficiary"],
  iban: ["iban", "kontonummer/iban", "kontonummer"],
  cur: ["währung", "waehrung", "currency"],
};

/** Any other CSV: columns found by header name; date and amount (or debit/credit) are required. */
function generic(rows) {
  const hi = headerRow(rows, (h) => h.some((x) => SYN.date.includes(x)) && h.some((x) => SYN.amount.includes(x) || SYN.debit.includes(x)));
  if (hi < 0) return null;
  const head = rows[hi].map(norm);
  const idx = (names) => head.findIndex((x) => names.includes(x));
  const col = { date: idx(SYN.date), amount: idx(SYN.amount), debit: idx(SYN.debit), credit: idx(SYN.credit), purpose: idx(SYN.purpose), payee: idx(SYN.payee), iban: idx(SYN.iban), cur: idx(SYN.cur) };
  const sample = rows.slice(hi + 1, hi + 30).map((r) => r[col.amount >= 0 ? col.amount : col.debit] || "");
  const decimal = sample.some((s) => /\.\d{2}\s*$/.test(s)) && !sample.some((s) => /,\d{2}\s*$/.test(s)) ? "." : ",";
  const out = [], warnings = [];
  for (const r of rows.slice(hi + 1)) {
    const date = parseDate(r[col.date]);
    let amount = col.amount >= 0 ? parseAmount(r[col.amount], { decimal }) : null;
    if (amount == null && (col.debit >= 0 || col.credit >= 0)) {
      const d = col.debit >= 0 ? parseAmount(r[col.debit], { decimal }) : null, c = col.credit >= 0 ? parseAmount(r[col.credit], { decimal }) : null;
      if (d != null || c != null) amount = (c ?? 0) - Math.abs(d ?? 0);
    }
    if (!date || amount == null) { warnings.push({ code: "row", text: "A line without a valid date or amount was skipped." }); continue; }
    out.push({ date, amount, payee: col.payee >= 0 ? r[col.payee] : "", purpose: col.purpose >= 0 ? r[col.purpose] : "", iban: col.iban >= 0 ? r[col.iban] : "" });
  }
  if (!out.length) return null;
  warnings.push({ code: "no-balance", text: "This CSV has no balances, so the sum check is not possible." });
  return [statement({ format: "csv", label: "CSV", currency: col.cur >= 0 ? rows[hi + 1]?.[col.cur] || "EUR" : "EUR", rows: out, warnings })];
}

export function parseCsvStatements(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new ImportError("empty", "The file is empty.");
  const res = sparkasse(rows) || comdirect(rows) || generic(rows);
  if (!res) throw new ImportError("csv-columns", "The CSV file has no date and amount columns that can be recognised.");
  return res;
}

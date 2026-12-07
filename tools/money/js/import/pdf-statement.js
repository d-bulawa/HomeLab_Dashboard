// Bank statement PDFs (text layer) → statement. One engine, one config per bank/layout.
// The engine looks for: own IBAN, period, opening/closing balance rows, booking blocks (a row that starts
// with a date, following rows belong to it until the next date row or a balance row). A layout it cannot
// make sense of gives an ImportError, never guessed numbers, and the sum check in the preview compares
// opening balance + bookings with the closing balance.
//
// UNVERIFIED against real statements (none were available): the layouts follow public descriptions.
// Real files: use "Diagnose" in the import view (anonymised structure) and adjust the config below.

import { buildRows, AMOUNT_CELL, DATE_CELL } from "./pdf-rows.js";
import { statement, ImportError } from "./errors.js";
import { parseAmount } from "../model/money.js";
import { parseDate } from "../model/dates.js";
import { splitComdirectText } from "./csv-formats.js";

const IBAN_RE = /\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?)\b/;
const SKIP_ROW = /^(seite \d+|bitte beachten|übertrag|uebertrag|buchungstag|buchung\b.*\bwert|datum\b.*\bwert|kontoauszug\b|ihre sparkasse|comdirect bank|vorsitzende|sitz der|ust-id|amtsgericht|hrb )/i;
const BAL_OLD = /^(alter kontostand|kontostand vorher|vorheriger kontostand)/i;
const BAL_NEW = /^(neuer kontostand|kontostand neu|aktueller kontostand)/i;
const BAL_AT = /^kontostand (?:am|vom|zum)\s/i;

const TYPES = /^(lastschrift|basislastschrift|folgelastschrift|firmenlastschrift|gutschrift|[üu]berweisung|dauerauftrag|entgelt|gehalt|lohn|kartenzahlung|abschluss|retoure|r[üu]cklastschrift|bargeld|geldautomat|echtzeit|zinsen|umbuchung|dauerauftrag|euro-?[üu]berweisung|sepa.*)$/i;

export const BANKS = {
  sparkasse: {
    id: "sparkasse", label: "Sparkasse (PDF)", detect: /sparkasse/i,
    // booking text on its own line (LASTSCHRIFT), then payee, then purpose
    describe(lines, first) {
      const type = lines.length && TYPES.test(lines[0]) ? lines.shift() : first.type;
      return { type, payee: lines.shift() || "", purpose: lines.join(" ") };
    },
  },
  comdirect: {
    id: "comdirect", label: "comdirect (PDF)", detect: /comdirect/i,
    // columns Buchungstag | Wertstellung | Vorgang | Buchungstext (labelled: Empfänger: … Buchungstext: … Ref. …)
    describe(lines, first) {
      const parts = splitComdirectText(lines.join(" "));
      return { type: first.type, payee: parts.payee, purpose: parts.purpose || (parts.payee ? "" : lines.join(" ")), iban: parts.iban, ref: parts.ref };
    },
  },
};

export function detectBank(pages) {
  const text = pages.map((p) => p.items.map((i) => i.str).join(" ")).join(" ");
  return Object.values(BANKS).find((b) => b.detect.test(text)) || null;
}

const isBalanceRow = (t) => BAL_OLD.test(t) || BAL_NEW.test(t) || BAL_AT.test(t);
const lastAmount = (cells) => { for (let i = cells.length - 1; i >= 0; i--) if (AMOUNT_CELL.test(cells[i].text)) return i; return -1; };

export function parsePdfStatement(pages, bank = detectBank(pages)) {
  if (!bank) throw new ImportError("unknown-layout", "This PDF is not recognised as a statement of a supported bank (Sparkasse, comdirect). Use the CSV or CAMT.053 export of your online banking, or the diagnosis to check the layout.");
  const rows = buildRows(pages);
  const full = rows.map((r) => r.text).join("\n");
  const iban = (IBAN_RE.exec(full)?.[1] || "").replace(/\s+/g, "");

  // period: "vom 01.02.2024 bis 29.02.2024", "Zeitraum: 01.02.2024 - 29.02.2024", "Kontoauszug 2/2024"
  const per = /(?:vom|zeitraum:?|von)\s*(\d{2}\.\d{2}\.\d{4})\s*(?:bis|-|–)\s*(\d{2}\.\d{2}\.\d{4})/i.exec(full);
  let from = per ? parseDate(per[1]) : null, to = per ? parseDate(per[2]) : null;

  // balances
  let opening = null, closing = null;
  const balances = [];
  for (const r of rows) {
    if (!isBalanceRow(r.text)) continue;
    const i = lastAmount(r.cells);
    if (i < 0) continue;
    const v = parseAmount(r.cells[i].text);
    if (v == null) continue;
    balances.push({ kind: BAL_OLD.test(r.text) ? "old" : BAL_NEW.test(r.text) ? "new" : "at", v, date: parseDate((/(\d{2}\.\d{2}\.\d{4})/.exec(r.text) || [])[1]) });
  }
  opening = (balances.find((b) => b.kind === "old") || balances.find((b) => b.kind === "at"))?.v ?? null;
  closing = ([...balances].reverse().find((b) => b.kind === "new") || (balances.length > 1 ? balances[balances.length - 1] : null))?.v ?? null;
  const atDates = balances.filter((b) => b.kind === "at" && b.date).map((b) => b.date).sort();
  if (!to && atDates.length > 1) to = atDates[atDates.length - 1];
  if (!from && atDates.length > 1) from = atDates[0];

  const yearEnd = to ? to.slice(0, 4) : (/\b(20\d{2})\b/.exec(full) || [])[1];
  const monthEnd = to ? Number(to.slice(5, 7)) : 12;
  const dateOf = (text) => {
    const m = /^(\d{2})\.(\d{2})\.(\d{2}|\d{4})?$/.exec(text);
    if (!m) return null;
    if (m[3]) return parseDate(text);
    if (!yearEnd) return null;
    const y = Number(yearEnd) - (Number(m[2]) > monthEnd ? 1 : 0);
    return parseDate(text, { year: y });
  };

  // booking blocks
  const out = [], warnings = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    if (cur.amount == null) warnings.push({ code: "row", text: "A booking without a recognisable amount was skipped." });
    else {
      const d = bank.describe([...cur.lines], cur);
      out.push({ date: cur.date, valuta: cur.valuta, amount: cur.amount, ...d });
    }
    cur = null;
  };
  for (const r of rows) {
    if (isBalanceRow(r.text)) { flush(); continue; }
    if (SKIP_ROW.test(r.text) && !DATE_CELL.test(r.cells[0]?.text || "")) { flush(); continue; }
    const c0 = r.cells[0]?.text || "";
    if (DATE_CELL.test(c0) && r.cells[0].x < r.width * 0.3) {
      flush();
      const date = dateOf(c0);
      if (!date) { warnings.push({ code: "row", text: "A line with an unreadable date was skipped." }); continue; }
      let k = 1, valuta = date;
      if (r.cells[1] && DATE_CELL.test(r.cells[1].text)) { valuta = dateOf(r.cells[1].text) || date; k = 2; }
      cur = { date, valuta, amount: null, lines: [], type: "" };
      absorb(r, k);
      continue;
    }
    if (cur) absorb(r, 0);
  }
  flush();

  function absorb(r, from0) {
    const ai = lastAmount(r.cells);
    const rest = [];
    r.cells.forEach((c, i) => {
      if (i < from0) return;
      if (i === ai && cur.amount == null && c.x2 > r.width * 0.55) { cur.amount = parseAmount(c.text); return; }
      rest.push(c.text);
    });
    if (rest.length) {
      if (from0 > 0 && rest.length > 1 && !cur.type) { cur.type = rest.shift(); }   // column "Vorgang" next to the dates
      cur.lines.push(rest.join(" "));
    }
  }

  if (!out.length && !balances.length) throw new ImportError("layout", "The PDF was recognised as a statement of a supported bank, but no bookings or balances were found. The layout probably differs from the supported one. Use the CSV or CAMT.053 export, or the diagnosis.");
  if (!out.length) warnings.push({ code: "empty", text: "The statement contains no bookings." });
  if (opening == null || closing == null) warnings.push({ code: "no-balance", text: "Opening or closing balance was not found, so the sum check is not possible." });
  if (!iban) warnings.push({ code: "no-iban", text: "The account number (IBAN) was not found in the statement." });
  return statement({ format: `${bank.id}-pdf`, label: bank.label, bank: bank.id, iban, currency: "EUR", from, to, opening, closing, rows: out, warnings });
}

// PayPal and Amazon by file import: the user exports the activity / order history from the shop's own site and
// drops the file here. No sign-in, no page reading. A file row tells what a bank booking was for (shop, item), and is
// matched to the bank booking by amount and date; the result goes into the booking's note.
//
// UNVERIFIED layouts (built from the documented column names, never checked against a real export):
//   PayPal "Activity" CSV (Reports → Activity): German "Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto",
//     "Entgelt","Netto",…,"Transaktionscode","Artikelbezeichnung"; English "Date","Time","TimeZone","Name","Type","Status",
//     "Currency","Gross","Fee","Net",…,"Transaction ID","Item Title". Dates dd.mm.yyyy (German) or mm/dd/yyyy (English).
//   Amazon "Request My Data" → Retail.OrderHistory.1.csv: "Order ID","Order Date","Currency","Total Owed","Product Name",
//     "Quantity"; older Order History Report: "order id","order date","title","item total". One order = sum of its lines.
// A file that has none of these headers is refused with a message instead of guessing.

import { parseCsv, decodeText } from "../import/csv.js";
import { parseAmount } from "../model/money.js";
import { parseDate, diffDays, validIso } from "../model/dates.js";
import { clean } from "../model/txn.js";

export class EnrichError extends Error {}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[\s_"]+/g, "");
const HEAD = {
  paypal: { date: ["datum", "date"], name: ["name"], type: ["typ", "type"], status: ["status"], currency: ["währung", "currency"], gross: ["brutto", "gross"], id: ["transaktionscode", "transactionid"], item: ["artikelbezeichnung", "itemtitle"] },
  amazon: { id: ["orderid", "bestellnummer"], date: ["orderdate", "bestelldatum"], currency: ["currency", "währung"], total: ["totalowed", "itemtotal", "gesamtbetrag"], item: ["productname", "title", "artikel"] },
};
const SKIP_TYPE = /währungsumrechnung|currency conversion|bankgutschrift|bank deposit|auszahlung|withdraw|zurückbehaltung|hold|general authorization|allgemeine autorisierung|reserve/i;

function findHeader(rows, spec, need) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cols = rows[i].map(norm);
    const idx = {};
    for (const [key, names] of Object.entries(spec)) { const at = cols.findIndex((c) => names.includes(c)); if (at >= 0) idx[key] = at; }
    if (need.every((k) => idx[k] != null)) return { at: i, idx, de: cols.includes("datum") || cols.includes("brutto") || cols.includes("bestelldatum") };
  }
  return null;
}

/** "03/05/2024" (US order, as the English exports) or the usual formats → ISO. */
function dateOf(text, { de }) {
  const s = String(text ?? "").trim();
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (m && !de) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; const iso = `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; return validIso(iso) ? iso : null; }
  return parseDate(s.split(/[ T]/)[0]);
}

/** PayPal activity CSV → rows { src, id, date, amount (cents, the effect on the bank booking: − = paid), currency, name, item }. */
export function parsePaypal(bytes) {
  const rows = parseCsv(decodeText(bytes));
  const head = findHeader(rows, HEAD.paypal, ["date", "gross", "status"]);
  if (!head) throw new EnrichError("This does not look like a PayPal activity file.");
  const { idx, de } = head;
  const out = [];
  for (const r of rows.slice(head.at + 1)) {
    if (/^(abgeschlossen|completed)$/i.test((r[idx.status] || "").trim()) === false) continue;
    if (idx.type != null && SKIP_TYPE.test(r[idx.type] || "")) continue;
    const date = dateOf(r[idx.date], { de });
    const amount = parseAmount(r[idx.gross], { decimal: de ? "," : "." });
    if (!date || amount == null || amount === 0) continue;
    out.push({ src: "paypal", id: clean(r[idx.id], 40), date, amount, currency: clean(r[idx.currency], 3).toUpperCase() || "EUR", name: clean(r[idx.name], 80), item: clean(idx.item != null ? r[idx.item] : "", 120) });
  }
  if (!out.length) throw new EnrichError("The file has no completed payments.");
  return out;
}

/** Amazon order history CSV → one row per order (lines summed), amount negative. */
export function parseAmazon(bytes) {
  const rows = parseCsv(decodeText(bytes));
  const head = findHeader(rows, HEAD.amazon, ["id", "date", "total"]);
  if (!head) throw new EnrichError("This does not look like an Amazon order history.");
  const { idx, de } = head;
  const orders = new Map();
  for (const r of rows.slice(head.at + 1)) {
    const id = clean(r[idx.id], 40);
    const date = dateOf(r[idx.date], { de });
    const total = parseAmount(String(r[idx.total] ?? "").replace(/^'/, ""), { decimal: de ? "," : "." });
    if (!id || !date || total == null) continue;
    const o = orders.get(id) || { src: "amazon", id, date, amount: 0, currency: clean(idx.currency != null ? r[idx.currency] : "", 3).toUpperCase() || "EUR", name: "Amazon", items: [] };
    o.amount -= Math.abs(total);
    if (idx.item != null && r[idx.item]) o.items.push(clean(r[idx.item], 60));
    if (date < o.date) o.date = date;
    orders.set(id, o);
  }
  const out = [...orders.values()].filter((o) => o.amount !== 0).map((o) => ({ ...o, item: o.items.slice(0, 3).join(", ") + (o.items.length > 3 ? ` (+${o.items.length - 3})` : "") }));
  if (!out.length) throw new EnrichError("The file has no orders.");
  return out;
}

export function readEnrichFile(kind, bytes) { return kind === "paypal" ? parsePaypal(bytes) : parseAmazon(bytes); }

const HINT = { paypal: /paypal/i, amazon: /amazon|amzn/i };

/** The text that goes into the note of the matched booking. */
export const noteText = (row) => clean(row.src === "paypal" ? `PayPal: ${[row.name, row.item].filter(Boolean).join(" – ")}` : `Amazon ${row.id}: ${row.item || ""}`, 280);

/**
 * Pair file rows with bank bookings of one kind: same amount and currency, date within `days`, the booking text
 * names the service (PayPal / Amazon). One row matches one booking and the other way round (nearest date first).
 * Returns { matches: [{ row, txn, days }], unmatched: row[], text(row) }.
 */
export function matchExternal(rows, txns, { days = 4 } = {}) {
  const pairs = [];
  rows.forEach((row, ri) => {
    const hint = HINT[row.src];
    for (const txn of txns) {
      if (txn.amount !== row.amount || txn.currency !== row.currency) continue;
      if (hint && !hint.test(`${txn.payee} ${txn.purpose}`)) continue;
      const d = Math.abs(diffDays(txn.date, row.date));
      if (d <= days) pairs.push({ ri, txn, d });
    }
  });
  pairs.sort((a, b) => a.d - b.d || a.ri - b.ri);
  const usedRow = new Set(), usedTxn = new Set(), matches = [];
  for (const p of pairs) {
    if (usedRow.has(p.ri) || usedTxn.has(p.txn.id)) continue;
    usedRow.add(p.ri); usedTxn.add(p.txn.id);
    matches.push({ row: rows[p.ri], txn: p.txn, days: p.d });
  }
  matches.sort((a, b) => a.txn.date.localeCompare(b.txn.date));
  return { matches, unmatched: rows.filter((_, i) => !usedRow.has(i)) };
}

/** Note after adding the text: keeps what the user wrote, adds nothing twice, stays within 300 characters. */
export function withNote(existing, text) {
  const cur = clean(existing, 300);
  if (!text || cur.includes(text)) return cur;
  return clean(cur ? `${cur} | ${text}` : text, 300);
}

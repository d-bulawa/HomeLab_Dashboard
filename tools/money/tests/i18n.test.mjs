// Every English UI string in js/ has a German entry in js/i18n-de.js, and no entry is stale.
// t("…") and tn(n, "…", "…") calls are found in the source; strings that reach t() as variables
// (parser messages, labels from tables) are listed in EXTRA.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DE } from "../js/i18n-de.js";
import { DEFAULT_CATEGORIES } from "../js/model/categories.js";
import { PERIODS } from "../js/model/stats.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
const S = String.raw`"((?:[^"\\]|\\.)*)"`;
const EXTRA = [
  // import errors and warnings (js/import/*.js), shown through t()
  "The XML file is damaged and cannot be read.", "The file has no account statement (camt.053 expected).",
  "An entry that is not booked yet was skipped.", "An entry without a valid amount was skipped.", "An entry without a date was skipped.",
  "A line without a valid date or amount was skipped.", "Entries marked as pending were skipped.", "A line without a valid date was skipped.", "A line without a valid amount was skipped.",
  "This CSV has no balances, so the sum check is not possible.", "The file is empty.", "The CSV file has no date and amount columns that can be recognised.",
  "The PDF is password protected. Save an unprotected copy from your online banking and import that.", "The PDF could not be read.",
  "This PDF is not recognised as a statement of a supported bank (Sparkasse, comdirect). Use the CSV or CAMT.053 export of your online banking, or the diagnosis to check the layout.",
  "A booking without a recognisable amount was skipped.", "A line with an unreadable date was skipped.", "The statement contains no bookings.",
  "Opening or closing balance was not found, so the sum check is not possible.", "The account number (IBAN) was not found in the statement.", "The PDF was recognised as a statement of a supported bank, but no bookings or balances were found. The layout probably differs from the supported one. Use the CSV or CAMT.053 export, or the diagnosis.",
  "The file is larger than 25 MB.", "PDF reading is not available here.", "This file type is not supported. Import a PDF statement, a CSV export or a CAMT.053 XML file.", "This XML file is not a CAMT.053 statement.",
  // enrichment: file errors, Paperless errors, labels from tables
  "This does not look like a PayPal activity file.", "The file has no completed payments.", "This does not look like an Amazon order history.", "The file has no orders.",
  "Paperless is not reachable", "Paperless refused the token", "Amount fits", "Date fits", "Sender fits", "PayPal activity (CSV)", "Amazon order history (CSV)",
  // labels kept in tables
  "Checking Account", "Savings Account", "Credit Card", "Securities Account", "Owner", "Can Edit", "Read Only",
  "{n} booking would match", "{n} bookings would match", "Overview", "Transactions", "Recurring", "Categories", "Import", "Accounts",
  "Payee or Purpose", "Payee", "Purpose", "Income and Expenses", "Expenses", "Income",
  "every week", "every month", "every quarter", "every year", "Weekly", "Monthly", "Quarterly", "Yearly", "Active", "Ended", "All",
  "Date", "Payee", "Purpose", "Amount", "Status", "Skip",
  "New", "Already imported", "Skipped", "Fix this",
];

function strings() {
  const out = new Set();
  const walk = (d) => fs.readdirSync(d).forEach((f) => {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) return walk(p);
    if (!p.endsWith(".js") || p.endsWith("i18n-de.js")) return;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(new RegExp(String.raw`\bt\(\s*` + S, "g"))) out.add(m[1]);
    for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + S + String.raw`\s*,\s*` + S, "g"))) { out.add(m[1]); out.add(m[2]); }
  });
  walk(root);
  for (const x of EXTRA) out.add(x);
  for (const c of DEFAULT_CATEGORIES) out.add(c.name);
  for (const [, label] of PERIODS) out.add(label);
  return out;
}

test("German dictionary covers every UI string", () => {
  const unescape = (s) => s.replace(/\\"/g, '"');
  const used = strings();
  assert.deepEqual([...used].map(unescape).filter((s) => !(s in DE)), []);
  const usedU = new Set([...used].map(unescape));
  assert.deepEqual(Object.keys(DE).filter((k) => !usedU.has(k)), []);
});

// Paperless-ngx: find the document (invoice, receipt) that belongs to a booking and link it.
//
// Everything sits behind a small client interface, so the matching and the UI never know whether the
// documents are invented (MockPaperless, ?mock=1 and the online demo) or come from a real server:
//   client.candidates(txn) → Promise<Doc[]>      documents that might belong to the booking
//   client.docUrl(id)      → string | ""         address of the document in Paperless
// A Doc is { id, title, created (ISO date), correspondent (name or ""), amounts: cents[] }.
//
// UNVERIFIED (from the Paperless-ngx REST documentation, never run against a real server):
//   GET {base}/api/documents/?created__date__gte=..&created__date__lte=..&page_size=100&ordering=-created
//   GET {base}/api/correspondents/?page_size=1000
//   Authorization: Token <token>; Accept: application/json; version=5
//   a document has id, title, created, correspondent (id or null), content (OCR text), custom_fields [{field, value}]
//   a monetary custom field comes as "EUR12.34". Calling the server straight from the browser needs CORS to be
//   allowed for this dashboard's address in Paperless (PAPERLESS_CORS_ALLOWED_HOSTS).

import { clean } from "../model/txn.js";
import { addDays, diffDays, validIso } from "../model/dates.js";
import { parseAmount } from "../model/money.js";

const WINDOW_BEFORE = 75;   // an invoice is dated before it is paid ...
const WINDOW_AFTER = 7;     // ... or a few days after (receipts)

/** All amounts (cents, positive) that appear in a document: monetary custom fields and money in the text. */
export function docAmounts({ content = "", custom_fields = [] } = {}) {
  const out = new Set();
  for (const f of custom_fields || []) {
    const m = /^([A-Z]{3})?\s*(-?\d+(?:\.\d{1,2})?)$/.exec(String(f?.value ?? "").trim());
    if (m) { const c = parseAmount(m[2], { decimal: "." }); if (c != null) out.add(Math.abs(c)); }
  }
  const text = String(content);
  for (const m of text.matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})(?![\d,])/g)) { const c = parseAmount(m[1], { decimal: "," }); if (c != null) out.add(c); }
  for (const m of text.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?![\d.])/g)) { const c = parseAmount(m[1], { decimal: "." }); if (c != null) out.add(c); }
  return [...out];
}

const words = (s) => new Set(clean(s).toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length >= 4));

/** Does the correspondent name share a word with the payee or purpose? (suffixes like GmbH are too short to count) */
function nameMatches(doc, txn) {
  const a = words(doc.correspondent), b = words(`${txn.payee} ${txn.purpose}`);
  for (const w of a) if (b.has(w)) return true;
  return false;
}

/**
 * Score documents against one booking. Amount (3) is the strongest sign, then the date window (2: close,
 * 1: within the window) and the correspondent (2). A document needs the amount or the correspondent plus the
 * date to be offered at all; best first. Returns [{ doc, score, why: ["amount","date","correspondent"] }].
 */
export function matchDocuments(txn, docs) {
  const want = Math.abs(txn.amount);
  const out = [];
  for (const doc of docs) {
    if (!doc || !validIso(doc.created)) continue;
    const days = diffDays(txn.date, doc.created);          // booking after the document = positive
    const inWindow = days >= -WINDOW_AFTER && days <= WINDOW_BEFORE;
    const why = [];
    let score = 0;
    if ((doc.amounts || []).includes(want)) { score += 3; why.push("amount"); }
    if (inWindow) { score += days >= -2 && days <= 30 ? 2 : 1; why.push("date"); }
    if (nameMatches(doc, txn)) { score += 2; why.push("correspondent"); }
    if (!inWindow && !why.includes("amount")) continue;
    if (score < 3 || (why.length === 1 && why[0] === "date")) continue;
    if (!inWindow) score -= 1;
    out.push({ doc, score, why });
  }
  return out.sort((a, b) => b.score - a.score || Math.abs(diffDays(txn.date, a.doc.created)) - Math.abs(diffDays(txn.date, b.doc.created)));
}

/** Link stored on a booking: { src: "paperless", id, title } */
export const makeLink = (doc) => ({ src: "paperless", id: String(doc.id), title: clean(doc.title, 120) });

// ---------- clients ----------

export class MockPaperless {
  constructor(docs) { this.kind = "mock"; this.docs = docs; }
  async candidates() { return this.docs; }
  docUrl() { return ""; }
}

export class HttpPaperless {
  constructor({ url, token }) {
    this.kind = "http";
    this.base = String(url || "").trim().replace(/\/+$/, "");
    this.token = token || "";
    this.names = null;
  }
  get configured() { return !!(this.base && this.token); }
  async get(path) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    let res;
    try { res = await fetch(`${this.base}${path}`, { headers: { Authorization: `Token ${this.token}`, Accept: "application/json; version=5" }, signal: ctrl.signal, cache: "no-store", credentials: "omit" }); }
    catch { throw new Error("Paperless is not reachable"); }
    finally { clearTimeout(timer); }
    if (res.status === 401 || res.status === 403) throw new Error("Paperless refused the token");
    if (!res.ok) throw new Error(`Paperless answered ${res.status}`);
    return res.json();
  }
  async correspondentNames() {
    if (this.names) return this.names;
    const r = await this.get("/api/correspondents/?page_size=1000");
    this.names = new Map((r.results || []).map((c) => [c.id, String(c.name || "")]));
    return this.names;
  }
  async candidates(txn) {
    const from = addDays(txn.date, -WINDOW_BEFORE), to = addDays(txn.date, WINDOW_AFTER);
    const q = `created__date__gte=${from}&created__date__lte=${to}&page_size=100&ordering=-created`;
    const [r, names] = await Promise.all([this.get(`/api/documents/?${q}`), this.correspondentNames().catch(() => new Map())]);
    return (r.results || []).map((d) => ({
      id: d.id, title: String(d.title || ""), created: String(d.created || "").slice(0, 10),
      correspondent: d.correspondent != null ? names.get(d.correspondent) || "" : "", amounts: docAmounts(d),
    }));
  }
  docUrl(id) { return this.base ? `${this.base}/documents/${encodeURIComponent(id)}/details` : ""; }
}

/** Synthetic documents that fit the sample bookings (invented shops, no real data). */
export function mockDocs() {
  return [
    { id: 101, title: "Rechnung Strom Oktober", created: "2026-10-28", correspondent: "Stadtwerke Musterstadt", amounts: [6200] },
    { id: 102, title: "Rechnung Online Shop Beispiel 778812", created: "2026-11-18", correspondent: "Online Shop Beispiel", amounts: [4990] },
    { id: 103, title: "Beitragsrechnung Hausrat", created: "2026-09-20", correspondent: "Muster Versicherung AG", amounts: [11840] },
    { id: 104, title: "Rechnung Internet November", created: "2026-11-02", correspondent: "NetzKom GmbH", amounts: [3999] },
    { id: 105, title: "Kassenbon Wochenendeinkauf", created: "2026-11-21", correspondent: "MusterMarkt Nord", amounts: [31250] },
  ];
}

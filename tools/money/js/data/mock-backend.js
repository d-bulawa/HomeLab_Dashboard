// In-memory backend for ?mock=1 and the online demo: the sample data (invented, see sample.js) with the
// same interface as the HTTP backend, including roles. State "empty" starts without accounts,
// "offline" fails every call, "loading" never answers.

import { makeSample } from "./sample.js";
import { normalize, planImport } from "../model/txn.js";
import { roleOf, can } from "../model/access.js";
import { ConflictError, NetworkError, ServerError } from "./errors.js";

const ME = { id: "demo", name: "You" };
const clone = (x) => structuredClone(x);

export class MockBackend {
  constructor({ state = "" } = {}) {
    this.kind = "mock";
    this.state = state;
    this.user = ME;
    this.docs = new Map();
    this.users = [{ id: "partner", name: "Partner" }, { id: "guest", name: "Guest" }];
    if (state !== "empty") {
      const s = makeSample();
      for (const a of s.accounts) {
        const { opening, balance, ...meta } = a;
        let mine = s.txns.filter((t) => t.account === a.id);
        const extra = a.id === "a_giro" ? shopBookings(a, mine) : [];
        mine = mine.concat(extra);
        const dates = mine.map((t) => t.date).sort();
        const statements = dates.length ? [{ id: "s_sample", at: "2026-12-01T08:00:00Z", by: "Sample", format: "sample", from: dates[0], to: "2026-11-30", opening, closing: balance + extra.reduce((x, t) => x + t.amount, 0), count: mine.length, added: mine.length, check: "ok" }] : [];
        this.docs.set(a.id, { schema: 1, ...meta, openingBalance: opening, txns: Object.fromEntries(mine.map((t) => [t.id, t])), statements, rules: [], categories: [], dismissed: {}, version: 1 });
      }
    }
  }

  async gate() {
    if (this.state === "offline") throw new NetworkError("Server Unreachable");
    if (this.state === "loading") await new Promise(() => {});
  }
  view(doc) {
    const role = roleOf(doc, this.user.id);
    const { shares, ...rest } = clone(doc);
    return { ...rest, role, ...(role === "owner" ? { shares } : {}), version: String(doc.version) };
  }
  need(id, action) {
    const doc = this.docs.get(id);
    const role = roleOf(doc, this.user.id);
    if (!doc || role === "none") throw new ServerError("Account Not Found", 404);
    if (!can(role, action)) throw new ServerError(action === "write" ? "You can only read this account" : "Only the owner can do this", 403);
    return doc;
  }

  async health() { await this.gate(); return { ok: true, auth: "mock", version: "mock" }; }
  async whoami() { await this.gate(); return this.user; }
  async listUsers() { await this.gate(); return clone(this.users); }
  async listAccounts() {
    await this.gate();
    return [...this.docs.values()].filter((d) => roleOf(d, this.user.id) !== "none").map((d) => {
      const v = this.view(d); const dates = Object.values(d.txns).map((t) => t.date).sort();
      return { ...v, txns: undefined, statements: undefined, rules: undefined, count: dates.length, from: dates[0] || null, to: dates[dates.length - 1] || null };
    });
  }
  async loadAccount(id) { await this.gate(); this.need(id, "view"); return this.view(this.docs.get(id)); }
  async createAccount(meta) {
    await this.gate();
    const id = `a_${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`;
    const doc = { schema: 1, id, name: meta.name, bank: meta.bank || "", kind: meta.kind || "giro", currency: meta.currency || "EUR", iban: (meta.iban || "").replace(/\s+/g, "").toUpperCase(), owner: this.user.id, ownerName: this.user.name, shares: {}, txns: {}, statements: [], rules: [], categories: [], dismissed: {}, version: 1 };
    this.docs.set(id, doc);
    return this.view(doc);
  }
  async patchAccount(id, meta) { await this.gate(); const d = this.need(id, "meta"); Object.assign(d, meta); d.version++; return this.view(d); }
  async deleteAccount(id) { await this.gate(); this.need(id, "delete"); this.docs.delete(id); }
  async saveData(id, version, data) {
    await this.gate();
    const d = this.need(id, "write");
    if (String(d.version) !== String(version)) throw new ConflictError(this.view(d));
    Object.assign(d, clone(data)); d.version++;
    return { version: String(d.version) };
  }
  async setShares(id, shares) {
    await this.gate();
    const d = this.need(id, "share");
    for (const k of Object.keys(shares)) if (!this.users.some((u) => u.id === k)) throw new ServerError("Unknown user: they must sign in once first", 400);
    d.shares = clone(shares); d.version++;
    return this.view(d);
  }
  async listBackups() { await this.gate(); return []; }
}

/** Two online-shop bookings (invented) for the Checking account, so PayPal and Amazon files can be tried in the sample mode. */
function shopBookings(account, existing) {
  const rows = [
    { date: "2026-11-06", amount: -3990, payee: "PayPal (Europe) S.a.r.l. et Cie, S.C.A.", purpose: "PP.1234.PP . Fahrradladen Beispiel", type: "LASTSCHRIFT" },
    { date: "2026-11-11", amount: -2500, payee: "AMAZON PAYMENTS EUROPE S.C.A.", purpose: "302-3333333-4444444 AMZN Mktp DE", type: "LASTSCHRIFT" },
  ];
  return planImport(existing, rows.map((r) => normalize(r, { account: account.id, currency: account.currency, src: "sample" }).txn)).add;
}

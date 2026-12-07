// Entry point: app state (accounts and their bookings), the backend (money-api, or MockBackend with ?mock=1 and
// in the online demo) and the sections. Bookings live on the server; statement files are read in this browser
// and never uploaded.

import { initLang, initTheme, applyTheme, t, tn } from "./i18n.js";
import * as S from "./settings.js";
import { createStore } from "./store.js";
import { VERSION } from "./version.js";
import { MockBackend } from "./data/mock-backend.js";
import { HttpBackend } from "./data/http-backend.js";
import { ConflictError, AuthError, NetworkError } from "./data/errors.js";
import { can } from "./model/access.js";
import { h, clear } from "./ui/dom.js";
import { closePopover, toast } from "./ui/popover.js";
import { mountHeader, TABS } from "./ui/header.js";
import { mountStatus } from "./ui/status.js";
import { mountImport } from "./ui/import.js";
import { mountTransactions } from "./ui/transactions.js";
import { mountAccounts } from "./ui/accounts.js";
import { mountOverview } from "./ui/overview.js";
import { mountRecurring } from "./ui/recurring.js";
import { mountCategories } from "./ui/categories.js";
import { DEFAULT_FILTERS } from "./model/view.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";
const MOCK_STATE = params.get("state") || "";

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try { const res = await fetch("./config.json", { cache: "no-store" }); return res.ok ? await res.json() : {}; } catch { return {}; }
}

const DATA_KEYS = ["txns", "statements", "rules", "categories", "dismissed"];

async function start() {
  initLang();
  initTheme();
  document.body.append(h("div", { class: "mn-verbadge", "aria-hidden": "true", title: `Mace Money ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const demo = config.demo === true;
  const MOCK = MOCK_PARAM || demo;
  const root = document.getElementById("app");
  const store = createStore({ tab: "overview", filters: { ...DEFAULT_FILTERS }, status: "loading", error: "", errorKind: "", user: null, accounts: [], docs: {} });
  let backend = MOCK ? new MockBackend({ state: MOCK_STATE }) : null;
  let views = [];
  let jump = null;     // { tab, prev, applied } while a jump's filters are in force

  const app = {
    store, config, mock: MOCK, demo,
    get backend() { return backend; },
    get user() { return store.get().user; },
    setTab(tab) {
      if (store.get().tab === tab) return;
      closePopover({ restoreFocus: false });
      const j = jump;
      if (j && tab !== j.tab) {         // leaving the view a jump filtered: give back the filters from before, unless the user changed them there
        jump = null;
        store.set({ tab, ...(store.get().filters === j.applied ? { filters: j.prev } : {}) });
      } else store.set({ tab });
    },
    setFilters(patch) { store.set({ filters: { ...store.get().filters, ...patch } }); },
    /** Open a view with filters that only belong to this jump (e.g. "Show Contract"): they are undone when you leave that view. */
    jumpTo(tab, patch) {
      const prev = jump && store.get().filters === jump.applied ? jump.prev : store.get().filters;
      const applied = { ...store.get().filters, ...patch };
      jump = { tab, prev, applied };
      store.set({ filters: applied });
      app.setTab(tab);
    },
    remount: () => mount(),
    writable: () => Object.values(store.get().docs).filter((d) => can(d.role, "write")),
    can,
    toast,

    async connect() {
      store.set({ status: "loading", error: "", errorKind: "" });
      if (!MOCK) {
        backend = new HttpBackend({ url: S.get("api-url") || config.apiUrl || `${location.protocol}//${location.hostname}:8789`, token: S.get("ha-token", ""), devUser: S.get("user", "") });
      }
      try {
        const health = await backend.health();
        if (!MOCK && health.auth === "homeassistant" && !S.get("ha-token")) return store.set({ status: "unconfigured" });
        const user = await backend.whoami();
        const accounts = await backend.listAccounts();
        const docs = {};
        for (const a of accounts) docs[a.id] = await backend.loadAccount(a.id);
        store.set({ status: "ready", user, accounts, docs, tab: accounts.length ? store.get().tab : "import" });
      } catch (err) {
        if (err instanceof AuthError) store.set({ status: "unconfigured", error: err.message });
        else if (err instanceof NetworkError) store.set({ status: "offline", error: err.message });
        else store.set({ status: "error", error: err?.message || String(err) });
      }
    },

    /** Replace one account's document and keep the account list in step. */
    setDoc(doc) {
      const s = store.get();
      const docs = { ...s.docs, [doc.id]: doc };
      const accounts = s.accounts.some((a) => a.id === doc.id) ? s.accounts.map((a) => (a.id === doc.id ? { ...a, name: doc.name, bank: doc.bank, kind: doc.kind, iban: doc.iban, shares: doc.shares, role: doc.role } : a)) : [...s.accounts, doc];
      store.set({ docs, accounts });
    },
    removeDoc(id) {
      const s = store.get();
      const { [id]: _gone, ...docs } = s.docs;
      store.set({ docs, accounts: s.accounts.filter((a) => a.id !== id) });
    },

    /**
     * Change the data of one account: fn(data) edits a copy of { txns, statements, rules, categories, dismissed }.
     * Saved with the version it started from; when someone else saved in between, fn runs again on their state.
     */
    async update(id, fn, summary) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const doc = store.get().docs[id];
        if (!doc) throw new Error("Account not found");
        const data = structuredClone(Object.fromEntries(DATA_KEYS.map((k) => [k, doc[k]])));
        fn(data);
        try {
          const r = await backend.saveData(id, doc.version, data, summary ? [{ summary }] : []);
          app.setDoc({ ...doc, ...data, version: r.version });
          return;
        } catch (err) {
          if (err instanceof ConflictError && err.doc) { app.setDoc(err.doc); continue; }
          throw err;
        }
      }
      throw new Error(t("The account was changed by someone else several times. Reload and try again."));
    },
    async createAccount(meta) { const doc = await backend.createAccount(meta); app.setDoc(doc); return doc; },
    async patchAccount(id, meta) { const doc = await backend.patchAccount(id, meta); app.setDoc({ ...store.get().docs[id], ...doc }); },
    async deleteAccount(id) { await backend.deleteAccount(id); app.removeDoc(id); },
    async setShares(id, shares) { const doc = await backend.setShares(id, shares); app.setDoc({ ...store.get().docs[id], ...doc }); },

    /** Runs fn; failures become a toast. */
    async act(fn) {
      try { return await fn(); } catch (err) { console.warn(err?.name); toast(t("Something went wrong: {msg}", { msg: err?.message || String(err) }), { error: true }); return undefined; }
    },
  };

  const MOUNTS = { overview: mountOverview, recurring: mountRecurring, categories: mountCategories, import: mountImport, transactions: mountTransactions, accounts: mountAccounts };

  function mount() {
    closePopover({ restoreFocus: false });
    views.forEach((v) => v?.destroy?.());
    views = [];
    document.title = "Mace Money";
    const header = h("header", { class: "m-header mn-header" });
    const tabRow = h("div", { class: "mn-tabrow" });
    const main = h("main", { class: "mn-main", id: "mn-main", tabindex: "-1" });
    clear(root, header, tabRow, main);
    views.push(mountHeader(app, header, tabRow));
    let tabView = null, shown = "";
    const show = () => {
      const s = store.get();
      const key = s.status === "ready" ? `tab:${s.tab}` : s.status;
      if (key === shown) return;
      shown = key;
      tabView?.destroy?.();
      clear(main);
      main.dataset.tab = s.status === "ready" ? s.tab : "status";
      tabView = s.status === "ready" ? MOUNTS[s.tab](app, main) : mountStatus(app, main);
    };
    views.push({ destroy: store.subscribe((changed) => { if (changed.has("tab") || changed.has("status")) show(); }) });
    views.push({ destroy: () => tabView?.destroy?.() });
    show();
    tabRow.hidden = store.get().status !== "ready";
    views.push({ destroy: store.subscribe((changed) => { if (changed.has("status")) tabRow.hidden = store.get().status !== "ready"; }) });
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") applyTheme(e.newValue === "dark" ? "dark" : "light");
    if (e.key === "np-lang") { initLang(); mount(); }
  });

  mount();
  app.connect();
}

start();

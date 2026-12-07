// Entry point: picks the data source (Komga, or the fake Komga with ?mock=1 / config "demo"),
// loads the catalog once, and routes between library, series and the readers via the URL hash
// (#/series/<id>, #/read/<bookId>), so the browser's back button closes the reader.

import { initLang, initTheme, applyTheme, t } from "./i18n.js";
import * as S from "./settings.js";
import { createStore } from "./store.js";
import { VERSION } from "./version.js";
import { KomgaClient } from "./data/komga-client.js";
import { createMockKomga } from "./data/mock-server.js";
import { assignTabs, normalizeView } from "./logic/catalog.js";
import { isAppleMobile } from "./logic/device.js";
import { h, clear } from "./ui/dom.js";
import { closePopover, toast } from "./ui/popover.js";
import { mountHeader } from "./ui/header.js";
import { mountLibrary } from "./ui/library.js";
import { mountSeries } from "./ui/series.js";
import { openReader } from "./ui/reader.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

function deviceId() {
  let id = S.get("device");
  if (!id) { id = `mace-library-${Math.random().toString(36).slice(2, 10)}`; S.set("device", id); }
  return id;
}

async function start() {
  initLang();
  initTheme();
  document.body.append(h("div", { class: "lb-verbadge", "aria-hidden": "true", title: `Mace Library ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const mock = MOCK_PARAM || config.demo === true;
  const conn = {
    url: S.get("url") || config.komgaUrl || "",
    auth: S.get("auth") || "key",
    key: S.get("key") || "", user: S.get("user") || "", pass: S.get("pass") || "",
  };
  const store = createStore({
    conn: { status: "connecting" }, loading: null, user: null,
    libraries: [], series: [], continue: [], continueState: "idle",
    tab: S.get("tab") === "ebooks" ? "ebooks" : "comics",
    views: { comics: normalizeView(S.getJson("view-comics")), ebooks: normalizeView(S.getJson("view-ebooks")) },
    route: { name: "library" },
  });

  let client = null;
  const app = {
    store, config, conn, mock,
    ios: isAppleMobile(navigator),
    get client() { return client; },
    /** Resolves with the client once Komga answered (deep links open before the connection). */
    whenOnline() {
      return new Promise((resolve, reject) => {
        let unsub = () => {};
        const check = () => {
          const st = store.get().conn.status;
          if (st === "online" && client) { unsub(); resolve(client); }
          else if (st !== "connecting") { unsub(); reject(new Error(t("No connection to Komga."))); }
        };
        unsub = store.subscribe(check);
        check();
      });
    },
    libraryTabs: () => ({ ...(config.libraryTabs || {}), ...S.getJson("library-tabs", {}) }),
    setLibraryTab(id, tab) {
      const m = S.getJson("library-tabs", {});
      if (tab === "auto") delete m[id]; else m[id] = tab;
      S.setJson("library-tabs", m);
      reloadCatalog();
    },
    setTab(tab) { S.set("tab", tab); store.set({ tab }); if (store.get().route.name !== "library") go("#/"); },
    setView(tab, view) {
      S.setJson(`view-${tab}`, view);
      store.set({ views: { ...store.get().views, [tab]: view } });
    },
    /** Run a client call; on failure show a toast and resolve undefined. */
    async act(fn, okText) {
      try { const r = await fn(); if (okText) toast(okText); return r; }
      catch (err) { toast(t("Something went wrong: {msg}", { msg: err?.message || String(err) }), { error: true }); return undefined; }
    },
    openSeries: (id) => go(`#/series/${id}`),
    openBook: (id) => go(`#/read/${id}`),
    back() { if (navDepth > 0) history.back(); else go("#/", true); },
    closeReader(seriesId) { if (navDepth > 0) history.back(); else go(seriesId ? `#/series/${seriesId}` : "#/", true); },
    /** A book's progress or read state changed: refresh the counts in the background. */
    refreshSoon() { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => refreshLight(), 600); },
    saveConnection(next) {
      Object.assign(conn, next);
      S.set("url", conn.url); S.set("auth", conn.auth);
      S.set("key", conn.auth === "key" ? conn.key : ""); S.set("user", conn.auth === "password" ? conn.user : ""); S.set("pass", conn.auth === "password" ? conn.pass : "");
      connect();
    },
    retry: () => connect(),
    remount: () => mount(),
  };

  // ── layout ──
  const headerEl = h("header", { class: "m-header lb-header" });
  const bannerEl = h("div", { class: "lb-bannerhost" });
  const mainEl = h("main", { class: "lb-main", id: "lb-main", tabindex: "-1" });
  clear(document.getElementById("app"), headerEl, bannerEl, mainEl);
  let header = null, view = null, reader = null, navDepth = 0, refreshTimer = null;

  function mount() {
    closePopover({ restoreFocus: false });
    header?.destroy?.();
    document.title = "Mace Library";   // tool titles are never translated
    header = mountHeader(app, headerEl);
    app.openProfile = header.openProfile;
    renderBanner();
    renderRoute(true);
  }

  // ── routing ──
  function parseHash() {
    const m = location.hash.match(/^#\/(series|read)\/([^/?#]+)/);
    return m ? { name: m[1], id: decodeURIComponent(m[2]) } : { name: "library" };
  }
  function go(hash, replace = false) {
    if (location.hash === hash) return;
    if (replace) { history.replaceState(null, "", hash); renderRoute(); }
    else { navDepth++; location.hash = hash; }
  }
  window.addEventListener("hashchange", () => renderRoute());
  window.addEventListener("popstate", () => { navDepth = Math.max(0, navDepth - 1); });

  function renderRoute(force = false) {
    const r = parseHash();
    store.set({ route: r });
    if (r.name === "read") {
      if (!reader || reader.bookId !== r.id) { reader?.close({ silent: true }); reader = openReader(app, r.id, { onClosed: () => { reader = null; } }); }
    } else if (reader) {
      const written = reader.close({ silent: true });
      reader = null;
      showUnder(r, force);
      Promise.resolve(written).then(() => view?.reload?.());   // progress saved: refresh the series
      return;
    }
    showUnder(r, force);
  }
  // The page under the reader stays as it was (series or library); a deep link gets the library.
  function showUnder(r, force) {
    if (r.name === "read" && view && !force) return;
    const key = r.name === "series" ? `series:${r.id}` : r.name === "read" && view ? view.key : "library";
    if (view?.key === key && !force) return;
    view?.destroy?.();
    view = key.startsWith("series:") ? mountSeries(app, mainEl, key.slice(7)) : mountLibrary(app, mainEl);
    view.key = key;
    if (!force) window.scrollTo(0, 0);
  }

  // ── connection banner ──
  function renderBanner() {
    const c = store.get().conn;
    const banner = (level, title, text, action) => clear(bannerEl, h("div", { class: "lb-banner", role: level === "error" ? "alert" : "status" },
      h("span", { class: level === "error" ? "lb-alertdot" : "lb-warndot", "aria-hidden": "true" }),
      h("b", { text: title }), h("span", { class: "lb-bannertext", text }), h("span", { class: "lb-flex" }), action));
    const setup = () => h("button", { type: "button", class: "m-pill", "data-active": true, text: t("Set Up Connection"), onclick: () => app.openProfile?.() });
    const retry = () => h("button", { type: "button", class: "m-pill", text: t("Retry"), onclick: () => connect() });
    if (c.status === "offline") banner("error", t("Komga Unreachable"), t("Check the address, that Komga is running, and that it allows this page's origin (CORS)."), retry());
    else if (c.status === "auth") banner("error", t("Sign-in Failed"), t("Komga rejected the API key or the user name and password."), setup());
    else if (c.status === "forbidden") banner("error", t("No Access"), t("This Komga user may not read these books. It needs the Page Streaming role."), setup());
    else if (c.status === "insecure") banner("error", t("Connection Blocked"), t("This page uses HTTPS, so the browser blocks an http address. Use an https address for Komga."), setup());
    else if (c.status === "error") banner("error", t("Something Went Wrong"), c.message || "", retry());
    else if (c.status === "unconfigured") banner("warn", t("Komga Is Not Set Up"), t("Enter the server address and an API key under Profile › Connection."), setup());
    else clear(bannerEl);
  }

  // ── data ──
  async function loadCatalog() {
    store.set({ loading: { done: 0, total: 0 } });
    const [libraries, series] = await Promise.all([
      client.libraries(),
      client.allSeries((done, total) => store.set({ loading: { done, total } })),
    ]);
    const tabs = app.libraryTabs();
    const auto = libraries.filter((l) => tabs[l.id] !== "comics" && tabs[l.id] !== "ebooks").map((l) => l.id);
    const [ebookIds, lastRead] = await Promise.all([client.ebookSeriesIds(auto), client.lastReadBySeries().catch(() => new Map())]);
    for (const s of series) s.lastRead = lastRead.get(s.id) || null;
    assignTabs(series, tabs, ebookIds);
    store.set({ libraries, series, loading: null, ebookIds });
    loadContinue();
  }
  async function loadContinue() {
    store.set({ continueState: "loading" });
    try { store.set({ continue: await client.continueReading(), continueState: "ok" }); }
    catch { store.set({ continueState: "error" }); }
  }
  function reloadCatalog() {
    const s = store.get();
    if (!s.series.length) return;
    assignTabs(s.series, app.libraryTabs(), s.ebookIds || new Set());
    store.set({ series: s.series.slice() });
  }
  // After reading: update the touched series and the continue row without a full reload.
  async function refreshLight() {
    try {
      const touched = new Set(store.get().continue.map((b) => b.seriesId));
      const cont = await client.continueReading();
      for (const b of cont) touched.add(b.seriesId);
      const r = store.get().route;
      if (r.name === "series") touched.add(r.id);
      const list = store.get().series.slice();
      await Promise.all([...touched].slice(0, 12).map(async (id) => {
        const i = list.findIndex((s) => s.id === id);
        if (i < 0) return;
        const fresh = await client.series(id);
        list[i] = { ...fresh, tab: list[i].tab, lastRead: cont.find((b) => b.seriesId === id)?.readDate || list[i].lastRead };
      }));
      store.set({ series: list, continue: cont, continueState: "ok" });
    } catch { /* keep what we have */ }
  }

  async function connect() {
    client?.dispose();
    if (mock) {
      const fake = createMockKomga({ state: params.get("state") || "" });
      client = new KomgaClient({ base: fake.base, auth: { type: "key", key: "mock" }, transport: fake.transport, device: { id: deviceId(), name: "Mace Library" } });
    } else {
      client = new KomgaClient({ base: conn.url, auth: conn.auth === "password" ? { type: "password", user: conn.user, pass: conn.pass } : { type: "key", key: conn.key }, device: { id: deviceId(), name: "Mace Library" } });
    }
    store.set({ conn: { status: "connecting" }, series: [], continue: [], libraries: [] });
    try {
      const user = await client.connect();
      store.set({ user, conn: { status: user.canStream ? "online" : "forbidden" } });
      await loadCatalog();
    } catch (err) {
      store.set({ loading: null, conn: { status: ["unconfigured", "insecure", "offline", "auth", "forbidden"].includes(err.kind) ? err.kind : "error", message: err.message } });
    }
  }

  store.subscribe((changed) => { if (changed.has("conn")) renderBanner(); });
  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") applyTheme(e.newValue === "dark" ? "dark" : "light");
    if (e.key === "np-lang") { initLang(); mount(); }
  });

  mount();
  connect();
}

start();

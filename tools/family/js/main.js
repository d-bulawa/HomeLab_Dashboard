// Entry point: picks the store (family-api backend, LocalStore in this browser with
// config.json "storage": "local" or ?store=local, or MockStore with ?mock=1), checks the
// connection, loads the tree and mounts the views. States: loading, empty, offline,
// not set up / not signed in, save error, conflict.

import { initLang, initTheme, t } from "./i18n.js";
import { VERSION } from "./version.js";
import { createStore } from "./state.js";
import { createController } from "./app.js";
import { HttpStore } from "./data/http-store.js";
import { MockStore } from "./data/mock-store.js";
import { LocalStore } from "./data/local-store.js";
import { HomeAssistant } from "./data/ha.js";
import { createImmich } from "./data/immich.js";
import { NetworkError, AuthError } from "./data/store.js";
import { loadEvents } from "./model/events.js";
import { displayName, setUnnamedLabel } from "./model/model.js";
import { h, icon, clear, isPhone } from "./ui/dom.js";
import { toast, closePopover } from "./ui/popover.js";
import { mountHeader, connectionForm } from "./ui/header.js";
import { mountFocusbar } from "./ui/focusbar.js";
import { mountTree } from "./view/tree-view.js";
import { mountList } from "./ui/list.js";
import { mountStats } from "./ui/stats.js";
import { mountPanel } from "./ui/panel.js";
import { openAddDialog } from "./ui/add-dialog.js";
import { openHistory, exportArchive, importArchive } from "./ui/history.js";

const params = new URLSearchParams(location.search);
const MOCK = params.get("mock") === "1";
const MOCK_STATE = params.get("state") || "";
const LOCAL_NAME = "fam-local-name", LAST_EXPORT = "fam-last-export", EXPORT_SNOOZE = "fam-export-snooze";
const KEYS = { apiUrl: "fam-api-url", haUrl: "fam-ha-url", haToken: "fam-ha-token", password: "fam-password", immichUrl: "fam-immich-url", immichKey: "fam-immich-key" };
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};

async function loadConfig() {
  if (MOCK) return {};
  try { const r = await fetch("./config.json", { cache: "no-store" }); return r.ok ? await r.json() : {}; } catch { return {}; }
}

async function start() {
  initLang();
  setUnnamedLabel(() => t("Unknown"));
  document.body.append(h("div", { class: "fam-version", "aria-hidden": "true", title: `Mace Family ${VERSION}` }, `v${VERSION}`));
  initTheme();
  const [config] = await Promise.all([loadConfig(), loadEvents("data/events.json")]);
  const conn = {
    apiUrl: ls.get(KEYS.apiUrl) || config.familyApiUrl || "",
    haUrl: ls.get(KEYS.haUrl) || config.homeAssistantUrl || "",
    haToken: ls.get(KEYS.haToken) || "",
    password: ls.get(KEYS.password) || "",
    immichUrl: ls.get(KEYS.immichUrl) || config.immichUrl || "",
    immichKey: ls.get(KEYS.immichKey) || "",
  };
  const LOCAL = !MOCK && (params.get("store") === "local" || config.storage === "local");
  const store = createStore();
  let data = null, ctl = null, views = [];
  const defaultApiUrl = `${location.protocol}//${location.hostname}:8787`;

  const app = {
    store, config, conn, mock: MOCK, local: LOCAL, readOnly: false, defaultApiUrl, authMode: "homeassistant",
    get data() { return data; },
    get ctl() { return ctl; },
    immich: null,
    get userName() { return store.get().user?.name || ""; },
    select(id, { open = true, center = false, mode } = {}) {
      store.set({ selected: id, panel: open, ...(mode ? { panelMode: mode } : open && store.get().selected !== id ? { panelMode: "view" } : {}) });
      if (center) app.tree?.centerOn(id);
    },
    closePanel() {
      const id = store.get().selected;
      store.set({ panel: false });
      // return focus to the person in the tree or list
      requestAnimationFrame(() => document.querySelector(`.m-person[data-id="${CSS.escape(id || "")}"], .fam-row[data-id="${CSS.escape(id || "")}"]`)?.focus({ preventScroll: true }));
    },
    jumpTo(id) {
      const s = store.get();
      // make sure the person is visible: if hidden by the focus, show everyone
      if (s.view === "tree" && app.tree && !app.tree.has(id)) store.set({ scope: "all" });
      app.select(id, { open: true });
      if (store.get().view === "tree") requestAnimationFrame(() => { app.tree?.centerOn(id, { zoom: Math.max(0.9, app.tree.viewport.v.s) }); app.tree?.focusNode(id); });
      else requestAnimationFrame(() => app.list?.focusRow(id));
    },
    focusOn(id) { store.set({ focusId: id === ctl.tree.meta.homeId ? null : id, scope: "family" }); app.jumpTo(id); toast(t("Focus on {name}", { name: displayName(ctl.tree.people[id]) })); },
    setHome(id) {
      ctl.edit({ code: "Made {name} the home person", vars: { name: displayName(ctl.tree.people[id]) } }, (d) => { d.meta.homeId = id; });
      store.set({ focusId: null });
    },
    openAdd(anchor, rel) { openAddDialog(app, anchor, rel); },
    toggleFold(id, key = "collapsed") { // key: collapsed (branch below) | collapsedUp (branches above)
      const c = new Set(store.get()[key]);
      if (c.has(id)) c.delete(id); else c.add(id);
      store.set({ [key]: [...c] });
    },
    undo() { const e = ctl.undo(); if (e) toast(t("Undone: {what}", { what: e.label })); },
    redo() { const e = ctl.redo(); if (e) toast(t("Redone: {what}", { what: e.label })); },
    retrySave() { ctl.retryNow(); },
    showConflicts() { document.querySelector(".fam-conflicts")?.scrollIntoView({ block: "nearest" }); document.querySelector(".fam-conflicts button")?.focus(); },
    openHistory: () => openHistory(app),
    exportArchive: () => exportArchive(app),
    importArchive: () => importArchive(app),
    openProfile: () => app.header?.openProfile(),
    remount: () => mount(),
    themeChanged: () => app.tree?.viewport.emit(),
    // local mode: the name shown in the change log, last export, wiping this device
    get localName() { return ls.get(LOCAL_NAME) || ""; },
    setLocalName(name) {
      ls.set(LOCAL_NAME, name.trim());
      if (data) data.userName = name.trim();
      store.set({ user: { name: name.trim(), picture: null } });
    },
    get lastExport() { return ls.get(LAST_EXPORT) || ""; },
    exported() { ls.set(LAST_EXPORT, new Date().toISOString()); ls.set(EXPORT_SNOOZE, ""); renderBanners(); },
    snoozeExport() { ls.set(EXPORT_SNOOZE, new Date().toISOString()); renderBanners(); },
    async wipeDevice() {
      await data.wipe();
      for (const k of [LAST_EXPORT, EXPORT_SNOOZE]) ls.set(k, "");
      connect();
    },
    saveConnection(next) {
      for (const [k, v] of Object.entries(next)) { conn[k] = v; ls.set(KEYS[k], v); }
      connect();
    },
  };

  // ── layout ──
  const headerEl = h("header", { class: "m-header fam-header" });
  const bannerEl = h("div", { class: "fam-banners" });
  const focusEl = h("nav", { class: "m-focusbar fam-focusbar", "aria-label": t("Focus") });
  const stageEl = h("div", { class: "fam-stage" });
  const panelEl = h("div", { class: "fam-panelwrap" });
  const fab = h("button", { type: "button", class: "m-btn fam-fab", "aria-label": t("Add Person"), onclick: () => app.openAdd(store.get().selected, null) }, icon("plus"));
  const mainEl = h("main", { class: "fam-main" }, stageEl, panelEl);
  clear(document.getElementById("app"), h("a", { class: "fam-skip", href: "#fam-stage" }, t("Skip to the Family Tree")), headerEl, bannerEl, focusEl, mainEl, fab);
  stageEl.id = "fam-stage";

  let stageView = null, stageKind = null;
  function mount() {
    views.forEach((v) => v.destroy?.());
    stageView?.destroy?.(); stageView = null; stageKind = null;
    closePopover({ restoreFocus: false });
    document.title = "Mace Family";
    focusEl.setAttribute("aria-label", t("Focus"));
    const header = mountHeader(app, headerEl);
    app.header = header;
    views = [header, mountFocusbar(app, focusEl), mountPanel(app, panelEl)];
    renderStage(true); renderBanners();
  }

  // ── stage: tree, list or a state card ──
  function renderStage(force = false) {
    const s = store.get();
    const kind = s.status === "ready" ? s.view : s.status;
    fab.hidden = !(s.status === "ready" || s.status === "empty");
    if (kind === stageKind && !force) return;
    stageView?.destroy?.(); stageView = null; app.tree = null; app.list = null;
    stageKind = kind;
    clear(stageEl);
    if (kind === "tree") { stageView = mountTree(app, stageEl); app.tree = stageView; }
    else if (kind === "list") { stageView = mountList(app, stageEl); app.list = stageView; }
    else if (kind === "stats") stageView = mountStats(app, stageEl);
    else stageEl.append(stateCard(kind));
  }

  function stateCard(kind) {
    if (kind === "loading") return h("div", { class: "m-card fam-state fam-loading", role: "status", "aria-label": t("Loading the Family Tree…") },
      h("div", { class: "fam-skelrow2" }, [1, 2, 3].map(() => h("div", { class: "m-skel fam-skelnode" }))),
      h("div", { class: "fam-skelrow2" }, [1, 2, 3, 4].map(() => h("div", { class: "m-skel fam-skelnode" }))),
      h("p", { class: "m-hint" }, t("Loading the Family Tree…")));
    if (kind === "empty") return h("div", { class: "m-card fam-state" }, h("div", { class: "m-empty" },
      h("span", { class: "fam-emptyicon", "aria-hidden": "true" }, icon("tree")),
      h("h2", { class: "m-dialog-title" }, t("No One Here Yet")),
      h("p", { class: "m-hint fam-emptytext" }, t("Start with yourself or anyone you know well. Partners, parents and children are added from there.")),
      h("div", { class: "fam-row2" },
        h("button", { type: "button", class: "m-btn", onclick: () => app.openAdd(null, null) }, icon("plus"), t("Add the First Person")),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.importArchive() }, icon("upload"), t("Import Archive")))));
    if (kind === "offline" && LOCAL) return h("div", { class: "m-card fam-state" }, h("div", { class: "m-empty" },
      h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("This browser cannot store the tree.")), " ", store.get().error ? t(store.get().error) : "")),
      h("p", { class: "m-hint fam-emptytext" }, t("Private browsing or blocked website data stops local storage. Open the page in a normal tab and allow website data.")),
      h("div", { class: "fam-row2" }, h("button", { type: "button", class: "m-btn", onclick: () => connect() }, icon("refresh"), t("Try Again")))));
    if (kind === "offline") return h("div", { class: "m-card fam-state" }, h("div", { class: "m-empty" },
      h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("Family Server Unreachable")), " ", [t("Server Unreachable"), "Server Unreachable"].includes(store.get().error) ? "" : store.get().error || "")),
      h("p", { class: "m-hint fam-emptytext" }, t("The tree is stored on the family server ({url}). Check that the family-api container is running and that this address is right.", { url: data?.base?.http || conn.apiUrl || defaultApiUrl })),
      h("div", { class: "fam-row2" },
        h("button", { type: "button", class: "m-btn", onclick: () => connect() }, icon("refresh"), t("Try Again")),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.openProfile() }, icon("plug"), t("Connection")))));
    if (kind === "hadown") {
      const pw = h("input", { id: "fam-emergency", class: "m-input", type: "password", autocomplete: "off", "data-autofocus": "" });
      const err = store.get().error;
      const form = h("form", { class: "fam-connform" },
        h("div", { class: "m-field" }, h("label", { class: "m-label", for: "fam-emergency" }, t("Emergency Password")), pw,
          h("span", { class: "m-hint" }, t("Kept only until this tab is closed. Changes are logged with “(emergency)”."))),
        err ? h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, err)) : null,
        h("div", { class: "fam-row2" },
          h("button", { type: "submit", class: "m-btn" }, icon("lock"), t("Open with Emergency Password")),
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => connect() }, icon("refresh"), t("Try Again"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); if (pw.value) app.useEmergency(pw.value); else pw.focus(); });
      queueMicrotask(() => pw.focus());
      return h("div", { class: "m-card fam-state fam-setup" },
        h("h2", { class: "m-dialog-title" }, t("Home Assistant Unreachable")),
        h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, t("The family server cannot check your Home Assistant sign-in right now."))),
        h("p", { class: "m-hint" }, t("Until Home Assistant is back, the tree can be opened with the emergency password from the family server's settings.")),
        form);
    }
    // unconfigured, auth, insecure: the connection form right here
    const msg = kind === "auth" ? t("Not Signed In: {msg}", { msg: store.get().error || "" }) : kind === "insecure" ? t("This page uses HTTPS, so the browser blocks an http address. Use an https address for the family server.") : t("Connect to the family server to see the tree.");
    return h("div", { class: "m-card fam-state fam-setup" },
      h("h2", { class: "m-dialog-title" }, t("Set Up Mace Family")),
      h("div", { class: "m-notice", "data-level": kind === "auth" || kind === "insecure" ? "error" : null, role: kind === "auth" ? "alert" : null }, h("span", {}, msg)),
      h("p", { class: "m-hint" }, app.authMode === "homeassistant" ? t("Every change is saved with your Home Assistant user. Use your own long-lived token.") : app.authMode === "password" ? t("The family server asks for a password.") : ""),
      connectionForm(app));
  }

  // ── banners: save error, conflicts ──
  function renderBanners() {
    const s = store.get();
    const out = [];
    if (app.emergency && s.status === "ready") {
      out.push(h("div", { class: "m-notice fam-banner", "data-level": "warn", role: "status" },
        h("span", {}, h("b", {}, t("Signed in with the emergency password.")), " ", t("Changes are logged with “(emergency)”.")),
        h("button", { type: "button", class: "m-pill", onclick: () => app.leaveEmergency() }, t("Sign In Normally"))));
    }
    if (LOCAL && s.status === "ready" && exportDue()) {
      const last = app.lastExport;
      out.push(h("div", { class: "m-notice fam-banner", "data-level": "warn", role: "status" },
        h("span", {}, h("b", {}, last ? t("Last export {days} days ago.", { days: Math.floor((Date.now() - Date.parse(last)) / 86400e3) }) : t("Not exported yet.")),
          " ", t("The tree is stored only in this browser. Export an archive regularly as a backup.")),
        h("button", { type: "button", class: "m-pill", "data-active": true, onclick: () => app.exportArchive() }, icon("download"), t("Export Now")),
        h("button", { type: "button", class: "m-pill", onclick: () => app.snoozeExport() }, t("Later"))));
    }
    if (s.save === "error" && s.status === "ready") {
      out.push(h("div", { class: "m-notice fam-banner", "data-level": "error", role: "alert" },
        h("span", {}, h("b", {}, t("Not saved.")), " ", t("Your changes are kept in this page and saved again automatically. ({msg})", { msg: s.saveError || "" })),
        h("button", { type: "button", class: "m-pill", onclick: () => ctl.retryNow() }, t("Try Now"))));
    }
    if (s.conflicts.length) {
      out.push(h("div", { class: "m-notice fam-banner fam-conflicts", "data-level": "warn", role: "alert" },
        h("div", {}, h("b", {}, t("Someone else changed the same entries at the same time.")), " ", t("Their version is shown. Choose for each:"),
          h("ul", { class: "fam-conflictlist" }, s.conflicts.map((c) => h("li", {}, h("span", {}, describe(c)),
            h("button", { type: "button", class: "m-pill", onclick: () => ctl.resolve(c.key, "theirs") }, t("Keep Theirs")),
            h("button", { type: "button", class: "m-pill", "data-active": true, onclick: () => ctl.resolve(c.key, "mine") }, t("Use Mine"))))))));
    }
    clear(bannerEl, out);
  }
  // remind after 7 days without an export (or once there are people and none was made),
  // "Later" hides it for a day
  function exportDue() {
    if (!Object.keys(ctl?.tree?.people || {}).length) return false;
    const snooze = Date.parse(ls.get(EXPORT_SNOOZE) || "");
    if (snooze && Date.now() - snooze < 86400e3) return false;
    const last = Date.parse(app.lastExport || "");
    if (!last) return Date.now() - firstSeen() > 86400e3;
    return Date.now() - last > 7 * 86400e3;
  }
  function firstSeen() {
    let v = Date.parse(ls.get("fam-first-use") || "");
    if (!v) { v = Date.now(); ls.set("fam-first-use", new Date(v).toISOString()); }
    return v;
  }
  function describe(c) {
    const [m, id] = c.key.split("/");
    const ent = c.mine || c.theirs;
    if (m === "people") return displayName(ent) || id;
    if (m === "unions") return t("Relationship of {a}", { a: (ent?.partners || []).filter(Boolean).map((p) => displayName(ctl.tree.people[p])).join(" & ") });
    if (m === "files") return ent?.title || ent?.name || id;
    return t("Home Person");
  }

  store.subscribe((c) => {
    if (c.has("status") || c.has("view")) renderStage();
    if (["save", "saveError", "conflicts", "status"].some((k) => c.has(k))) renderBanners();
    if (c.has("panel") || c.has("selected")) document.body.classList.toggle("fam-has-panel", store.get().panel && !!store.get().selected);
  });

  // ── connect ──
  // Emergency password (FAMILY_PASSWORD with FAMILY_AUTH=homeassistant): only while Home
  // Assistant is down, kept in sessionStorage so it ends with the tab.
  const ss = {
    get() { try { return sessionStorage.getItem("fam-emergency") || ""; } catch { return ""; } },
    set(v) { try { if (v) sessionStorage.setItem("fam-emergency", v); else sessionStorage.removeItem("fam-emergency"); } catch { /* private mode */ } },
  };
  app.useEmergency = (pw) => { ss.set(pw); connect(); };
  app.leaveEmergency = () => { ss.set(""); connect(); };

  let connecting = 0;
  async function connect() {
    const my = ++connecting;
    app.emergency = false;
    let health = null;
    store.set({ status: "loading", error: null });
    app.immich?.dispose?.();
    if (LOCAL) {
      data = new LocalStore({ userName: app.localName });
      app.authMode = "none";
      store.set({ user: app.localName ? { name: app.localName, picture: null } : null });
    } else if (MOCK) {
      data = new MockStore({ state: MOCK_STATE });
      app.authMode = "homeassistant";
      store.set({ user: { name: "Jonas", picture: null } });
    } else {
      data = new HttpStore({ url: conn.apiUrl || defaultApiUrl });
      if (data.base?.blocked) { store.set({ status: "insecure" }); return; }
    }
    ctl = createController({ store, data });
    // Immich and Home Assistant need the family server (and http from an https page is blocked)
    app.immich = LOCAL ? null : createImmich({ store: data, url: conn.immichUrl, apiKey: conn.immichKey, mock: MOCK });
    try {
      health = await data.health();
      if (my !== connecting) return;
      app.authMode = health.auth || "homeassistant";
      if (app.immich && "serverHasUrl" in app.immich) app.immich.serverHasUrl = !!health.immich;
      if (!MOCK && !LOCAL) {
        const token = app.authMode === "password" ? conn.password : app.authMode === "homeassistant" ? conn.haToken : "";
        const emergency = app.authMode === "homeassistant" && health.emergency ? ss.get() : "";
        if (app.authMode !== "none" && !token && !emergency) { store.set({ status: "unconfigured" }); return; }
        data.token = token;
        if (emergency) { data.emergency = emergency; app.emergency = true; }
        // who am I: Home Assistant (name and picture) when set up, else the backend
        if (app.authMode === "homeassistant" && conn.haUrl && !emergency) {
          new HomeAssistant({ url: conn.haUrl, token }).currentUser().then((u) => store.set({ user: u })).catch(() => data.whoami().then((u) => store.set({ user: u })).catch(() => {}));
        } else data.whoami().then((u) => store.set({ user: u })).catch(() => {});
      }
      await ctl.load();
    } catch (err) {
      if (my !== connecting) return;
      if (err?.reason === "ha-reachable") { ss.set(""); connect(); return; }
      if (err?.reason === "emergency-wrong") { ss.set(""); app.emergency = false; store.set({ status: "hadown", error: t("Wrong emergency password.") }); return; }
      if (err?.reason === "ha-unreachable" && health?.emergency) { app.emergency = false; store.set({ status: "hadown", error: null }); return; }
      if (err instanceof AuthError) store.set({ status: "auth", error: err.message });
      else if (err instanceof NetworkError) store.set({ status: "offline", error: err.message });
      else store.set({ status: "offline", error: err?.message || String(err) });
    }
  }

  // ── keyboard shortcuts ──
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
    const inDialog = e.target.closest?.(".fam-modal");
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "z" && !typing && !inDialog) { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing && !inDialog) { e.preventDefault(); app.redo(); }
    else if (e.key === "/" && !typing && !inDialog && store.get().status === "ready") { e.preventDefault(); app.header?.openSearch(); }
  });
  window.addEventListener("beforeunload", (e) => { if (ctl?.unsaved && !MOCK) { e.preventDefault(); e.returnValue = ""; } });
  window.matchMedia("(max-width: 760px)").addEventListener("change", () => mount());

  mount();
  connect();
  // for tests and debugging
  window.famApp = app;
  void isPhone;
}

start();

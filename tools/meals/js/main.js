// Entry point: picks the store (meals-api backend; LocalStore in this browser with
// config.json "storage": "local" or ?store=local; MockStore with ?mock=1), checks the
// connection, loads the recipe book and shows the page for the address:
//   #/            overview          #/r/<id>       recipe
//   #/r/<id>/edit editor            #/new          creates a recipe and opens the editor
//   #/r/<id>/cook cooking mode      #/plan         week plan        #/shopping  shopping list
// States: loading, empty, offline, not set up / not signed in, save error, conflict.

import { initLang, initTheme, t } from "./i18n.js";
import { VERSION } from "./version.js";
import { createStore } from "./state.js";
import { createController } from "./app.js";
import { HttpStore } from "./data/http-store.js";
import { MockStore } from "./data/mock-store.js";
import { LocalStore } from "./data/local-store.js";
import { NetworkError, AuthError } from "./data/store.js";
import { newRecipe, duplicateRecipe } from "./model/recipe.js";
import { h, icon, clear, PHONE } from "./ui/dom.js";
import { toast, closePopover } from "./ui/popover.js";
import { mountHeader, connectionForm, mountViewTabs } from "./ui/header.js";
import { mountOverview } from "./ui/overview.js";
import { mountRecipe } from "./ui/recipe.js";
import { mountEditor } from "./ui/editor.js";
import { openHistory, exportArchive, importArchive } from "./ui/history.js";
import { mountShopping } from "./ui/shopping.js";
import { mountPlan, openAddToPlan, shoppingToast } from "./ui/plan.js";
import { mountCook } from "./ui/cook.js";
import { openImport } from "./ui/import.js";
import { createTimers } from "./ui/timers.js";
import { itemsFromRecipe, addItems } from "./model/shopping.js";
import { newId } from "./model/recipe.js";

const params = new URLSearchParams(location.search);
const MOCK = params.get("mock") === "1";
const MOCK_STATE = params.get("state") || "";
const LOCAL_NAME = "meals-local-name", LAST_EXPORT = "meals-last-export", EXPORT_SNOOZE = "meals-export-snooze";
const KEYS = { apiUrl: "meals-api-url", haToken: "meals-ha-token", password: "meals-password" };
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};

async function loadConfig() {
  if (MOCK) return {};
  try { const r = await fetch("./config.json", { cache: "no-store" }); return r.ok ? await r.json() : {}; } catch { return {}; }
}

function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  if (p[0] === "r" && p[1]) return { page: p[2] === "edit" ? "edit" : p[2] === "cook" ? "cook" : "recipe", id: p[1] };
  if (p[0] === "new") return { page: "new", id: null };
  if (p[0] === "plan" || p[0] === "shopping") return { page: p[0], id: null };
  return { page: "list", id: null };
}

async function start() {
  initLang();
  initTheme();
  document.body.append(h("div", { class: "ml-version", "aria-hidden": "true", title: `Mace Meals ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const conn = { apiUrl: ls.get(KEYS.apiUrl) || config.mealsApiUrl || "", haToken: ls.get(KEYS.haToken) || "", password: ls.get(KEYS.password) || "" };
  const LOCAL = !MOCK && (params.get("store") === "local" || config.storage === "local");
  const store = createStore({ route: parseRoute() });
  let data = null, ctl = null;
  const defaultApiUrl = `${location.protocol}//${location.hostname || "localhost"}:8788`;

  const app = {
    store, config, conn, mock: MOCK, local: LOCAL, defaultApiUrl, authMode: "homeassistant",
    get data() { return data; },
    get ctl() { return ctl; },
    health: null,
    get userName() { return store.get().user?.name || ""; },
    timers: null,
    header: null,
    setSections: (list) => app.header?.setSections(list),
    setQuery(q) {
      store.set({ filters: { ...store.get().filters, query: q } });
      if (store.get().route.page !== "list") location.hash = "#/";
    },
    toggleFavorite(id) {
      const r = ctl.recipe(id);
      if (!r) return;
      ctl.edit({ code: r.favorite ? "Removed {title} from Favorites" : "Marked {title} as Favorite", vars: { title: r.title } }, (d) => { d.recipes[id].favorite = !r.favorite; });
    },
    rate(id, n) {
      const r = ctl.recipe(id);
      if (!r) return;
      ctl.edit({ code: "Rated {title}", vars: { title: r.title } }, (d) => { d.recipes[id].rating = n; });
    },
    deleteRecipe(id) {
      const r = ctl.recipe(id);
      if (!r) return;
      ctl.edit({ code: "Deleted {title}", vars: { title: r.title || t("Untitled Recipe") } }, (d) => {
        const photo = d.recipes[id].photo;
        delete d.recipes[id];
        if (photo && !Object.values(d.recipes).some((o) => o.photo === photo)) delete d.files[photo];
      });
      location.hash = "#/";
      toast(t("“{title}” deleted. Undo brings it back.", { title: r.title || t("Untitled Recipe") }));
    },
    duplicate(id) {
      const r = ctl.recipe(id);
      if (!r) return;
      const copy = duplicateRecipe(r, t("{title} (Copy)", { title: r.title }));
      ctl.edit({ code: "Duplicated {title}", vars: { title: r.title } }, (d) => { d.recipes[copy.id] = copy; });
      location.hash = `#/r/${encodeURIComponent(copy.id)}/edit`;
      toast(t("Copy created. You are editing the copy."));
    },
    newRecipe() {
      const lang = document.documentElement.lang === "de" ? "de" : "en";
      const r = newRecipe({ lang, yield: { amount: 4, unit: "servings" } });
      ctl.edit({ code: "Added a Recipe", vars: {} }, (d) => { d.recipes[r.id] = r; });
      location.replace(`#/r/${encodeURIComponent(r.id)}/edit`);
    },
    addToShopping(id, servings) {
      const r = ctl.recipe(id);
      if (!r) return;
      const items = itemsFromRecipe(r, servings || r.yield.amount);
      if (!items.length) { toast(t("Nothing to buy in this recipe.")); return; }
      const res = ctl.edit({ code: "Added {title} to the Shopping List", vars: { title: r.title } }, (d) => addItems(d.shopping, items, { newId, by: app.userName }));
      if (res) toast(shoppingToast(res));
    },
    addToPlan(id, servings) { const r = ctl.recipe(id); if (r) openAddToPlan(app, r, servings); },
    openImport: () => openImport(app),
    undo() { const e = ctl?.undo(); if (e) toast(t("Undone: {what}", { what: e.label })); },
    redo() { const e = ctl?.redo(); if (e) toast(t("Redone: {what}", { what: e.label })); },
    retrySave() { ctl?.retryNow(); },
    showConflicts() { document.querySelector(".ml-conflicts button")?.focus(); },
    openHistory: () => openHistory(app),
    exportArchive: () => exportArchive(app),
    importArchive: () => importArchive(app),
    openProfile: () => app.header?.openProfile(),
    remount: () => mount(),
    get localName() { return ls.get(LOCAL_NAME) || ""; },
    setLocalName(name) { ls.set(LOCAL_NAME, name.trim()); if (data) data.userName = name.trim(); store.set({ user: { name: name.trim() } }); },
    get lastExport() { return ls.get(LAST_EXPORT) || ""; },
    exported() { ls.set(LAST_EXPORT, new Date().toISOString()); ls.set(EXPORT_SNOOZE, ""); renderBanners(); },
    snoozeExport() { ls.set(EXPORT_SNOOZE, new Date().toISOString()); renderBanners(); },
    async wipeDevice() { await data.wipe(); for (const k of [LAST_EXPORT, EXPORT_SNOOZE]) ls.set(k, ""); connect(); },
    saveConnection(next) { for (const [k, v] of Object.entries(next)) { conn[k] = v; ls.set(KEYS[k], v); } connect(); },
  };

  // ── layout ──
  const headerEl = h("header", { class: "m-header ml-header" });
  const bannerEl = h("div", { class: "ml-banners" });
  const stageEl = h("main", { class: "ml-stage", id: "ml-stage", tabindex: "-1" });
  const fab = h("a", { class: "m-btn ml-fab", href: "#/new", "aria-label": t("Add Recipe") }, icon("plus"));
  const tabbarEl = h("div", { class: "ml-tabbar" });
  const timersEl = h("div", {});
  clear(document.getElementById("app"), h("a", { class: "ml-skip", href: "#ml-stage", onclick: (e) => { e.preventDefault(); stageEl.focus(); } }, t("Skip to Content")), headerEl, bannerEl, stageEl, fab, timersEl, tabbarEl);
  app.timers = createTimers(timersEl);

  let page = null, pageKey = null;
  function mount() {
    app.header?.destroy?.();
    app.tabbar?.destroy?.();
    closePopover({ restoreFocus: false });
    app.header = mountHeader(app, headerEl);
    app.tabbar = mountViewTabs(app, tabbarEl);
    app.timers.relabel();
    fab.setAttribute("aria-label", t("Add Recipe"));
    renderStage(true); renderBanners();
  }

  function renderStage(force = false) {
    const s = store.get();
    const ready = s.status === "ready" || s.status === "empty";
    let { page: p, id } = s.route;
    if (ready && p === "new") { app.newRecipe(); return; }
    const kind = !ready ? s.status : p === "list" && s.status === "empty" ? "empty" : p;
    const key = `${kind}:${id || ""}`;
    document.body.dataset.page = kind;
    fab.hidden = !(ready && (kind === "list" || kind === "empty"));
    app.tabbar?.render();
    if (key === pageKey && !force) return;
    page?.destroy?.(); page = null; pageKey = key;
    clear(stageEl);
    document.title = `Mace ${t("Meals")}`;
    if (kind === "list") page = mountOverview(app, stageEl);
    else if (kind === "recipe") page = mountRecipe(app, stageEl, id);
    else if (kind === "edit") page = mountEditor(app, stageEl, id);
    else if (kind === "cook") page = mountCook(app, stageEl, id);
    else if (kind === "plan") page = mountPlan(app, stageEl);
    else if (kind === "shopping") page = mountShopping(app, stageEl);
    else stageEl.append(stateCard(kind));
  }

  function stateCard(kind) {
    const card = (...kids) => h("div", { class: "m-card ml-state" }, h("div", { class: "m-empty" }, ...kids));
    if (kind === "loading") return h("div", { class: "ml-loading", role: "status", "aria-label": t("Loading the Recipes…") },
      h("div", { class: "m-skel ml-skelhead" }),
      h("div", { class: "ml-grid" }, [1, 2, 3, 4].map(() => h("div", { class: "m-card ml-skelcard" }, h("div", { class: "m-skel ml-skelhero" }), h("div", { class: "m-skel ml-skelline" }), h("div", { class: "m-skel ml-skelline ml-short" })))),
      h("p", { class: "m-hint" }, t("Loading the Recipes…")));
    if (kind === "empty") return card(
      h("span", { class: "ml-emptyicon", "aria-hidden": "true" }, icon("chef")),
      h("h2", { class: "m-dialog-title" }, t("No Recipes Yet")),
      h("p", { class: "m-hint ml-emptytext" }, t("Start with a dish you cook often. Ingredients can be pasted line by line.")),
      h("div", { class: "ml-btnrow ml-center" },
        h("a", { class: "m-btn", href: "#/new" }, icon("plus"), t("Add the First Recipe")),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.openImport() }, icon("globe"), t("Import Recipe")),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.importArchive() }, icon("upload"), t("Import Archive"))));
    if (kind === "offline" && LOCAL) return card(
      h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("This browser cannot store the recipes.")), " ", store.get().error ? t(store.get().error) : "")),
      h("p", { class: "m-hint ml-emptytext" }, t("Private browsing or blocked website data stops local storage. Open the page in a normal tab and allow website data.")),
      h("div", { class: "ml-btnrow ml-center" }, h("button", { type: "button", class: "m-btn", onclick: () => connect() }, icon("refresh"), t("Try Again"))));
    if (kind === "offline") return card(
      h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("Meals Server Unreachable")), " ", [t("Server Unreachable"), "Server Unreachable"].includes(store.get().error) ? "" : t(store.get().error || ""))),
      h("p", { class: "m-hint ml-emptytext" }, t("The recipes are stored on the meals server ({url}). Check that the meals-api container is running and that this address is right.", { url: data?.base?.http || conn.apiUrl || defaultApiUrl })),
      h("div", { class: "ml-btnrow ml-center" },
        h("button", { type: "button", class: "m-btn", onclick: () => connect() }, icon("refresh"), t("Try Again")),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.openProfile() }, icon("plug"), t("Connection"))));
    if (kind === "hadown") {
      const pw = h("input", { id: "ml-emergency", class: "m-input", type: "password", autocomplete: "off", "data-autofocus": "" });
      const err = store.get().error;
      const form = h("form", { class: "ml-connform" },
        h("div", { class: "m-field" }, h("label", { class: "m-label", for: "ml-emergency" }, t("Emergency Password")), pw,
          h("span", { class: "m-hint" }, t("Kept only until this tab is closed. Changes are logged with “(emergency)”."))),
        err ? h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, err)) : null,
        h("div", { class: "ml-btnrow" },
          h("button", { type: "submit", class: "m-btn" }, icon("lock"), t("Open with Emergency Password")),
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => connect() }, icon("refresh"), t("Try Again"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); if (pw.value) app.useEmergency(pw.value); else pw.focus(); });
      return h("div", { class: "m-card ml-state ml-setup" },
        h("h2", { class: "m-dialog-title" }, t("Home Assistant Unreachable")),
        h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, t("The meals server cannot check your Home Assistant sign-in right now."))),
        h("p", { class: "m-hint" }, t("Until Home Assistant is back, the recipes can be opened with the emergency password from the meals server's settings.")),
        form);
    }
    const msg = kind === "auth" ? t("Not Signed In: {msg}", { msg: store.get().error || "" }) : kind === "insecure" ? t("This page uses HTTPS, so the browser blocks an http address. Use an https address for the meals server.") : t("Connect to the meals server to see the recipes.");
    return h("div", { class: "m-card ml-state ml-setup" },
      h("h2", { class: "m-dialog-title" }, t("Set Up Mace Meals")),
      h("div", { class: "m-notice", "data-level": kind === "auth" || kind === "insecure" ? "error" : null, role: kind === "auth" ? "alert" : null }, h("span", {}, msg)),
      h("p", { class: "m-hint" }, app.authMode === "homeassistant" ? t("Every change is saved with your Home Assistant user. Use your own long-lived token.") : app.authMode === "password" ? t("The meals server asks for a password.") : ""),
      connectionForm(app));
  }

  // ── banners ──
  function renderBanners() {
    const s = store.get();
    const out = [];
    if (app.emergency && s.status === "ready") out.push(h("div", { class: "m-notice ml-banner", "data-level": "warn", role: "status" },
      h("span", {}, h("b", {}, t("Signed in with the emergency password.")), " ", t("Changes are logged with “(emergency)”.")),
      h("button", { type: "button", class: "m-pill", onclick: () => app.leaveEmergency() }, t("Sign In Normally"))));
    if (LOCAL && s.status === "ready" && exportDue()) {
      const last = app.lastExport;
      out.push(h("div", { class: "m-notice ml-banner", "data-level": "warn", role: "status" },
        h("span", {}, h("b", {}, last ? t("Last export {days} days ago.", { days: Math.floor((Date.now() - Date.parse(last)) / 86400e3) }) : t("Not exported yet.")),
          " ", t("The recipes are stored only in this browser. Export an archive regularly as a backup.")),
        h("button", { type: "button", class: "m-pill", "data-active": true, onclick: () => app.exportArchive() }, icon("download"), t("Export Now")),
        h("button", { type: "button", class: "m-pill", onclick: () => app.snoozeExport() }, t("Later"))));
    }
    if (s.save === "error" && s.status === "ready") out.push(h("div", { class: "m-notice ml-banner", "data-level": "error", role: "alert" },
      h("span", {}, h("b", {}, t("Not saved.")), " ", t("Your changes are kept in this page and saved again automatically. ({msg})", { msg: s.saveError || "" })),
      h("button", { type: "button", class: "m-pill", onclick: () => ctl.retryNow() }, t("Try Now"))));
    if (s.conflicts.length) out.push(h("div", { class: "m-notice ml-banner ml-conflicts", "data-level": "warn", role: "alert" },
      h("div", {}, h("b", {}, t("Someone else changed the same recipe at the same time.")), " ", t("Their version is shown. Choose for each:"),
        h("ul", { class: "ml-conflictlist" }, s.conflicts.map((c) => h("li", {}, h("span", {}, describe(c)),
          h("button", { type: "button", class: "m-pill", onclick: () => ctl.resolve(c.key, "theirs") }, t("Keep Theirs")),
          h("button", { type: "button", class: "m-pill", "data-active": true, onclick: () => ctl.resolve(c.key, "mine") }, t("Use Mine"))))))));
    clear(bannerEl, out);
  }
  function exportDue() {
    if (!Object.keys(ctl?.book?.recipes || {}).length) return false;
    const snooze = Date.parse(ls.get(EXPORT_SNOOZE) || "");
    if (snooze && Date.now() - snooze < 86400e3) return false;
    const last = Date.parse(app.lastExport || "");
    if (!last) {
      let first = Date.parse(ls.get("meals-first-use") || "");
      if (!first) { first = Date.now(); ls.set("meals-first-use", new Date(first).toISOString()); }
      return Date.now() - first > 86400e3;
    }
    return Date.now() - last > 7 * 86400e3;
  }
  function describe(c) {
    const [m, id] = c.key.split("/");
    const ent = c.mine || c.theirs;
    if (m === "recipes") return ent?.title || id;
    if (m === "shopping") return t("Shopping List: {title}", { title: ent?.name || id });
    if (m === "plan") return t("Week Plan: {title}", { title: ent?.title || ctl.recipe(ent?.recipeId)?.title || id });
    return ent?.name || id;
  }

  store.subscribe((c) => {
    if (c.has("status") || c.has("route")) renderStage();
    if (["save", "saveError", "conflicts", "status"].some((k) => c.has(k))) renderBanners();
  });
  window.addEventListener("hashchange", () => {
    if (/^#ml-/.test(location.hash)) return;
    store.set({ route: parseRoute() });
    closePopover({ restoreFocus: false });
    if (store.get().route.page !== "list") window.scrollTo({ top: 0 });
  });

  // ── connect ──
  const ss = {
    get() { try { return sessionStorage.getItem("meals-emergency") || ""; } catch { return ""; } },
    set(v) { try { if (v) sessionStorage.setItem("meals-emergency", v); else sessionStorage.removeItem("meals-emergency"); } catch { /* private mode */ } },
  };
  app.useEmergency = (pw) => { ss.set(pw); connect(); };
  app.leaveEmergency = () => { ss.set(""); connect(); };

  let connecting = 0;
  async function connect() {
    const my = ++connecting;
    app.emergency = false;
    let health = null;
    store.set({ status: "loading", error: null });
    if (LOCAL) {
      data = new LocalStore({ userName: app.localName });
      app.authMode = "none";
      store.set({ user: app.localName ? { name: app.localName } : null });
    } else if (MOCK) {
      data = new MockStore({ state: MOCK_STATE });
      store.set({ user: { name: "Jonas" } });
    } else {
      data = new HttpStore({ url: conn.apiUrl || defaultApiUrl });
      if (data.base?.blocked) { store.set({ status: "insecure" }); return; }
    }
    ctl = createController({ store, data });
    try {
      health = await data.health();
      if (my !== connecting) return;
      app.health = health;
      app.authMode = health.auth || "homeassistant";
      if (!MOCK && !LOCAL) {
        const token = app.authMode === "password" ? conn.password : app.authMode === "homeassistant" ? conn.haToken : "";
        const emergency = app.authMode === "homeassistant" && health.emergency ? ss.get() : "";
        if (app.authMode !== "none" && !token && !emergency) { store.set({ status: "unconfigured" }); return; }
        data.token = token;
        if (emergency) { data.emergency = emergency; app.emergency = true; }
        data.whoami().then((u) => store.set({ user: u })).catch(() => {});
      }
      await ctl.load();
    } catch (err) {
      if (my !== connecting) return;
      if (err?.reason === "ha-reachable") { ss.set(""); connect(); return; }
      if (err?.reason === "emergency-wrong") { ss.set(""); store.set({ status: "hadown", error: t("Wrong emergency password.") }); return; }
      if (err?.reason === "ha-unreachable" && health?.emergency) { store.set({ status: "hadown", error: null }); return; }
      if (err instanceof AuthError) store.set({ status: "auth", error: err.message });
      else if (err instanceof NetworkError) store.set({ status: "offline", error: err.message });
      else store.set({ status: "offline", error: err?.message || String(err) });
    }
  }

  // ── keyboard ──
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
    const inDialog = e.target.closest?.(".ml-modal");
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "z" && !typing && !inDialog) { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing && !inDialog) { e.preventDefault(); app.redo(); }
    else if (e.key === "/" && !typing && !inDialog && store.get().status === "ready") { e.preventDefault(); app.header?.openSearch(); }
  });
  window.addEventListener("beforeunload", (e) => { if (ctl?.unsaved && !MOCK) { e.preventDefault(); e.returnValue = ""; } });
  window.matchMedia(PHONE).addEventListener("change", () => mount());

  mount();
  connect();
  window.mealsApp = app; // for tests and debugging
}

start();

// Page header like the dashboard: brand ("Mace Meals" + subtitle), section tabs of the
// overview with scrollspy and a hamburger for tabs that do not fit, a search button that
// expands into a field (filters the overview as you type), undo/redo and save state,
// "Add Recipe", week plan and shopping list (count of open items), the more menu (import a
// recipe, changes and backups, export, import), the link back to the dashboard and the avatar
// with the profile popover (dark mode, EN/DE, units, connection). Phones get the views in the
// bottom tab bar (viewTabs) instead.

import { h, icon, iconButton, clear, nextId } from "./dom.js";
import { openPopover, closePopover, menuKeys } from "./popover.js";
import { confirmInline } from "./dialogs.js";
import { profileRows } from "../../../shared/profile.js";
import { t, tn, formatStamp } from "../i18n.js";
import { openCount } from "../model/shopping.js";

const initialsOf = (name) => (name || "").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("");

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle ml-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "ml-logofallback m-grad", "aria-hidden": "true" })));

  // ── section tabs ──
  let sections = [], current = null;
  const tabs = h("nav", { class: "m-tabs ml-tabs", "aria-label": t("Sections") });
  const burger = iconButton("menu", t("All Sections"), (e) => openSections(e.currentTarget), { size: "sm", cls: "ml-burger", haspopup: "menu", expanded: false });
  const center = h("div", { class: "m-center ml-center" }, tabs, burger);
  function renderTabs() {
    clear(tabs, sections.map((s) => h("a", { class: "m-tab", href: `#${s.id}`, "data-id": s.id, "aria-current": String(s.id === current),
      onclick: (e) => { e.preventDefault(); jump(s.id); } }, s.label)));
    const onList = store.get().route.page === "list";
    center.hidden = !onList || !sections.length;
    requestAnimationFrame(fit);
  }
  function fit() {
    const items = [...tabs.children];
    items.forEach((x) => { x.hidden = false; });
    burger.hidden = true;
    if (center.hidden) return;
    const avail = center.clientWidth - 8;
    if (tabs.scrollWidth <= avail) return;
    burger.hidden = false;
    const room = avail - burger.offsetWidth - 8;
    // keep the current tab visible; hide from the end
    for (let i = items.length - 1; i >= 0 && tabs.scrollWidth > room; i--) if (items[i].dataset.id !== current || i === 0) items[i].hidden = true;
    if (items.every((x) => x.hidden)) tabs.hidden = true; else tabs.hidden = false;
  }
  new ResizeObserver(() => fit()).observe(root);
  function jump(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - root.offsetHeight - 12;
    window.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.querySelector(".ml-cardlink")?.focus({ preventScroll: true });
  }
  function openSections(anchor) {
    openPopover({ id: "sections", anchor, label: t("All Sections"), role: "menu", width: 260, content: (close) => {
      const m = h("div", { role: "none" }, sections.map((s) => h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", "aria-current": String(s.id === current), onclick: () => { close(); jump(s.id); } },
        h("span", { class: "m-item-name" }, s.label))));
      menuKeys(m);
      return m;
    } });
  }

  // ── search ──
  const input = h("input", { type: "search", class: "m-input ml-search-input", placeholder: t("Search Recipes and Ingredients"), "aria-label": t("Search Recipes and Ingredients"), autocomplete: "off", spellcheck: "false" });
  const searchBtn = iconButton("search", t("Search"), () => openSearch(), { cls: "ml-searchbtn" });
  const search = h("div", { class: "ml-search", role: "search" }, searchBtn, h("div", { class: "ml-searchbox" }, icon("search"), input,
    h("button", { type: "button", class: "ml-searchclose", "aria-label": t("Close Search"), onclick: () => closeSearch(true) }, icon("x"))));
  function openSearch() { search.classList.add("is-open"); input.focus(); }
  function closeSearch(focusBtn) { search.classList.remove("is-open"); if (input.value) { input.value = ""; app.setQuery(""); } if (focusBtn) searchBtn.focus(); }
  input.addEventListener("input", () => app.setQuery(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeSearch(true); }
    else if (e.key === "Enter") { e.preventDefault(); document.querySelector(".ml-groups .ml-cardlink")?.focus(); }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (!input.value && !search.contains(document.activeElement)) search.classList.remove("is-open"); }, 150));

  // ── edit state ──
  const undoBtn = iconButton("undo", t("Undo"), () => app.undo(), { size: "sm", cls: "ml-undo" });
  const redoBtn = iconButton("redo", t("Redo"), () => app.redo(), { size: "sm", cls: "ml-redo" });
  const save = h("button", { type: "button", class: "m-save ml-save", "aria-live": "polite", onclick: () => { const s = store.get(); if (s.save === "error") app.retrySave(); else if (s.save === "conflict") app.showConflicts(); } });
  const addBtn = h("a", { class: "m-btn ml-addbtn", href: "#/new" }, icon("plus"), h("span", {}, t("Add Recipe")));
  const viewLink = (href, ic, label, cls) => h("a", { class: `m-circle ml-viewbtn ${cls}`, "data-size": "sm", href, "aria-label": label, title: label }, icon(ic, { cls: "" }));
  const planBtn = viewLink("#/plan", "calendar", t("Week Plan"), "ml-planbtn");
  const shopBtn = viewLink("#/shopping", "basket", t("Shopping List"), "ml-shopbtn");
  const moreBtn = iconButton("more", t("More: Import, Changes, Backups, Export"), (e) => openMore(e.currentTarget), { size: "sm", haspopup: "menu", expanded: false });
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => openProfile(e.currentTarget) });

  clear(root,
    h("div", { class: "m-brand" },
      h("a", { class: "m-logo", href: "#/", "aria-label": t("All Recipes") }, logo),
      h("div", { class: "ml-brandtext" }, h("h1", { class: "m-title" }, h("b", {}, "Mace"), ` ${t("Meals")}`), subtitle)),
    center,
    h("div", { class: "m-actions" },
      search,
      h("div", { class: "ml-editgroup" }, undoBtn, redoBtn, save),
      addBtn, planBtn, shopBtn, moreBtn,
      app.local && !app.config.dashboardUrl ? null : h("a", { class: "m-circle ml-home", "data-size": "sm", href: app.config.dashboardUrl || "/", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));

  function renderSubtitle() {
    const s = store.get();
    let text;
    if (s.status === "loading") text = t("Loading…");
    else if (s.status === "offline") text = app.local ? t("Cannot Store Data") : t("Server Unreachable");
    else if (s.status === "auth") text = t("Not Signed In");
    else if (s.status === "unconfigured" || s.status === "insecure" || s.status === "hadown") text = t("Not Set Up Yet");
    else {
      const all = Object.values(app.ctl?.book?.recipes || {});
      const favs = all.filter((r) => r.favorite).length;
      text = all.length ? [tn(all.length, "{n} Recipe", "{n} Recipes"), favs ? tn(favs, "{n} Favorite", "{n} Favorites") : null].filter(Boolean).join(" · ") : t("No Recipes Yet");
      if (app.mock) text = `${text} · ${t("Sample Data")}`;
      if (app.local) text = `${text} · ${t("on this device")}`;
    }
    subtitle.textContent = text;
  }
  function renderEdit() {
    const s = store.get();
    undoBtn.disabled = !s.canUndo;
    redoBtn.disabled = !s.canRedo;
    undoBtn.title = s.canUndo ? t("Undo: {what}", { what: s.undoLabel }) : t("Undo");
    redoBtn.title = s.canRedo ? t("Redo: {what}", { what: s.redoLabel }) : t("Redo");
    undoBtn.setAttribute("aria-label", undoBtn.title);
    redoBtn.setAttribute("aria-label", redoBtn.title);
    const st = s.save;
    save.dataset.state = st === "saved" ? "" : st === "error" ? "error" : "saving";
    save.textContent = st === "saved" ? t("All Changes Saved") : st === "error" ? t("Not Saved") : st === "conflict" ? t("Conflict") : t("Saving…");
    save.title = st === "error" ? t("Not saved: {msg}. Select to try again.", { msg: s.saveError || "" }) : save.textContent;
    const ready = s.status === "ready" || s.status === "empty";
    for (const el of [undoBtn, redoBtn, save, addBtn, moreBtn, planBtn, shopBtn]) el.hidden = !ready;
    renderViews();
    searchBtn.hidden = s.status !== "ready";
    if (s.status !== "ready") search.classList.remove("is-open");
  }
  function renderViews() {
    const page = store.get().route.page;
    planBtn.setAttribute("aria-current", String(page === "plan"));
    shopBtn.setAttribute("aria-current", String(page === "shopping"));
    setBadge(shopBtn, openCount(app.ctl?.book?.shopping), t("Shopping List"));
  }
  function renderAvatar() {
    const u = store.get().user;
    clear(avatar, initialsOf(u?.name) || icon("user", { cls: "" }));
    const base = t("Profile: Dark Mode, Language, Units and Connection");
    avatar.setAttribute("aria-label", u?.name ? `${base} (${u.name})` : base);
    avatar.title = base;
  }

  function openMore(anchor) {
    openPopover({ id: "more", anchor, label: t("More"), role: "menu", width: 260, content: (close) => {
      const item = (ic, text, fn) => h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); fn(); } }, icon(ic), h("span", { class: "m-item-name" }, text));
      const m = h("div", { role: "none" },
        window.matchMedia("(max-width: 900px)").matches && store.get().canRedo ? item("redo", t("Redo"), () => app.redo()) : null,
        item("globe", t("Import Recipe"), () => app.openImport()),
        item("history", t("Changes and Backups"), () => app.openHistory()),
        item("download", t("Export Archive"), () => app.exportArchive()),
        item("upload", t("Import Archive"), () => app.importArchive()));
      menuKeys(m);
      return m;
    } });
  }

  function openProfile(anchor) {
    openPopover({ id: "profile", anchor, label: t("Profile: Dark Mode, Language, Units and Connection"), width: 340, content: () => {
      const units = h("div", { class: "m-seg", role: "group", "aria-label": t("Units") },
        [["metric", "Metric"], ["us", "US"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(store.get().units === k),
          onclick: (e) => { for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); store.set({ units: k }); } }, t(label))));
      return h("div", {},
        profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"), onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
        h("div", { class: "m-row" }, h("span", {}, t("Units")), units),
        h("p", { class: "m-hint ml-pophint" }, t("Amounts and oven temperatures; cups stay cups. Recipes keep what was written; tap an amount to see it.")),
        store.get().user?.name && !app.local ? h("p", { class: "m-hint ml-pophint" }, t("Signed In as {name}", { name: store.get().user.name })) : null,
        h("div", { class: "m-sep" }),
        h("div", { class: "m-pop-title" }, app.local ? t("This Device") : t("Connection")),
        app.local ? deviceSection(app) : app.mock ? h("p", { class: "m-pop-empty" }, t("Sample data: nothing is saved and nothing leaves this page.")) : connectionForm(app, () => closePopover({ restoreFocus: false })));
    } });
  }

  const unsub = store.subscribe((c) => {
    if (c.has("status") || c.has("rev")) { renderSubtitle(); renderEdit(); }
    if (["canUndo", "canRedo", "save", "saveError", "undoLabel", "redoLabel"].some((k) => c.has(k))) renderEdit();
    if (c.has("user")) renderAvatar();
    if (c.has("route")) { renderTabs(); renderViews(); }
  });
  renderSubtitle(); renderEdit(); renderAvatar(); renderTabs();
  return {
    destroy: unsub,
    openProfile: () => openProfile(avatar),
    openSearch,
    setSearch(v) { input.value = v; if (!v) search.classList.remove("is-open"); else search.classList.add("is-open"); },
    setSections(list) { sections = list; if (!list.some((s) => s.id === current)) current = list[0]?.id || null; renderTabs(); },
    setCurrentSection(id) {
      if (id === current) return;
      current = id;
      for (const a of tabs.children) a.setAttribute("aria-current", String(a.dataset.id === id));
      fit();
    },
  };
}

/** Count bubble on a round button (accent, not red: red is for alerts). */
export function setBadge(el, n, label) {
  let b = el.querySelector(".m-badge");
  if (!n) { b?.remove(); el.setAttribute("aria-label", label); el.title = label; return; }
  if (!b) { b = h("span", { class: "m-badge", "aria-hidden": "true" }); el.append(b); }
  b.textContent = n > 99 ? "99+" : String(n);
  const full = `${label}: ${tn(n, "{n} Open Item", "{n} Open Items")}`;
  el.setAttribute("aria-label", full); el.title = full;
}

/** Bottom tab bar on phones: Recipes, Week Plan, Shopping List. */
export function mountViewTabs(app, root) {
  const { store } = app;
  const tab = (href, ic, label, pages) => ({ pages, el: h("a", { class: "m-tabbar-item", href }, h("span", { class: "m-tabbar-icon" }, icon(ic, { cls: "" })), h("span", {}, label)) });
  const tabs = [tab("#/", "book", t("Recipes"), ["list", "empty", "recipe"]), tab("#/plan", "calendar", t("Week Plan"), ["plan"]), tab("#/shopping", "basket", t("Shopping List"), ["shopping"])];
  clear(root, h("nav", { class: "m-tabbar", "aria-label": t("Views") }, tabs.map((x) => x.el)));
  function render() {
    const s = store.get();
    const page = document.body.dataset.page;
    root.hidden = !(s.status === "ready" || s.status === "empty") || page === "edit" || page === "cook";
    for (const x of tabs) { if (x.pages.includes(page)) x.el.setAttribute("aria-current", "page"); else x.el.removeAttribute("aria-current"); }
    const icon3 = tabs[2].el.querySelector(".m-tabbar-icon");
    const n = openCount(app.ctl?.book?.shopping);
    let b = icon3.querySelector(".m-badge");
    if (!n) b?.remove();
    else { if (!b) { b = h("span", { class: "m-badge" }); icon3.append(b); } b.textContent = n > 99 ? "99+" : String(n); b.setAttribute("aria-label", tn(n, "{n} Open Item", "{n} Open Items")); }
  }
  const unsub = store.subscribe((c) => { if (c.has("status") || c.has("rev") || c.has("route")) requestAnimationFrame(render); });
  render();
  return { destroy: unsub, render };
}

/** Local mode: your name for the change log, export/import, delete everything. */
function deviceSection(app) {
  const id = nextId("ml-f");
  const name = h("input", { id, class: "m-input", type: "text", value: app.localName, autocomplete: "name", placeholder: t("e.g. Jonas") });
  name.addEventListener("change", () => app.setLocalName(name.value));
  const last = app.lastExport;
  const wipe = h("button", { type: "button", class: "m-pill ml-wipe" }, icon("trash"), t("Delete All Data on This Device"));
  wipe.addEventListener("click", () => confirmInline(wipe, {
    text: t("Delete all recipes, photos and backups from this browser? Export an archive first if you need it. This cannot be undone."),
    confirm: t("Delete Everything"),
    onConfirm: async () => { closePopover({ restoreFocus: false }); await app.wipeDevice(); },
  }));
  return h("div", { class: "ml-device" },
    h("div", { class: "m-field" }, h("label", { class: "m-label", for: id }, t("Your Name")), name, h("span", { class: "m-hint" }, t("Shown in the change log."))),
    h("p", { class: "m-hint" }, t("The recipes are stored only in this browser on this device. Nothing is sent anywhere.")),
    h("p", { class: "m-hint" }, last ? t("Last Export: {date}", { date: formatStamp(last) }) : t("Not exported yet.")),
    h("div", { class: "ml-btnrow" },
      h("button", { type: "button", class: "m-btn", onclick: () => { closePopover({ restoreFocus: false }); app.exportArchive(); } }, icon("download"), t("Export Archive")),
      h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { closePopover({ restoreFocus: false }); app.importArchive(); } }, icon("upload"), t("Import Archive"))),
    h("div", { class: "m-sep" }),
    wipe);
}

/** Connection form: meals server and sign-in (Home Assistant token or password). Stored only in this browser. */
export function connectionForm(app, done) {
  const c = app.conn;
  const field = (label, value, { type = "url", placeholder = "", hint } = {}) => {
    const id = nextId("ml-f");
    const input = h("input", { id, class: "m-input", type, value: value || "", placeholder, autocomplete: "off", spellcheck: "false" });
    return { input, el: h("div", { class: "m-field" }, h("label", { class: "m-label", for: id }, label), input, hint ? h("span", { class: "m-hint" }, hint) : null) };
  };
  const api = field(t("Meals Server"), c.apiUrl, { placeholder: app.defaultApiUrl, hint: t("Leave Empty for {url}", { url: app.defaultApiUrl }) });
  const mode = app.authMode;
  const haToken = field(t("Your Home Assistant Token"), c.haToken, { type: "password", hint: t("Home Assistant › Profile › Security › Long-lived access tokens") });
  const pw = field(t("Password"), c.password, { type: "password" });
  const form = h("form", { class: "ml-connform" },
    api.el,
    mode === "password" ? pw.el : null,
    mode === "homeassistant" ? haToken.el : null,
    h("p", { class: "m-hint" }, t("Stored only in this browser.")),
    h("div", { class: "ml-formbar" }, h("button", { type: "submit", class: "m-btn" }, t("Save and Connect"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    done?.();
    app.saveConnection({ apiUrl: api.input.value.trim().replace(/\/+$/, ""), haToken: haToken.input.value.trim(), password: pw.input.value });
  });
  return form;
}

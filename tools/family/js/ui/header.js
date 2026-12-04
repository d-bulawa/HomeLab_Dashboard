// Page header: brand ("Mace Family" + subtitle), Tree/List tabs, search with jump to
// person, undo/redo, save status, add person, the more menu (history, backups, export,
// import), link back to the dashboard and the avatar with the profile popover
// (dark mode, EN/DE, connection).

import { h, icon, iconButton, clear, nextId } from "./dom.js";
import { relationTag } from "../model/kinship.js";
import { confirmInline } from "./dialogs.js";
import { openPopover, closePopover, menuKeys } from "./popover.js";
import { t, tn, getLang, setLang, setTheme, formatStamp, formatBytes } from "../i18n.js";
import { displayName, searchText } from "../model/model.js";
import { photo, lifeYears } from "./person.js";
import { layoutTree } from "../view/layout.js";

const initialsOf = (name) => (name || "").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("");

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle fam-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "fam-logofallback m-grad", "aria-hidden": "true" })));

  const tabs = h("div", { class: "m-tabs fam-viewtabs", role: "group", "aria-label": t("View") },
    [["tree", "tree", "Tree"], ["list", "list", "List"], ["stats", "chart", "Statistics"]].map(([v, ic, label]) => h("button", { type: "button", class: "m-tab", "data-view": v, onclick: () => store.set({ view: v }) },
      icon(ic), h("span", {}, t(label)))));

  // search
  const listId = nextId("fam-search-list");
  const input = h("input", { type: "search", class: "m-input fam-search-input", placeholder: t("Search people"), "aria-label": t("Search people"),
    role: "combobox", "aria-expanded": "false", "aria-controls": listId, "aria-autocomplete": "list", autocomplete: "off", spellcheck: "false" });
  const results = h("ul", { id: listId, class: "m-popover fam-results", role: "listbox", "aria-label": t("Search results"), hidden: true });
  const searchBtn = iconButton("search", t("Search people"), () => openSearch(), { cls: "fam-searchbtn" });
  const search = h("div", { class: "fam-search" }, searchBtn, h("div", { class: "fam-searchbox" }, icon("search"), input,
    h("button", { type: "button", class: "fam-searchclose", "aria-label": t("Close search"), onclick: () => closeSearch(true) }, icon("x"))), results);
  let hits = [], active = -1;
  function openSearch() { search.classList.add("is-open"); input.focus(); runSearch(); }
  function closeSearch(focusBtn) { search.classList.remove("is-open"); input.value = ""; results.hidden = true; input.setAttribute("aria-expanded", "false"); if (focusBtn) searchBtn.focus(); }
  function runSearch() {
    const q = input.value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const tree = app.ctl?.tree;
    if (!tree) return;
    const words = q.split(/\s+/).filter(Boolean);
    hits = !words.length ? [] : Object.values(tree.people).filter((p) => { const s = searchText(p); return words.every((w) => s.includes(w)); })
      .sort((a, b) => displayName(a).localeCompare(displayName(b))).slice(0, 12);
    active = hits.length ? 0 : -1;
    clear(results, words.length && !hits.length ? h("li", { class: "m-pop-empty", role: "option", "aria-disabled": "true" }, t("No one found")) : null,
      hits.map((p, i) => {
        const rel = relationTag(app.ctl.ix, tree.meta.homeId, p.id);
        return h("li", { id: `${listId}-${i}`, role: "option", class: "m-rel fam-hit", "aria-selected": String(i === active), onmousedown: (e) => e.preventDefault(), onclick: () => pick(i) },
          photo(app.ctl, p), h("span", { class: "m-rel-text" }, highlight(displayName(p), words), h("span", {}, [lifeYears(p), rel ? t(rel) : ""].filter(Boolean).join(" · "))));
      }));
    results.hidden = !words.length;
    input.setAttribute("aria-expanded", String(!results.hidden));
    input.setAttribute("aria-activedescendant", active >= 0 ? `${listId}-${active}` : "");
  }
  function highlight(name, words) {
    const plain = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const w = words.find((x) => plain.includes(x));
    if (!w || plain.length !== name.length) return h("span", { class: "fam-hitname" }, name);
    const i = plain.indexOf(w);
    return h("span", { class: "fam-hitname" }, name.slice(0, i), h("mark", { class: "m-mark" }, name.slice(i, i + w.length)), name.slice(i + w.length));
  }
  function pick(i) {
    const p = hits[i];
    if (!p) return;
    closeSearch(false);
    app.jumpTo(p.id);
  }
  input.addEventListener("input", runSearch);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!hits.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
      [...results.querySelectorAll("[role=option]")].forEach((li, k) => li.setAttribute("aria-selected", String(k === active)));
      input.setAttribute("aria-activedescendant", `${listId}-${active}`);
      results.querySelector(`#${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); closeSearch(true); }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (!search.contains(document.activeElement)) closeSearch(false); }, 150));

  // undo / redo / save state
  const undoBtn = iconButton("undo", t("Undo"), () => app.undo(), { size: "sm", cls: "fam-undo" });
  const redoBtn = iconButton("redo", t("Redo"), () => app.redo(), { size: "sm", cls: "fam-redo" });
  const save = h("button", { type: "button", class: "m-save fam-save", "aria-live": "polite", onclick: () => onSaveClick() });
  const addBtn = h("button", { type: "button", class: "m-btn fam-addbtn", onclick: () => app.openAdd(store.get().selected, null) }, icon("plus"), h("span", {}, t("Add person")));
  const moreBtn = iconButton("more", t("More: history, backups, export"), (e) => openMore(e.currentTarget), { size: "sm", haspopup: "menu", expanded: false });

  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => openProfile(e.currentTarget) });
  function renderAvatar() {
    const u = store.get().user;
    const fallback = () => clear(avatar, initialsOf(u?.name) || icon("user", { cls: "" }));
    if (u?.picture) {
      const img = h("img", { src: u.picture, alt: "", referrerpolicy: "no-referrer" });
      img.addEventListener("error", fallback);
      clear(avatar, img);
    } else fallback();
    const base = t("Profile: dark mode, language and connection");
    avatar.setAttribute("aria-label", u?.name ? `${base} (${u.name})` : base);
    avatar.title = base;
  }

  clear(root,
    h("div", { class: "m-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "fam-brandtext" }, h("h1", { class: "m-title" }, h("b", {}, "Mace"), ` ${t("Family")}`), subtitle)),
    h("div", { class: "m-center" }, tabs),
    h("div", { class: "m-actions" },
      search,
      h("div", { class: "fam-editgroup" }, undoBtn, redoBtn, save),
      addBtn, moreBtn,
      app.local && !app.config.dashboardUrl ? null : h("a", { class: "m-circle fam-home", "data-size": "sm", href: app.config.dashboardUrl || "/", "aria-label": t("Back to dashboard"), title: t("Back to dashboard") }, icon("home", { cls: "" })),
      avatar));

  function renderSubtitle() {
    const s = store.get();
    let text;
    if (s.status === "loading") text = t("Loading…");
    else if (s.status === "offline") text = app.local ? t("Cannot store data") : t("Server unreachable");
    else if (s.status === "auth") text = t("Not signed in");
    else if (s.status === "unconfigured" || s.status === "insecure") text = t("Not set up yet");
    else {
      const n = Object.keys(app.ctl?.tree?.people || {}).length;
      const gens = n ? layoutGens() : 0;
      text = n ? `${tn(n, "{n} person", "{n} people")} · ${tn(gens, "{n} generation", "{n} generations")}` : t("No people yet");
      if (app.mock) text = `${text} · ${t("sample data")}`;
      if (app.local) text = `${text} · ${t("on this device")}`;
    }
    subtitle.textContent = text;
  }
  let genCache = { rev: -1, n: 0 };
  function layoutGens() {
    const s = store.get();
    if (genCache.rev !== s.rev) genCache = { rev: s.rev, n: layoutTree(app.ctl?.tree, { homeId: app.ctl?.tree.meta.homeId }).rows.length };
    return genCache.n;
  }

  function renderTabs() {
    for (const b of tabs.children) b.setAttribute("aria-current", String(b.dataset.view === store.get().view));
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
    save.textContent = st === "saved" ? t("All changes saved") : st === "error" ? t("Not saved") : st === "conflict" ? t("Conflict") : t("Saving…");
    save.title = st === "error" ? t("Not saved: {msg}. Select to try again.", { msg: s.saveError || "" }) : save.textContent;
    const ready = s.status === "ready" || s.status === "empty";
    for (const el of [undoBtn, redoBtn, save, addBtn, moreBtn]) el.hidden = !ready || app.readOnly;
    searchBtn.hidden = s.status !== "ready";
  }
  function onSaveClick() {
    const s = store.get();
    if (s.save === "error") app.retrySave();
    else if (s.save === "conflict") app.showConflicts();
  }

  function openMore(anchor) {
    openPopover({
      id: "more", anchor, label: t("More"), role: "menu", width: 260,
      content: (close) => {
        const item = (ic, text, fn) => h("button", { type: "button", role: "menuitem", class: "m-item fam-menuitem", onclick: () => { close(); fn(); } }, icon(ic), h("span", { class: "m-item-name" }, text));
        // phones have no view tabs in the header: switch views here
        const views = window.matchMedia("(max-width: 760px)").matches
          ? [["tree", "tree", "Tree"], ["list", "list", "List"], ["stats", "chart", "Statistics"]].filter(([v]) => v !== store.get().view)
            .map(([v, ic, label]) => item(ic, t(label), () => store.set({ view: v }))) : [];
        const m = h("div", { role: "none" }, views,
          window.matchMedia("(max-width: 900px)").matches && store.get().canRedo ? item("redo", t("Redo"), () => app.redo()) : null,
          item("history", t("Changes and backups"), () => app.openHistory()),
          item("download", t("Export archive"), () => app.exportArchive()),
          item("upload", t("Import archive"), () => app.importArchive()));
        menuKeys(m);
        return m;
      },
    });
  }

  function openProfile(anchor) {
    openPopover({
      id: "profile", anchor, label: t("Profile: dark mode, language and connection"), width: 340,
      content: () => {
        const dark = document.documentElement.dataset.theme === "dark";
        const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(dark), "aria-label": t("Dark mode"),
          onclick: () => { const on = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(on)); setTheme(on ? "dark" : "light"); app.themeChanged?.(); } });
        const seg = h("div", { class: "m-seg", role: "group", "aria-label": t("Language") },
          ["en", "de"].map((l) => h("button", { type: "button", "aria-pressed": String(getLang() === l), lang: l, text: l.toUpperCase(),
            onclick: () => { if (getLang() === l) return; setLang(l); closePopover({ restoreFocus: false }); app.remount(); } })));
        return h("div", {},
          h("div", { class: "m-row" }, h("span", {}, t("Dark mode")), sw),
          h("div", { class: "m-row" }, h("span", {}, t("Language")), seg),
          store.get().user?.name && !app.local ? h("p", { class: "m-hint fam-signedin" }, t("Signed in as {name}", { name: store.get().user.name })) : null,
          h("div", { class: "m-sep" }),
          h("div", { class: "m-pop-title" }, app.local ? t("This device") : t("Connection")),
          app.local ? deviceSection(app) : app.mock ? h("p", { class: "m-pop-empty" }, t("Sample data: nothing is saved and nothing leaves this page.")) : connectionForm(app, () => closePopover({ restoreFocus: false })));
      },
    });
  }

  const unsub = store.subscribe((changed) => {
    if (["status", "rev"].some((k) => changed.has(k))) { renderSubtitle(); renderEdit(); }
    if (changed.has("view")) renderTabs();
    if (["canUndo", "canRedo", "save", "saveError", "status", "undoLabel", "redoLabel"].some((k) => changed.has(k))) renderEdit();
    if (changed.has("user")) renderAvatar();
  });
  renderSubtitle(); renderTabs(); renderEdit(); renderAvatar();
  return { destroy: unsub, openProfile: () => openProfile(avatar), openSearch };
}

/** Local mode: your name for the change log, storage use, export/import, delete everything. */
function deviceSection(app) {
  const id = nextId("fam-f");
  const name = h("input", { id, class: "m-input", type: "text", value: app.localName, autocomplete: "name", placeholder: t("e.g. Jonas") });
  name.addEventListener("change", () => app.setLocalName(name.value));
  const usage = h("p", { class: "m-hint fam-usage" }, t("Checking storage…"));
  app.data?.usage?.().then((u) => {
    const parts = [];
    if (u.used != null) parts.push(u.quota ? t("{used} of {quota} used", { used: formatBytes(u.used), quota: formatBytes(u.quota) }) : formatBytes(u.used));
    if (u.persisted === true) parts.push(t("kept permanently"));
    else if (u.persisted === false) parts.push(t("the browser may clear it if storage runs low"));
    usage.textContent = parts.join(" · ");
  }).catch(() => { usage.textContent = ""; });
  const last = app.lastExport;
  const wipe = h("button", { type: "button", class: "m-pill fam-wipe" }, icon("trash"), t("Delete all data on this device"));
  wipe.addEventListener("click", () => confirmInline(wipe, {
    text: t("Delete the tree, all files and backups from this browser? Export an archive first if you need it. This cannot be undone."),
    confirm: t("Delete everything"),
    onConfirm: async () => { closePopover({ restoreFocus: false }); await app.wipeDevice(); },
  }));
  return h("div", { class: "fam-device" },
    h("div", { class: "m-field" }, h("label", { class: "m-label", for: id }, t("Your name")), name,
      h("span", { class: "m-hint" }, t("Shown in the change log."))),
    h("p", { class: "m-hint" }, t("The tree is stored only in this browser on this device. Nothing is sent anywhere.")),
    usage,
    h("p", { class: "m-hint" }, last ? t("Last export: {date}", { date: formatStamp(last) }) : t("Not exported yet.")),
    h("div", { class: "fam-row2" },
      h("button", { type: "button", class: "m-btn", onclick: () => { closePopover({ restoreFocus: false }); app.exportArchive(); } }, icon("download"), t("Export archive")),
      h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { closePopover({ restoreFocus: false }); app.importArchive(); } }, icon("upload"), t("Import archive"))),
    h("div", { class: "m-sep" }),
    wipe);
}

/** Connection form: backend, sign-in (Home Assistant token or password), Immich. Stored only in this browser. */
export function connectionForm(app, done) {
  const c = app.conn;
  const field = (label, value, { type = "url", placeholder = "", hint } = {}) => {
    const id = nextId("fam-f");
    const input = h("input", { id, class: "m-input", type, value: value || "", placeholder, autocomplete: "off", spellcheck: "false" });
    return { input, el: h("div", { class: "m-field" }, h("label", { class: "m-label", for: id }, label), input, hint ? h("span", { class: "m-hint" }, hint) : null) };
  };
  const api = field(t("Family server"), c.apiUrl, { placeholder: app.defaultApiUrl, hint: t("Leave empty for {url}", { url: app.defaultApiUrl }) });
  const mode = app.authMode;
  const haUrl = field(t("Home Assistant address"), c.haUrl, { placeholder: "http://192.168.178.100:8123" });
  const haToken = field(t("Your Home Assistant token"), c.haToken, { type: "password", hint: t("Home Assistant › Profile › Security › Long-lived access tokens") });
  const pw = field(t("Password"), c.password, { type: "password" });
  const imUrl = field(t("Immich address"), c.immichUrl, { placeholder: "http://192.168.178.20:2283", hint: t("May stay empty if the family server has FAMILY_IMMICH_URL; then there is no “Open in Immich” link.") });
  const imKey = field(t("Immich API key"), c.immichKey, { type: "password", hint: t("Permissions: person.read, person.statistics, asset.read, asset.view, server.about") });
  const form = h("form", { class: "fam-connform" },
    api.el,
    mode === "password" ? pw.el : null,
    mode !== "password" && mode !== "none" ? [haUrl.el, haToken.el] : null,
    h("b", { class: "fam-formhead" }, "Immich"), imUrl.el, imKey.el,
    h("p", { class: "m-hint" }, t("Stored only in this browser.")),
    h("div", { class: "fam-formbar" }, h("button", { type: "submit", class: "m-btn" }, t("Save and connect"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const clean = (v) => v.value.trim().replace(/\/+$/, "");
    done?.();
    app.saveConnection({ apiUrl: clean(api.input), haUrl: clean(haUrl.input), haToken: haToken.input.value.trim(), password: pw.input.value, immichUrl: clean(imUrl.input), immichKey: imKey.input.value.trim() });
  });
  return form;
}

// Library view of the current tab: toolbar (search, sort, group, filter), the Continue Reading row
// and the series as a virtualized cover grid (window scroll; only rows near the viewport exist,
// covers load lazily once a tile has stayed on screen for a moment).

import { h, icon, clear, isPhone, asyncImg } from "./dom.js";
import { openPopover, closePopover, menuKeys } from "./popover.js";
import { t, tn, num } from "../i18n.js";
import { filterSeries, sortSeries, groupSeries, facets, activeFilterCount, emptyFilters, defaultDir, readStatusOf, SORTS, GROUPS, FILTER_KEYS } from "../logic/catalog.js";
import { bookPercent } from "../logic/progress.js";
import { SORT_LABELS, GROUP_LABELS, FILTER_LABELS, valueLabel, groupLabel } from "./labels.js";

export function mountLibrary(app, root) {
  const { store } = app;
  const searchInput = h("input", { type: "search", class: "lb-searchinput", placeholder: t("Search Title, Publisher, Genre"), "aria-label": t("Search"), autocomplete: "off", spellcheck: "false" });
  const searchBox = h("label", { class: "lb-search" }, icon("search"), searchInput);
  const sortBtn = h("button", { type: "button", class: "m-pill lb-toolpill", "aria-haspopup": "menu" });
  const groupBtn = h("button", { type: "button", class: "m-pill lb-toolpill", "aria-haspopup": "menu" });
  const filterBtn = h("button", { type: "button", class: "m-pill lb-toolpill", "aria-haspopup": "dialog" });
  const chips = h("div", { class: "lb-chips" });
  const toolbar = h("div", { class: "m-toolbar lb-toolbar" }, searchBox, h("div", { class: "lb-toolpills" }, sortBtn, groupBtn, filterBtn), chips);
  const contEl = h("section", { class: "lb-continue", "aria-labelledby": "lb-cont-h" });
  const countEl = h("p", { class: "lb-count", role: "status" });
  const grid = h("div", { class: "lb-grid", role: "list" });
  const stateEl = h("div", { class: "lb-state" });
  clear(root, h("div", { class: "lb-lib" }, toolbar, contEl, countEl, stateEl, grid));

  const tab = () => store.get().tab;
  const view = () => store.get().views[tab()];
  const setView = (patch) => app.setView(tab(), { ...view(), ...patch });
  const setFilters = (patch) => setView({ filters: { ...view().filters, ...patch } });

  let searchTimer = null;
  searchInput.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => setFilters({ q: searchInput.value }), 160); });
  searchInput.addEventListener("keydown", (e) => { if (e.key === "Escape" && searchInput.value) { e.stopPropagation(); searchInput.value = ""; setFilters({ q: "" }); } });

  // ── toolbar ──
  function renderToolbar() {
    const v = view();
    if (document.activeElement !== searchInput) searchInput.value = v.filters.q;
    clear(sortBtn, icon("sort"), h("span", { text: t(SORT_LABELS[v.sort]) }));
    sortBtn.setAttribute("aria-label", `${t("Sort")}: ${t(SORT_LABELS[v.sort])}`);
    clear(groupBtn, icon("group"), h("span", { text: v.group === "none" ? t("Group") : t(GROUP_LABELS[v.group]) }));
    groupBtn.setAttribute("aria-label", `${t("Group")}: ${t(GROUP_LABELS[v.group])}`);
    const n = activeFilterCount(v.filters);
    clear(filterBtn, icon("filter"), h("span", { text: n ? t("Filters ({n})", { n }) : t("Filters") }));
    filterBtn.toggleAttribute("data-on", n > 0);
    clear(chips,
      FILTER_KEYS.flatMap((k) => v.filters[k].map((val) => h("button", {
        type: "button", class: "m-chip", "aria-pressed": "true", "data-removable": true,
        "aria-label": t("Remove filter {name}", { name: `${t(FILTER_LABELS[k])}: ${valueLabel(k, val)}` }),
        onclick: () => setFilters({ [k]: v.filters[k].filter((x) => x !== val) }),
      }, valueLabel(k, val)))),
      n ? h("button", { type: "button", class: "lb-link", text: t("Clear All"), onclick: () => setFilters({ ...emptyFilters(), q: v.filters.q }) }) : null);
  }

  sortBtn.addEventListener("click", () => openPopover({ id: "sort", anchor: sortBtn, label: t("Sort"), role: "menu", width: 250, content: (close) => {
    const v = view();
    const menu = h("div", { class: "lb-menu", role: "menu" },
      SORTS.map((k) => menuRadio(t(SORT_LABELS[k]), v.sort === k, () => { setView({ sort: k, dir: v.sort === k ? v.dir : defaultDir(k) }); close(); })),
      h("div", { class: "m-sep" }),
      menuRadio(t("Ascending"), v.dir === "asc", () => { setView({ dir: "asc" }); close(); }),
      menuRadio(t("Descending"), v.dir === "desc", () => { setView({ dir: "desc" }); close(); }));
    menuKeys(menu);
    return menu;
  } }));
  groupBtn.addEventListener("click", () => openPopover({ id: "group", anchor: groupBtn, label: t("Group"), role: "menu", width: 230, content: (close) => {
    const v = view();
    const menu = h("div", { class: "lb-menu", role: "menu" }, GROUPS.map((k) => menuRadio(t(GROUP_LABELS[k]), v.group === k, () => { setView({ group: k }); close(); })));
    menuKeys(menu);
    return menu;
  } }));
  filterBtn.addEventListener("click", () => openPopover({ id: "filter", anchor: filterBtn, label: t("Filters"), width: 380, content: () => filterPanel() }));

  function filterPanel() {
    const all = store.get().series.filter((s) => s.tab === tab());
    const fc = facets(all);
    const box = h("div", { class: "lb-filterpanel" });
    const draw = () => {
      const f = view().filters;
      clear(box, FILTER_KEYS.map((k) => {
        const opts = fc[k].filter((o) => o.n > 0 || f[k].includes(o.value));
        if (!opts.length) return null;
        const list = h("div", { class: "lb-filterchips" });
        const many = opts.length > 14;
        const find = many ? h("input", { type: "search", class: "m-input lb-filterfind", placeholder: t("Filter {name}", { name: t(FILTER_LABELS[k]) }), "aria-label": t("Filter {name}", { name: t(FILTER_LABELS[k]) }) }) : null;
        const chipsOf = (q) => clear(list, opts.filter((o) => !q || valueLabel(k, o.value).toLowerCase().includes(q)).slice(0, many && !q ? 30 : 200).map((o) => h("button", {
          type: "button", class: "m-chip", "aria-pressed": String(f[k].includes(o.value)),
          onclick: () => { const cur = view().filters[k]; setFilters({ [k]: cur.includes(o.value) ? cur.filter((x) => x !== o.value) : [...cur, o.value] }); draw(); },
        }, valueLabel(k, o.value), h("small", { class: "lb-chipn", text: num(o.n) }))));
        chipsOf("");
        find?.addEventListener("input", () => chipsOf(find.value.trim().toLowerCase()));
        return h("section", { class: "lb-filtersec" }, h("h3", { class: "lb-filterhead", text: t(FILTER_LABELS[k]) }), find, list);
      }), activeFilterCount(f) ? h("div", { class: "lb-endrow" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Clear All"), onclick: () => { setFilters({ ...emptyFilters(), q: view().filters.q }); draw(); } })) : null);
    };
    draw();
    return box;
  }

  // ── continue reading ──
  function renderContinue() {
    const s = store.get();
    const byId = new Map(s.series.map((x) => [x.id, x]));
    const books = s.continue.filter((b) => byId.get(b.seriesId)?.tab === tab());
    contEl.hidden = !books.length || !!view().filters.q || s.conn.status !== "online";
    if (contEl.hidden) { clear(contEl); return; }
    clear(contEl,
      h("h2", { id: "lb-cont-h", class: "m-heading lb-heading", text: t("Continue Reading") }),
      h("div", { class: "lb-controw" }, books.map((b) => {
        const pct = bookPercent(b);
        return h("button", { type: "button", class: "lb-contcard", onclick: () => app.openBook(b.id),
          "aria-label": `${b.seriesTitle}, ${b.title}. ${b.page ? t("Page {p} of {n}", { p: b.page, n: b.pagesCount }) : t("Up Next")}` },
        h("span", { class: "lb-contcover" }, asyncImg(app.client.bookCover(b.id)), h("span", { class: "lb-bar", style: { "--p": `${pct}%` } })),
        h("span", { class: "lb-conttext" }, h("b", { text: b.seriesTitle }), h("span", { text: b.title }),
          h("small", { text: b.page ? t("Page {p} of {n}", { p: b.page, n: b.pagesCount }) : t("Up Next") })));
      })));
  }

  // ── grid (virtualized) ──
  let rows = [], items = [], rowEls = new Map(), layout = null, frame = 0;
  function compute() {
    const s = store.get();
    const v = view();
    const all = s.series.filter((x) => x.tab === tab());
    const filtered = filterSeries(all, v.filters);
    items = sortSeries(filtered, v.sort, v.dir);
    const libraryNames = Object.fromEntries(s.libraries.map((l) => [l.id, l.name]));
    const groups = groupSeries(items, v.group, { libraryNames });
    const phone = isPhone();
    const W = grid.clientWidth || root.clientWidth || 800;
    const gap = phone ? 10 : 16, min = phone ? 104 : 150;
    const cols = Math.max(2, Math.floor((W + gap) / (min + gap)));
    const tileW = (W - gap * (cols - 1)) / cols;
    const rowH = Math.round(tileW * 1.5 + (phone ? 50 : 56) + gap);
    const headH = 52;
    rows = [];
    let y = 0;
    for (const g of groups) {
      if (g.key !== null) { rows.push({ key: `g:${g.key}`, type: "head", y, h: headH, label: groupLabel(v.group, g.key), count: g.items.length }); y += headH; }
      for (let i = 0; i < g.items.length; i += cols) { rows.push({ key: `r:${g.key}:${i}`, type: "tiles", y, h: rowH, items: g.items.slice(i, i + cols) }); y += rowH; }
    }
    layout = { cols, tileW, gap, height: y };
    grid.style.height = `${y}px`;
    grid.style.setProperty("--lb-cols", cols);
    grid.style.setProperty("--lb-gap", `${gap}px`);
    for (const el of rowEls.values()) el.remove();
    rowEls.clear();
    countEl.textContent = all.length ? (filtered.length === all.length ? tn(all.length, "{n} series", "{n} series") : t("{n} of {total} series", { n: num(filtered.length), total: num(all.length) })) : "";
    renderState(all.length, filtered.length);
    paint();
  }
  function paint() {
    frame = 0;
    if (!layout) return;
    const top = grid.getBoundingClientRect().top;
    const vh = window.innerHeight;
    const from = -top - 700, to = -top + vh + 700;
    const keep = new Set();
    for (const r of rows) {
      if (r.y + r.h < from || r.y > to) continue;
      keep.add(r.key);
      if (rowEls.has(r.key)) continue;
      const el = r.type === "head"
        ? h("div", { class: "lb-grouphead", role: "presentation" }, h("h3", { text: r.label }), h("span", { class: "lb-groupcount", text: num(r.count) }))
        : h("div", { class: "lb-row", role: "presentation" }, r.items.map(tile));
      el.style.transform = `translateY(${r.y}px)`;
      el.style.height = `${r.h}px`;
      grid.append(el);
      rowEls.set(r.key, el);
    }
    for (const [k, el] of rowEls) if (!keep.has(k)) { el.remove(); rowEls.delete(k); }
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };

  function tile(s) {
    const st = readStatusOf(s);
    const cover = h("span", { class: "lb-cover" });
    const pct = s.booksCount ? Math.round(((s.read + s.inProgress * 0.5) / s.booksCount) * 100) : 0;
    const el = h("button", { type: "button", class: "lb-tile", role: "listitem", onclick: () => app.openSeries(s.id),
      "aria-label": `${s.title}. ${tn(s.booksCount, "{n} book", "{n} books")}${s.unread ? `, ${tn(s.unread, "{n} unread", "{n} unread")}` : ""}` },
    cover,
    h("span", { class: "lb-tiletitle", text: s.title }),
    h("span", { class: "lb-tilemeta", text: [tn(s.booksCount, "{n} book", "{n} books"), s.releaseDate ? s.releaseDate.slice(0, 4) : null].filter(Boolean).join(" · ") }));
    if (st === "read") cover.append(h("span", { class: "lb-readmark", title: t("Read") }, icon("check", { cls: "" })));
    else if (s.unread && st === "progress") cover.append(h("span", { class: "m-badge lb-unread", text: num(s.unread), title: tn(s.unread, "{n} unread", "{n} unread") }));
    if (st === "progress") cover.append(h("span", { class: "lb-bar", style: { "--p": `${pct}%` } }));
    // Covers load only for tiles that stay in view (fast scrolling does not queue hundreds).
    setTimeout(() => { if (el.isConnected) cover.prepend(asyncImg(app.client.seriesCover(s.id))); }, 90);
    return el;
  }

  function renderState(total, shown) {
    const s = store.get();
    const st = s.conn.status;
    const box = (ico, title, text, action) => clear(stateEl, h("div", { class: "m-empty lb-empty" },
      h("span", { class: "lb-emptyico", "aria-hidden": "true" }, icon(ico, { size: 28 })), h("b", { text: title }), text ? h("span", { text }) : null, action));
    grid.hidden = false;
    if (s.loading || st === "connecting") { grid.hidden = true; return skeleton(); }
    if (st !== "online") {
      grid.hidden = true;
      if (st === "unconfigured") return box("plug", t("Komga Is Not Set Up"), t("Enter the server address and an API key under Profile › Connection."), h("button", { type: "button", class: "m-btn", text: t("Set Up Connection"), onclick: () => app.openProfile?.() }));
      return box("plug", t("No Connection"), t("The library appears as soon as Komga answers."), h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Retry"), onclick: () => app.retry() }));
    }
    if (!total) return box(tab() === "comics" ? "comic" : "book", tab() === "comics" ? t("No Comics Yet") : t("No Ebooks Yet"), t("Add a library in Komga and let it scan, or assign a library to this tab under Profile › Library Tabs."));
    if (!shown) return box("filter", t("Nothing Matches"), t("Change the search or remove a filter."), h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Clear All"), onclick: () => setFilters({ ...emptyFilters() }) }));
    clear(stateEl);
  }
  function skeleton() {
    clear(stateEl, h("div", { class: "lb-skelgrid", "aria-busy": "true", "aria-label": t("Loading Library…") },
      Array.from({ length: isPhone() ? 9 : 14 }, () => h("span", { class: "lb-skeltile" }, h("span", { class: "m-skel lb-skelcover" }), h("span", { class: "m-skel lb-skelline" })))));
  }

  const onScroll = () => schedule();
  let resizeTimer = null;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (layout && Math.abs((grid.clientWidth || 0) - layout.lastW) > 2) compute(); }, 120); };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  const ro = new ResizeObserver(() => { const w = grid.clientWidth; if (layout && w && Math.abs(w - (layout.lastW || 0)) > 2) { compute(); layout.lastW = w; } });
  ro.observe(grid);

  const unsub = store.subscribe((changed) => {
    if (changed.has("views") || changed.has("tab")) renderToolbar();
    if (changed.has("series") || changed.has("views") || changed.has("tab") || changed.has("loading") || changed.has("conn") || changed.has("libraries")) { compute(); if (layout) layout.lastW = grid.clientWidth; }
    if (changed.has("continue") || changed.has("series") || changed.has("tab") || changed.has("views") || changed.has("conn")) renderContinue();
  });
  renderToolbar(); renderContinue(); compute(); if (layout) layout.lastW = grid.clientWidth;

  return {
    destroy() {
      unsub(); ro.disconnect();
      window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame); closePopover({ restoreFocus: false });
    },
  };
}

function menuRadio(label, checked, onPick) {
  return h("button", { type: "button", class: "lb-menuitem m-row", role: "menuitemradio", "aria-checked": String(checked), onclick: onPick },
    h("span", { text: label }), checked ? icon("check") : h("span", { class: "lb-ico" }));
}

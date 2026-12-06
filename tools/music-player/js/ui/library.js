// Left card: tabs, expanding search, filters with chips, the grouped and virtualized
// track list (only visible rows are in the DOM), and the column chooser.

import { h, icon, iconButton, isPhone, clear } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { openAddMenu } from "./menus.js";
import { t, tn } from "../i18n.js";
import { fmtTime } from "../data/client.js";
import { DEFAULT_COLUMNS, emptyFilters } from "../state.js";
import { mountQuiz } from "./quiz.js";

const TABS = [["tracks", "Tracks"], ["artists", "Artists"], ["albums", "Albums"], ["genres", "Genres"], ["playlists", "Playlists"], ["quiz", "Quiz"]];
const FILTERS = [["artist", "Artist"], ["album", "Album"], ["genre", "Genre"], ["year", "Year"], ["rating", "Rating"]];
const COLS = [
  ["title", "Title", "minmax(0, 2.2fr)"], ["artist", "Artist", "minmax(0, 1.5fr)"], ["album", "Album", "minmax(0, 1.5fr)"],
  ["genre", "Genre", "minmax(0, 1fr)"], ["year", "Year", "52px"], ["rating", "Rating", "84px"], ["lyrics", "Lyrics", "60px"], ["length", "Length", "56px"],
];
const PAGE = 100;
const GROUP_PAGE = 200;

export function mountLibrary(app, root) {
  const { store, client, ratings } = app;
  let model = null;            // { groups:[], done, loading, error, token }
  const collapsed = new Map(); // tab → Set(groupKey)
  let rows = [], offsets = [], totalHeight = 0;
  let activeId = null;
  let renderQueued = false;
  let searchOpen = !!store.get().search;
  const countCache = new Map();

  const rowH = () => (isPhone() ? 56 : 40);
  const groupH = (g) => (g.image !== undefined && (g.kind === "album" || g.kind === "artist") ? 48 : 36);

  // ── skeleton ──
  const tabsEl = h("nav", { class: "m-tabs mp-tabs", "aria-label": t("Group by") });
  const searchWrap = h("div", { class: "mp-search" });
  const colsBtn = iconButton("columns", t("Choose columns"), (e) => openColumns(e.currentTarget), { cls: "mp-sm mp-desk", expanded: false });
  const filterMenuBtn = iconButton("filter", t("Filters"), (e) => openFilterMenu(e.currentTarget), { cls: "mp-sm mp-phone-only", expanded: false });
  const filterBar = h("div", { class: "mp-filterbar" });
  const header = h("div", { class: "mp-row mp-head", role: "row" });
  const spacer = h("div", { class: "mp-spacer" });
  const scroller = h("div", {
    class: "mp-scroll", role: "grid", tabindex: "0", "aria-label": t("Tracks"),
    "aria-describedby": "mp-list-help",
  }, spacer);
  const help = h("p", { id: "mp-list-help", class: "mp-sr", text: t("Keyboard: arrows move, Enter plays, A adds to playlist, left/right collapse groups.") });
  const stateBox = h("div", { class: "mp-liststate" });
  const quizHost = h("div", { class: "mp-quizhost" });
  let quiz = null;
  // Tab Quiz: the list and its tools step aside, the quiz is mounted on first use.
  function renderQuizTab() {
    const on = store.get().tab === "quiz";
    root.dataset.tab = on ? "quiz" : "";
    if (on && !quiz) quiz = mountQuiz(app, quizHost);
  }

  clear(root,
    h("div", { class: "mp-libhead" }, tabsEl, h("span", { class: "mp-flex" }), searchWrap, filterMenuBtn, colsBtn),
    filterBar,
    h("div", { class: "mp-listwrap" }, header, scroller, stateBox, help),
    quizHost,
  );

  // ── tabs ──
  function renderTabs() {
    const cur = store.get().tab;
    clear(tabsEl, TABS.map(([id, label]) => h("button", {
      type: "button", class: "m-tab", "aria-current": String(id === cur), text: t(label),
      onclick: () => { store.set({ tab: id }); },
    })));
  }

  // ── search (expands from the round button, debounced) ──
  let searchTimer = null;
  function renderSearch() {
    const value = store.get().search;
    if (!searchOpen) {
      clear(searchWrap, iconButton("search", t("Search title, artist, album"), () => { searchOpen = true; renderSearch(); searchWrap.querySelector("input")?.focus(); }, { cls: "mp-sm" }));
      return;
    }
    const input = h("input", { type: "search", value, placeholder: t("Search title, artist, album"), "aria-label": t("Search title, artist, album") });
    input.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => store.set({ search: input.value.trim() }), 300);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeSearch(); }
      if (e.key === "Enter") { clearTimeout(searchTimer); store.set({ search: input.value.trim() }); }
      if (e.key === "ArrowDown") { e.preventDefault(); scroller.focus(); }
    });
    clear(searchWrap, h("label", { class: "mp-field mp-searchfield" }, icon("search", { size: 16 }), input,
      h("button", { type: "button", class: "mp-fieldbtn", "aria-label": t("Close search"), onclick: closeSearch }, icon("x", { size: 16 }))));
  }
  function closeSearch() {
    clearTimeout(searchTimer);
    searchOpen = false;
    store.set({ search: "" });
    renderSearch();
    searchWrap.querySelector("button")?.focus();
  }

  // ── filters ──
  const activeCount = () => FILTERS.reduce((n, [k]) => n + store.get().filters[k].length, 0);
  function renderFilters() {
    const f = store.get().filters;
    const pills = FILTERS.map(([kind, label]) => {
      const n = f[kind].length;
      const b = h("button", {
        type: "button", class: "m-pill mp-filterpill", "aria-haspopup": "dialog", "aria-expanded": "false",
        "data-on": n ? "true" : null, onclick: (e) => openFilter(kind, e.currentTarget),
      }, n ? `${t(label)} · ${n}` : t(label), icon("chevronDown", { size: 14 }));
      return b;
    });
    const chips = FILTERS.flatMap(([kind, label]) => f[kind].map((v) => h("span", { class: "mp-chip" },
      `${t(label)}: ${v.label}`,
      h("button", {
        type: "button", "aria-label": t("Remove filter {name}", { name: `${t(label)} ${v.label}` }),
        onclick: () => setFilter(kind, f[kind].filter((x) => x.id !== v.id)),
      }, icon("x", { size: 14 })))));
    filterMenuBtn.setAttribute("aria-label", activeCount() ? t("Filters, {n} active", { n: activeCount() }) : t("Filters"));
    filterMenuBtn.querySelector(".m-dot")?.remove();
    if (activeCount()) filterMenuBtn.append(h("span", { class: "m-dot", "aria-hidden": "true" }));
    clear(filterBar,
      h("div", { class: "mp-pills mp-desk" }, pills),
      chips.length ? h("span", { class: "mp-vsep mp-desk", "aria-hidden": "true" }) : null,
      chips,
      chips.length ? h("button", { type: "button", class: "mp-link", text: t("Clear all"), onclick: () => store.set({ filters: emptyFilters() }) }) : null);
    filterBar.hidden = isPhone() && !chips.length;
  }
  function setFilter(kind, values) { store.set({ filters: { ...store.get().filters, [kind]: values } }); }

  function openFilterMenu(anchor) {
    openPopover({
      id: "filters", anchor, role: "menu", label: t("Filters"), width: 240,
      content: () => h("div", { class: "mp-menu" }, FILTERS.map(([kind, label]) => {
        const n = store.get().filters[kind].length;
        return h("button", { type: "button", role: "menuitem", class: "m-item mp-menuitem", onclick: () => openFilter(kind, anchor) },
          h("span", { class: "m-item-name", text: t(label) }), n ? h("span", { class: "m-item-state", text: String(n) }) : icon("chevronRight", { size: 16 }));
      })),
    });
  }

  function openFilter(kind, anchor) {
    const label = t(FILTERS.find(([k]) => k === kind)[1]);
    let search = "", offset = 0, done = false, values = [], timer = null, reqId = 0;
    const listEl = h("div", { class: "mp-checklist", role: "group", "aria-label": t("Filter by {name}", { name: label }) });
    const more = h("button", { type: "button", class: "mp-link mp-more", text: t("Load more"), onclick: () => load(false) });
    const input = h("input", { type: "search", placeholder: t("Filter values"), "aria-label": t("Filter values"), "data-autofocus": true });
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { search = input.value.trim(); load(true); }, 250); });
    async function load(reset) {
      if (reset) { offset = 0; values = []; done = false; }
      const my = ++reqId;
      if (!values.length) listEl.replaceChildren(h("div", { class: "m-pop-empty", text: t("Loading…") }));
      try {
        const page = kind === "rating" ? ratingValues() : await client.filterValues(kind, { search, offset, limit: 50, source: store.get().source });
        if (my !== reqId) return;
        values = values.concat(page.items); offset += page.items.length; done = page.done;
      } catch (err) {
        listEl.replaceChildren(h("div", { class: "m-pop-empty", text: t("Something went wrong: {msg}", { msg: err.message }) }));
        return;
      }
      draw();
    }
    function draw() {
      const sel = store.get().filters[kind];
      const selIds = new Set(sel.map((v) => String(v.id)));
      // selected values first, then the loaded list
      const shown = [...sel.filter((v) => !values.some((x) => String(x.id) === String(v.id))), ...values];
      listEl.replaceChildren(...(shown.length ? shown.map((v) => {
        const cb = h("input", { type: "checkbox", checked: selIds.has(String(v.id)) });
        cb.addEventListener("change", () => {
          const cur = store.get().filters[kind];
          setFilter(kind, cb.checked ? [...cur, { id: v.id, label: v.label, ref: v.ref }] : cur.filter((x) => String(x.id) !== String(v.id)));
        });
        return h("label", { class: "mp-check" }, cb, h("span", { class: "mp-check-label" }, v.label, v.sub ? h("small", { text: v.sub }) : null), v.count != null ? h("em", { text: String(v.count) }) : null);
      }) : [h("div", { class: "m-pop-empty", text: t("No matches") })]));
      more.hidden = done;
    }
    openPopover({
      id: `filter:${kind}`, anchor, label: t("Filter by {name}", { name: label }), width: 300,
      content: (close) => h("div", { class: "mp-filterpop" },
        kind === "rating" ? null : h("label", { class: "mp-field" }, icon("search", { size: 16 }), input),
        listEl, more,
        h("div", { class: "m-sep" }),
        h("div", { class: "m-row" },
          h("button", { type: "button", class: "mp-link", text: t("Clear"), onclick: () => { setFilter(kind, []); draw(); } }),
          h("button", { type: "button", class: "m-pill", "data-active": true, text: t("Done"), onclick: close }))),
    });
    load(true);
  }

  // ── columns ──
  function openColumns(anchor) {
    openPopover({
      id: "columns", anchor, label: t("Columns"), width: 230,
      content: () => {
        const box = h("div", {}, h("div", { class: "m-pop-title", text: t("Columns") }));
        const draw = () => {
          const c = store.get().columns;
          box.replaceChildren(h("div", { class: "m-pop-title", text: t("Columns") }),
            ...COLS.flatMap(([k, label], i) => {
              const cb = h("input", { type: "checkbox", checked: !!c[k] });
              cb.addEventListener("change", () => store.set({ columns: { ...store.get().columns, [k]: cb.checked } }));
              const row = h("label", { class: "mp-check" }, cb, t(label));
              return i === 5 ? [h("div", { class: "m-sep" }), row] : [row];
            }),
            h("div", { class: "m-sep" }),
            h("div", { class: "m-row" }, h("button", { type: "button", class: "mp-link", text: t("Reset to default"), onclick: () => { store.set({ columns: { ...DEFAULT_COLUMNS } }); draw(); } })));
        };
        draw();
        return box;
      },
    });
  }

  function colTemplate() {
    const c = store.get().columns;
    if (isPhone()) return "minmax(0, 1fr) 48px 36px";
    return ["28px", ...COLS.filter(([k]) => c[k]).map(([, , w]) => w), "36px"].join(" ");
  }
  function renderHeader() {
    const c = store.get().columns;
    root.style.setProperty("--mp-cols", colTemplate());
    header.hidden = isPhone();
    clear(header, h("span", { role: "columnheader", "aria-label": t("Now playing") }),
      COLS.filter(([k]) => c[k]).map(([k, label]) => h("span", { role: "columnheader", class: k === "length" || k === "year" ? "mp-num" : "", text: t(label) })),
      h("span", { role: "columnheader", "aria-label": t("Add to playlist") }));
  }

  // Star levels with the number of rated tracks (ratings live in the player, see ratings.js).
  function ratingValues() {
    const counts = [0, 0, 0, 0, 0, 0];
    for (const v of ratings.all().values()) if (v >= 1 && v <= 5) counts[v]++;
    return { done: true, items: [5, 4, 3, 2, 1].map((n) => ({ id: n, label: tn(n, "{n} star", "{n} stars"), count: counts[n] })) };
  }

  // ── data model ──
  function queryOpts() {
    const s = store.get();
    const levels = new Set(s.filters.rating.map((v) => Number(v.id)));
    // rated: URIs of the tracks with a selected star level (null = no rating filter)
    const rated = levels.size ? [...ratings.all()].filter(([, v]) => levels.has(v)).map(([uri]) => uri).sort() : null;
    return { tab: s.tab, search: s.search, filters: s.filters, source: s.source, rated };
  }
  function collapsedSet() {
    const tab = store.get().tab;
    if (!collapsed.has(tab)) collapsed.set(tab, new Set());
    return collapsed.get(tab);
  }
  // Tracks tab: groups open by default. Other tabs: closed by default (they can be thousands).
  const isExpanded = (g) => {
    const set = collapsedSet();
    return store.get().tab === "tracks" ? !set.has(g.key) : set.has(g.key);
  };
  function toggleGroup(g, open) {
    const set = collapsedSet();
    const want = open ?? !isExpanded(g);
    const tracksTab = store.get().tab === "tracks";
    if (tracksTab ? want : !want) set.delete(g.key); else set.add(g.key);
    rebuild();
  }

  async function reload() {
    if (store.get().tab === "quiz") return;
    const token = Symbol("q");
    model = { groups: [], done: false, loading: true, error: null, token };
    activeId = null;
    scroller.scrollTop = 0;
    rebuild();
    await loadGroups();
  }

  async function loadGroups() {
    const m = model;
    // One request at a time: every render that shows the "more" row asks again, and with a
    // slow server parallel requests for the same offset appended each page several times.
    if (!m || m.done || m.fetching) return;
    m.loading = true;
    m.fetching = true;
    try {
      const page = await client.listGroups({ ...queryOpts(), offset: m.served || 0, limit: GROUP_PAGE });
      if (model !== m) return;
      m.served = (m.served || 0) + page.items.length;
      const seen = new Set(m.groups.map((e) => e.g.key));
      m.groups.push(...page.items.filter((g) => g.count !== 0 && !seen.has(g.key) && seen.add(g.key)).map((g) => ({ g, tracks: [], done: false, loading: false, error: null })));
      m.done = page.done || !page.items.length;
      m.error = null;
    } catch (err) {
      if (model !== m) return;
      m.error = err.message;
    }
    m.loading = false;
    m.fetching = false;
    rebuild();
  }

  async function loadTracks(entry) {
    if (entry.loading || entry.done) return;
    const m = model;
    entry.loading = true;
    try {
      const page = await client.listGroupTracks({ ...queryOpts(), group: entry.g, offset: entry.tracks.length, limit: PAGE });
      if (model !== m) return;
      entry.tracks.push(...page.items);
      entry.done = page.done || !page.items.length;
      entry.error = null;
    } catch (err) {
      entry.error = err.message;
    }
    entry.loading = false;
    rebuild();
  }

  function rebuild() {
    rows = [];
    if (model) {
      model.groups.forEach((entry, gi) => {
        rows.push({ type: "group", gi, id: `g:${entry.g.key}` });
        if (!isExpanded(entry.g)) return;
        entry.tracks.forEach((tr, ti) => rows.push({ type: "track", gi, ti, id: `t:${entry.g.key}|${tr.key}|${ti}` }));
        if (!entry.done) rows.push({ type: "more", gi, id: `m:${entry.g.key}` });
      });
      if (!model.done) rows.push({ type: "moregroups", id: "mg" });
    }
    offsets = new Array(rows.length + 1);
    let y = 0;
    rows.forEach((r, i) => { offsets[i] = y; y += r.type === "group" ? groupH(model.groups[r.gi].g) : rowH(); });
    offsets[rows.length] = y;
    totalHeight = y;
    spacer.style.height = `${totalHeight}px`;
    scroller.setAttribute("aria-rowcount", String(rows.length));
    renderState();
    queueRender();
  }

  function renderState() {
    const s = store.get();
    let content = null;
    if (model && !model.groups.length) {
      if (model.loading) {
        content = h("div", { class: "mp-skelrows", "aria-busy": "true", "aria-label": t("Loading library") },
          [80, 60, 90, 70, 85, 55, 75, 65, 88].map((w) => h("div", { class: "mp-skelrow" }, h("div", { class: "mp-skel", style: { width: `${w}%` } }), h("div", { class: "mp-skel" }), h("div", { class: "mp-skel" }), h("div", { class: "mp-skel" }))));
      } else if (model.error) {
        content = emptyBox("refresh", t("Something went wrong: {msg}", { msg: model.error }), "", t("Reload"), reload);
      } else if (s.search || activeCount()) {
        content = emptyBox("search", t("Nothing matches these filters"), t("Change the search or remove a filter."), t("Clear all"), () => {
          searchOpen = false; store.set({ search: "", filters: emptyFilters() }); renderSearch();
        });
      } else {
        content = emptyBox("note", t("Your library is empty"), t("Add a music provider in Music Assistant, let it sync, then reload this page."), t("Reload"), reload);
      }
    }
    if (model?.placeholder && ["offline", "unconfigured", "auth"].includes(s.conn.status)) {
      content = s.conn.status === "offline"
        ? emptyBox("plug", t("Music Assistant unreachable"), t("Reconnecting…"), t("Retry now"), () => client.retryNow())
        : emptyBox("plug", t("Music Assistant is not set up"), t("Enter the server URL and an access token under Profile › Connection."), t("Set up connection"), () => app.openProfile?.());
    }
    clear(stateBox, content);
    stateBox.hidden = !content;
    scroller.hidden = !!content;
  }

  function emptyBox(ic, title, text, action, onAction) {
    return h("div", { class: "mp-empty" },
      h("div", { class: "mp-empty-ico" }, icon(ic, { size: 30 })),
      h("b", { text: title }), text ? h("span", { text }) : null,
      action ? h("button", { type: "button", class: "m-pill", text: action, onclick: onAction }) : null);
  }

  // ── virtual rendering ──
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; renderRows(); });
  }
  scroller.addEventListener("scroll", queueRender, { passive: true });
  new ResizeObserver(() => { renderHeader(); rebuild(); }).observe(scroller);

  function findRow(y) {
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (offsets[mid] <= y) lo = mid; else hi = mid - 1; }
    return lo;
  }

  function renderRows() {
    const top = scroller.scrollTop, height = scroller.clientHeight || 600;
    const first = Math.max(0, findRow(top) - 6);
    let last = first;
    while (last < rows.length && offsets[last] < top + height + 240) last++;
    const s = store.get();
    const nowKey = s.queue?.current?.track?.key;
    const frag = document.createDocumentFragment();
    const want = [];
    for (let i = first; i < last; i++) {
      const r = rows[i];
      const el = rowEl(r, i, nowKey);
      el.style.transform = `translateY(${offsets[i]}px)`;
      frag.append(el);
      if (r.type === "more") want.push(model.groups[r.gi]);
      if (r.type === "moregroups") want.push("groups");
      if (r.type === "group") wantCount(model.groups[r.gi]);
    }
    spacer.replaceChildren(frag);
    for (const w of want) { if (w === "groups") loadGroups(); else if (!w.error) loadTracks(w); }
    if (activeId && !spacer.querySelector(`[id="${CSS.escape(domId(activeId))}"]`)) scroller.removeAttribute("aria-activedescendant");
  }

  const domId = (id) => `mp-r-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  function wantCount(entry) {
    if (entry.g.count != null || countCache.has(entry.g.key)) return;
    countCache.set(entry.g.key, null);
    client.groupCount(entry.g).then((n) => { if (n != null) { countCache.set(entry.g.key, n); queueRender(); } }).catch(() => {});
  }
  function countOf(entry) {
    if (entry.g.count != null) return entry.g.count;
    if (countCache.get(entry.g.key) != null) return countCache.get(entry.g.key);
    if (entry.done) return entry.tracks.length;
    return null;
  }

  function rowEl(r, i, nowKey) {
    const active = r.id === activeId;
    if (r.type === "group") {
      const entry = model.groups[r.gi], g = entry.g, open = isExpanded(g);
      const n = countOf(entry);
      const label = g.kind === "results" ? t(g.label) : g.label;
      const el = h("div", {
        class: "mp-group", role: "row", id: domId(r.id), "aria-expanded": String(open), "aria-rowindex": String(i + 1),
        "data-active": active ? "true" : null, "aria-level": "1",
      },
        h("button", {
          type: "button", class: "mp-grouptoggle", tabindex: "-1", role: "gridcell",
          "aria-label": open ? t("Collapse {name}", { name: label }) : t("Expand {name}", { name: label }),
          onclick: () => { activeId = r.id; toggleGroup(g); },
        }, icon(open ? "chevronDown" : "chevronRight", { size: 16 })),
        g.image !== undefined && (g.kind === "album" || g.kind === "artist")
          ? (g.image ? h("img", { class: `mp-gthumb${g.kind === "artist" ? " is-round" : ""}`, src: g.image, alt: "", loading: "lazy" }) : h("span", { class: `mp-gthumb mp-gthumb-empty${g.kind === "artist" ? " is-round" : ""}`, "aria-hidden": "true" }, icon("note", { size: 16 })))
          : null,
        h("span", { class: "mp-glabel" }, h("span", { text: label }), g.sub ? h("small", { text: g.sub }) : null),
        h("span", { class: "mp-count", text: n != null ? n.toLocaleString() : "" }));
      el.addEventListener("click", (e) => { if (e.target.closest("button")) return; activeId = r.id; toggleGroup(g); });
      return el;
    }
    if (r.type === "more" || r.type === "moregroups") {
      const entry = r.type === "more" ? model.groups[r.gi] : model;
      const err = entry.error;
      return h("div", { class: "mp-row mp-morerow", role: "row", id: domId(r.id) },
        h("span", { role: "gridcell" }, err
          ? h("span", {}, t("Something went wrong: {msg}", { msg: err }), " ", h("button", { type: "button", class: "mp-link", text: t("Retry now"), onclick: () => { entry.error = null; r.type === "more" ? loadTracks(entry) : loadGroups(); } }))
          : t("Loading…")));
    }
    const entry = model.groups[r.gi];
    const tr = entry.tracks[r.ti];
    const c = store.get().columns;
    const isNow = tr.key === nowKey;
    const phone = isPhone();
    const cells = [];
    if (phone) {
      cells.push(h("span", { role: "gridcell", class: "mp-two" }, h("b", { text: tr.title }), h("small", { text: [tr.artist, tr.album].filter(Boolean).join(" · ") })));
      cells.push(h("span", { role: "gridcell", class: "mp-sec mp-num", text: fmtTime(tr.duration) }));
    } else {
      cells.push(h("span", { role: "gridcell", class: "mp-nowcell" }, isNow ? icon("eq", { size: 16, label: t("Now playing") }) : null));
      for (const [k] of COLS) {
        if (!c[k]) continue;
        if (k === "title") cells.push(h("span", { role: "gridcell", text: tr.title }));
        else if (k === "length") cells.push(h("span", { role: "gridcell", class: "mp-sec mp-num", text: fmtTime(tr.duration) }));
        else if (k === "year") cells.push(h("span", { role: "gridcell", class: "mp-sec mp-num", text: tr.year || "–" }));
        else if (k === "rating") {
          const stars = ratings.get(tr.uri);
          cells.push(h("span", { role: "gridcell", class: "mp-stars", "aria-label": stars ? tn(stars, "{n} star", "{n} stars") : t("Rating") + ": –" },
            [1, 2, 3, 4, 5].map((n) => icon("star", { size: 13, cls: `mp-ico mp-minstar${n <= stars ? " is-on" : ""}` }))));
        } else if (k === "lyrics") cells.push(h("span", { role: "gridcell", class: "mp-sec", text: tr.hasLyrics == null ? "–" : tr.hasLyrics ? t("Yes") : t("No") }));
        else cells.push(h("span", { role: "gridcell", class: "mp-sec", text: tr[k] || "–" }));
      }
    }
    const add = h("button", {
      type: "button", class: "m-circle mp-xs", tabindex: "-1", "aria-label": t("Add {title} to playlist", { title: tr.title }),
      title: t("Add to playlist"), onclick: (e) => { e.stopPropagation(); activeId = r.id; openAddMenu(app, e.currentTarget, [tr]); },
    }, icon("listAdd", { size: 17, cls: "" }));
    cells.push(h("span", { role: "gridcell" }, add));
    const el = h("div", {
      class: "mp-row mp-trackrow", role: "row", id: domId(r.id), "aria-rowindex": String(i + 1),
      "aria-selected": String(active), "data-sel": active ? "" : null, "data-now": isNow ? "" : null,
      "aria-current": isNow ? "true" : null,
    }, cells);
    el.addEventListener("click", () => { activeId = r.id; scroller.setAttribute("aria-activedescendant", domId(r.id)); queueRender(); });
    el.addEventListener("dblclick", () => play(tr));
    return el;
  }

  function play(tr) {
    app.act(() => client.playTracks(app.queueId(), [tr], "play"));
  }

  // ── keyboard ──
  function setActive(i) {
    if (!rows.length) return;
    i = Math.max(0, Math.min(rows.length - 1, i));
    activeId = rows[i].id;
    const y = offsets[i], hgt = offsets[i + 1] - y;
    if (y < scroller.scrollTop) scroller.scrollTop = y;
    else if (y + hgt > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + hgt - scroller.clientHeight;
    renderRows();
    scroller.setAttribute("aria-activedescendant", domId(activeId));
  }
  scroller.addEventListener("keydown", (e) => {
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.id === activeId);
    const r = rows[i];
    const page = Math.max(1, Math.floor(scroller.clientHeight / rowH()) - 1);
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); setActive(i < 0 ? 0 : i + 1); break;
      case "ArrowUp": e.preventDefault(); setActive(i < 0 ? 0 : i - 1); break;
      case "PageDown": e.preventDefault(); setActive(i + page); break;
      case "PageUp": e.preventDefault(); setActive(i - page); break;
      case "Home": e.preventDefault(); setActive(0); break;
      case "End": e.preventDefault(); setActive(rows.length - 1); break;
      case "ArrowLeft":
        if (!r) break;
        e.preventDefault();
        if (r.type === "group") { if (isExpanded(model.groups[r.gi].g)) toggleGroup(model.groups[r.gi].g, false); }
        else setActive(rows.findIndex((x) => x.type === "group" && x.gi === r.gi));
        break;
      case "ArrowRight":
        if (r?.type === "group") { e.preventDefault(); toggleGroup(model.groups[r.gi].g, true); }
        break;
      case "Enter":
      case " ":
        if (!r) break;
        e.preventDefault();
        if (r.type === "group") toggleGroup(model.groups[r.gi].g);
        else if (r.type === "track" && e.key === "Enter") play(model.groups[r.gi].tracks[r.ti]);
        break;
      case "a": case "A": case "ContextMenu":
        if (r?.type === "track") {
          e.preventDefault();
          const btn = document.getElementById(domId(r.id))?.querySelector(".mp-xs") || scroller;
          openAddMenu(app, btn, [model.groups[r.gi].tracks[r.ti]]);
        }
        break;
      default:
        if (e.key === "F10" && e.shiftKey && r?.type === "track") {
          e.preventDefault();
          openAddMenu(app, document.getElementById(domId(r.id))?.querySelector(".mp-xs") || scroller, [model.groups[r.gi].tracks[r.ti]]);
        }
    }
  });
  scroller.addEventListener("focus", () => { if (!activeId && rows.length) setActive(0); });

  // ── store wiring ──
  const unsub = store.subscribe((changed, s) => {
    if (changed.has("tab")) { renderTabs(); scroller.setAttribute("aria-label", t(TABS.find(([k]) => k === s.tab)[1])); }
    if (changed.has("filters")) renderFilters();
    if (changed.has("columns")) { renderHeader(); queueRender(); }
    if (changed.has("tab")) renderQuizTab();
    if (changed.has("tab") || changed.has("search") || changed.has("filters") || changed.has("source")) { countCache.clear(); reload(); }
    if (changed.has("queue")) queueRender();
    if (changed.has("conn")) {
      if (model?.placeholder) model.loading = s.conn.status === "connecting";
      if (s.conn.status === "online" && (!model || model.placeholder || model.error || (!model.groups.length && !model.loading))) reload();
      renderState();
    }
  });
  const onLib = () => reload();
  client.addEventListener("library", onLib);
  // with a rating filter the list itself changes; otherwise only the stars are redrawn
  const onRate = () => { if (store.get().filters.rating?.length) { countCache.clear(); reload(); } else queueRender(); };
  ratings.addEventListener("change", onRate);

  renderTabs(); renderSearch(); renderFilters(); renderHeader(); renderQuizTab();
  scroller.setAttribute("aria-label", t(TABS.find(([k]) => k === store.get().tab)[1]));
  if (store.get().conn.status === "online") reload();
  else { model = { groups: [], done: true, loading: store.get().conn.status === "connecting", error: null, placeholder: true }; rebuild(); }

  return { destroy() { quiz?.destroy(); unsub(); client.removeEventListener("library", onLib); ratings.removeEventListener("change", onRate); closePopover({ restoreFocus: false }); } };
}

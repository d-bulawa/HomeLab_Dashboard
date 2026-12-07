// "Pages": thumbnails of the working document. Select (click, Ctrl/Shift+click, Space), move
// (drag and drop, Alt+Arrow keys), rotate (R, Shift+R), duplicate (Ctrl+D), delete (Delete, with
// Undo), extract a range. Thumbnails are drawn only near the view and released again beyond a
// budget (render.js), so long documents stay light. Phones: a two-column grid; tapping a page
// opens a bottom sheet with its actions.

import { h, icon, iconButton, btn, clear, isPhone } from "./dom.js";
import { enableReorder } from "./reorder.js";
import { openPopover, closePopover } from "./popover.js";
import { picker } from "./files.js";
import { t, tn } from "../i18n.js";
import * as S from "../settings.js";
import * as P from "../model/pages.js";
import { viewSize } from "../model/geometry.js";
import { renderInto, noteDrawn, forget } from "../pdf/render.js";

const ZOOMS = [110, 150, 210];

export function mountPages(app, root) {
  const { store, reg } = app;
  const canvases = new Map();          // page key → canvas (pixels survive re-renders of the grid)
  const jobs = new Map();              // page key → render handle
  let anchor = null;                   // for Shift+click
  let focusKey = null;
  let multi = false;                   // phone: taps toggle selection
  let disposeDrag = null;
  const input = picker((f) => app.addFiles(f, { append: true }));

  const toolbar = h("div", { class: "m-toolbar pe-toolbar", role: "toolbar", "aria-label": t("Page Actions") });
  const grid = h("ol", { class: "pe-grid", role: "listbox", "aria-multiselectable": "true", "aria-label": t("Pages") });
  const help = h("p", { class: "m-hint pe-keys", text: t("Keys: arrows to move the focus, Space to select, Alt+arrows to move pages, R to rotate, Delete to remove, Enter to edit.") });
  clear(root, h("div", { class: "pe-pagesview" }, toolbar, grid, help, input));

  const zoom = () => Number(S.get("thumb", "150")) || 150;
  const thumbW = () => (isPhone() ? Math.floor((root.clientWidth - 12 * 3) / 2) : zoom());
  const sel = () => new Set(store.get().sel);
  const targets = () => {
    const s = store.get().sel;
    if (s.length) return s;
    return focusKey && app.doc().pages.some((p) => p.key === focusKey) ? [focusKey] : [];
  };
  const setSel = (keys) => store.set({ sel: [...keys] });

  // ── actions ──
  const act = {
    rotate(delta) {
      const ks = targets(); if (!ks.length) return;
      const d = app.doc();
      app.commit({ ...d, pages: P.rotatePages(d.pages, ks, delta) }, delta > 0 ? "Rotate Right" : "Rotate Left");
    },
    duplicate() {
      const ks = targets(); if (!ks.length) return;
      const d = app.doc();
      const res = P.duplicatePages(d.pages, ks);
      app.commit({ ...d, pages: res.pages }, "Duplicate");
      setSel(res.added);
    },
    remove() {
      const ks = targets(); if (!ks.length) return;
      const d = app.doc();
      const idx = d.pages.findIndex((p) => ks.includes(p.key));
      const pages = P.deletePages(d.pages, ks);
      app.commit({ ...d, pages }, "Delete Pages");
      setSel([]);
      focusKey = pages[Math.min(idx, pages.length - 1)]?.key || null;
      app.undoable(tn(ks.length, "{n} page deleted.", "{n} pages deleted."));
      refocus();
    },
    moveBy(delta) {
      const ks = targets(); if (!ks.length) return;
      const d = app.doc();
      let pages = d.pages;
      if (ks.length === 1) pages = P.moveBy(pages, ks[0], delta);
      else {
        const first = pages.findIndex((p) => ks.includes(p.key));
        const restBefore = pages.slice(0, first).filter((p) => !ks.includes(p.key)).length;
        pages = P.movePages(pages, ks, Math.max(0, restBefore + delta));
      }
      if (pages !== d.pages) app.commit({ ...d, pages }, "Move Pages", { merge: `move:${ks.join()}` });
      refocus();
    },
    edit(key) {
      const k = key || targets()[0] || app.doc().pages[0]?.key;
      if (!k) return;
      store.set({ editPage: k });
      app.setTab("edit");
    },
    selectAll() { setSel(sel().size === app.doc().pages.length ? [] : app.doc().pages.map((p) => p.key)); },
    extract(anchorEl) { openExtract(app, anchorEl, targets()); },
  };

  function renderToolbar() {
    const n = app.doc().pages.length;
    const s = store.get().sel.length;
    const none = !targets().length;
    clear(toolbar,
      h("span", { class: "pe-count", "aria-live": "polite", text: s ? tn(s, "{n} selected", "{n} selected") : tn(n, "{n} page", "{n} pages") }),
      btn(s === n && n ? t("Select None") : t("Select All"), act.selectAll, { variant: "ghost", disabled: !n }),
      isPhone() ? btn(multi ? t("Done") : t("Select Several"), () => { multi = !multi; if (!multi) setSel([]); renderToolbar(); }, { variant: multi ? "ink" : "ghost", disabled: !n }) : null,
      h("span", { class: "pe-tbsep", "aria-hidden": "true" }),
      iconButton("rotl", t("Rotate Left"), () => act.rotate(-90), { disabled: none }),
      iconButton("rotr", t("Rotate Right"), () => act.rotate(90), { disabled: none }),
      iconButton("copy", t("Duplicate"), act.duplicate, { disabled: none }),
      iconButton("trash", t("Delete"), act.remove, { disabled: none }),
      iconButton("extract", t("Extract Pages"), (e) => act.extract(e.currentTarget), { disabled: !n }),
      iconButton("edit", t("Edit Page"), () => act.edit(), { disabled: !n }),
      h("span", { class: "pe-tbsep", "aria-hidden": "true" }),
      btn(t("Add Files"), () => input.click(), { iconName: "plus", variant: "ghost" }),
      isPhone() ? null : h("span", { class: "pe-zoom" },
        iconButton("zoomout", t("Smaller Thumbnails"), () => setZoom(-1), { disabled: zoom() <= ZOOMS[0] }),
        iconButton("zoomin", t("Larger Thumbnails"), () => setZoom(1), { disabled: zoom() >= ZOOMS[ZOOMS.length - 1] })));
  }
  function setZoom(step) {
    const i = Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom()) + step));
    S.set("thumb", ZOOMS[i]);
    renderGrid();
    renderToolbar();
  }

  // ── thumbnails (drawn near the view only) ──
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const key = en.target.dataset.key;
      if (en.isIntersecting) draw(key);
      else { jobs.get(key)?.cancel(); jobs.delete(key); }
    }
  }, { rootMargin: "500px 0px" });

  function draw(key) {
    const p = app.doc().pages.find((x) => x.key === key);
    const canvas = canvases.get(key);
    if (!p || !canvas) return;
    const w = thumbW();
    const want = `${p.src}#${p.index}#${p.rot}#${w}`;
    if (canvas.dataset.k === want || jobs.has(key)) return;
    const src = reg.sources.get(p.src);
    if (!src) return;
    const job = renderInto(src, p.index, canvas, { cssWidth: w, extraRot: p.rot });
    jobs.set(key, job);
    job.done.then((ok) => {
      jobs.delete(key);
      if (!ok) return;
      canvas.dataset.k = want;
      noteDrawn(canvas, () => { canvas.width = 0; canvas.height = 0; canvas.dataset.k = ""; });
    });
  }

  function renderSelection() {
    const s = sel();
    for (const card of grid.children) {
      const on = s.has(card.dataset.key);
      card.setAttribute("aria-selected", String(on));
      const th = card.querySelector(".pe-thumb");
      const mark = th.querySelector(".pe-pagecheck");
      if (on && !mark) th.append(h("span", { class: "m-check pe-pagecheck", "aria-hidden": "true" }, icon("check", { cls: "" })));
      else if (!on && mark) mark.remove();
    }
    renderFocus();
  }

  function renderGrid() {
    const hadFocus = grid.contains(document.activeElement);
    io.disconnect();
    disposeDrag?.();
    const d = app.doc();
    if (!d.pages.length) {
      grid.hidden = true; help.hidden = true;
      const empty = h("div", { class: "m-empty pe-empty" },
        icon("pages", { cls: "pe-emptyico" }),
        h("b", { text: t("No pages yet") }),
        h("span", { text: t("Add files and combine them, or open a PDF.") }),
        h("div", { class: "pe-droprow" }, btn(t("Choose Files"), () => input.click(), { iconName: "plus" }), btn(t("Try a Sample"), () => app.loadSample(), { variant: "ghost" })));
      root.querySelector(".pe-empty")?.remove();
      grid.after(empty);
      return;
    }
    root.querySelector(".pe-empty")?.remove();
    grid.hidden = false; help.hidden = isPhone();
    const s = sel();
    const w = thumbW();
    grid.style.setProperty("--pe-thumb", `${w}px`);
    const live = new Set(d.pages.map((p) => p.key));
    for (const [k, c] of canvases) if (!live.has(k)) { forget(c); c.width = 0; canvases.delete(k); jobs.get(k)?.cancel(); jobs.delete(k); }
    if (!live.has(focusKey)) focusKey = d.pages[0].key;
    clear(grid, d.pages.map((p, i) => {
      const geo = viewSize(app.geoOf(p));
      let canvas = canvases.get(p.key);
      if (!canvas) { canvas = h("canvas", { class: "pe-canvas", "aria-hidden": "true" }); canvases.set(p.key, canvas); }
      const src = reg.sources.get(p.src);
      const card = h("li", { class: "pe-page", role: "option", dataset: { key: p.key }, "aria-selected": String(s.has(p.key)), tabindex: p.key === focusKey ? "0" : "-1",
        "aria-label": `${t("Page {n}", { n: i + 1 })}${p.rot ? `, ${t("turned {deg}°", { deg: p.rot })}` : ""}, ${src?.name || ""}` },
        h("div", { class: "pe-thumb", style: { aspectRatio: `${geo.w} / ${geo.h}` } }, canvas,
          s.has(p.key) ? h("span", { class: "m-check pe-pagecheck", "aria-hidden": "true" }, icon("check", { cls: "" })) : null),
        h("div", { class: "pe-pagelabel" }, h("b", { text: String(i + 1) }), p.rot ? h("span", { class: "m-tag", text: `${p.rot}°` }) : null));
      return card;
    }));
    for (const card of grid.children) io.observe(card);
    if (hadFocus) refocus();
    disposeDrag = enableReorder(grid, {
      itemSelector: ".pe-page", axis: "x", touch: false,
      onDrop: (at, el) => {
        const dd = app.doc();
        const key = el.dataset.key;
        const ks = s.has(key) ? dd.pages.filter((p) => s.has(p.key)).map((p) => p.key) : [key];
        const rest = dd.pages.slice(0, at).filter((p) => !ks.includes(p.key)).length;
        const pages = P.movePages(dd.pages, ks, rest);
        if (pages.map((p) => p.key).join() !== dd.pages.map((p) => p.key).join()) app.commit({ ...dd, pages }, "Move Pages");
      },
    });
  }

  function refocus() { renderFocus(); grid.querySelector(`.pe-page[data-key="${focusKey}"]`)?.focus({ preventScroll: false }); }

  function columns() {
    const cards = [...grid.children];
    if (cards.length < 2) return 1;
    const top = cards[0].offsetTop;
    const n = cards.findIndex((c) => c.offsetTop !== top);
    return n < 0 ? cards.length : n;
  }

  // ── pointer and keyboard ──
  grid.addEventListener("click", (e) => {
    const card = e.target.closest(".pe-page");
    if (!card) return;
    const key = card.dataset.key;
    focusKey = key;
    card.focus({ preventScroll: true });
    const keys = app.doc().pages.map((p) => p.key);
    if (isPhone() && !multi) { setSel([key]); openSheet(card, key); return; }
    if (e.shiftKey && anchor) {
      const a = keys.indexOf(anchor), b = keys.indexOf(key);
      setSel(keys.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (e.ctrlKey || e.metaKey || multi) {
      const s = sel();
      if (s.has(key)) s.delete(key); else s.add(key);
      setSel(s); anchor = key;
    } else { setSel([key]); anchor = key; }
  });
  grid.addEventListener("dblclick", (e) => { const card = e.target.closest(".pe-page"); if (card && !isPhone()) act.edit(card.dataset.key); });
  grid.addEventListener("keydown", (e) => {
    const card = e.target.closest(".pe-page");
    if (!card) return;
    const keys = app.doc().pages.map((p) => p.key);
    const i = keys.indexOf(card.dataset.key);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns(), ArrowDown: columns(), Home: -i, End: keys.length - 1 - i }[e.key];
    const mod = e.ctrlKey || e.metaKey;
    if (step != null && e.altKey) { e.preventDefault(); focusKey = keys[i]; act.moveBy(e.key === "ArrowUp" || e.key === "ArrowDown" ? Math.sign(step) * columns() : step); return; }
    if (step != null) {
      e.preventDefault();
      const j = Math.max(0, Math.min(keys.length - 1, i + step));
      focusKey = keys[j];
      if (e.shiftKey) { const a = keys.indexOf(anchor || keys[i]); setSel(keys.slice(Math.min(a, j), Math.max(a, j) + 1)); }
      else renderFocus();
      refocus();
      return;
    }
    if (e.key === " ") { e.preventDefault(); const s = sel(); if (s.has(keys[i])) s.delete(keys[i]); else s.add(keys[i]); anchor = keys[i]; setSel(s); refocus(); }
    else if (e.key === "Enter") { e.preventDefault(); if (isPhone()) openSheet(card, keys[i]); else act.edit(keys[i]); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); act.remove(); }
    else if (e.key.toLowerCase() === "r" && !mod) { e.preventDefault(); act.rotate(e.shiftKey ? -90 : 90); refocus(); }
    else if (e.key.toLowerCase() === "d" && mod) { e.preventDefault(); act.duplicate(); }
    else if (e.key.toLowerCase() === "a" && mod) { e.preventDefault(); setSel(keys); refocus(); }
    else if (e.key === "Escape" && store.get().sel.length) { e.preventDefault(); setSel([]); refocus(); }
  });
  function renderFocus() {
    grid.querySelectorAll(".pe-page").forEach((c) => c.setAttribute("tabindex", c.dataset.key === focusKey ? "0" : "-1"));
  }

  // ── phone: bottom sheet with the page's actions ──
  function openSheet(card, key) {
    const n = app.doc().pages.findIndex((p) => p.key === key) + 1;
    const row = (ic, label, fn) => h("button", { type: "button", class: "pe-sheetbtn", role: "menuitem", onclick: () => { closePopover({ restoreFocus: false }); fn(); } }, icon(ic, { cls: "" }), h("span", {}, label));
    openPopover({
      id: "page", anchor: card, label: t("Page {n}", { n }), role: "menu", sheet: true,
      content: () => h("div", { class: "pe-sheetmenu" },
        h("div", { class: "m-pop-title", text: t("Page {n}", { n }) }),
        row("edit", t("Edit Page"), () => act.edit(key)),
        row("rotl", t("Rotate Left"), () => act.rotate(-90)),
        row("rotr", t("Rotate Right"), () => act.rotate(90)),
        row("left", t("Move Earlier"), () => act.moveBy(-1)),
        row("right", t("Move Later"), () => act.moveBy(1)),
        row("copy", t("Duplicate"), act.duplicate),
        row("extract", t("Extract Pages"), () => act.extract(card)),
        row("check", t("Select Several"), () => { multi = true; renderToolbar(); }),
        row("trash", t("Delete"), act.remove)),
    });
  }

  const unsub = store.subscribe((changed) => {
    if (changed.has("doc")) { renderGrid(); renderToolbar(); }
    else if (changed.has("sel")) { renderSelection(); renderToolbar(); }
  });
  let lastPhone = isPhone();
  const onResize = () => { if (isPhone() !== lastPhone) { lastPhone = isPhone(); renderGrid(); renderToolbar(); } };
  window.addEventListener("resize", onResize);
  renderToolbar();
  renderGrid();
  return {
    destroy() {
      unsub(); io.disconnect(); disposeDrag?.(); window.removeEventListener("resize", onResize);
      for (const j of jobs.values()) j.cancel();
      for (const c of canvases.values()) { forget(c); c.width = 0; }
    },
  };
}

// Extract: a range ("1-3, 5"), then download those pages as their own PDF or keep only them.
function openExtract(app, anchorEl, keys) {
  const d = app.doc();
  const idx = keys.map((k) => d.pages.findIndex((p) => p.key === k)).filter((i) => i >= 0);
  const input = h("input", { class: "m-input", type: "text", value: idx.length ? P.formatRange(idx) : `1-${d.pages.length}`, inputmode: "numeric", "data-autofocus": "", "aria-describedby": "pe-exhint" });
  const msg = h("p", { class: "m-hint", id: "pe-exhint", text: t("Pages 1 to {n}, e.g. 1-3, 5", { n: d.pages.length }) });
  const parse = () => {
    const r = P.parseRange(input.value, app.doc().pages.length);
    msg.textContent = r.ok ? t("Pages 1 to {n}, e.g. 1-3, 5", { n: app.doc().pages.length }) : t(r.error, { n: app.doc().pages.length });
    msg.classList.toggle("pe-err", !r.ok);
    return r;
  };
  const subset = (r) => { const cur = app.doc(); return r.indices.map((i) => cur.pages[i]); };
  openPopover({
    id: "extract", anchor: anchorEl, label: t("Extract Pages"), width: 320,
    content: (close) => h("form", { class: "pe-form", onsubmit: (e) => e.preventDefault() },
      h("div", { class: "m-pop-title", text: t("Extract Pages") }),
      h("label", { class: "m-field pe-pfield" }, h("span", { class: "m-label", text: t("Pages") }), input),
      msg,
      h("div", { class: "pe-endrow pe-endcol" },
        btn(t("Download as PDF"), async () => {
          const r = parse(); if (!r.ok) return;
          close();
          const cur = app.doc();
          await app.download({ ...cur, pages: subset(r) }, app.fileName().replace(/\.pdf$/, `-${P.formatRange(r.indices).replace(/[ ,]+/g, "_")}.pdf`));
        }, { iconName: "download" }),
        btn(t("Keep Only These"), () => {
          const r = parse(); if (!r.ok) return;
          close();
          const cur = app.doc();
          app.commit({ ...cur, pages: subset(r).map((p, i, arr) => (arr.indexOf(p) === i ? p : { ...p, key: P.newKey() })) }, "Keep Pages");
          app.store.set({ sel: [] });
          app.undoable(t("Other pages removed."));
        }, { variant: "ghost" }))),
  });
  input.addEventListener("input", parse);
}

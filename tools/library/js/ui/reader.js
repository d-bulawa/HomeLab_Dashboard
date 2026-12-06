// Reader: always fullscreen (fixed overlay, plus the Fullscreen API where the browser allows it).
// One shell (top bar, bottom bar with slider, options, auto-hiding controls, end card) and three
// engines: paged images (comics, PDF, fixed-layout EPUB), webtoon/continuous strip, and EPUB text
// (text-reader.js). The page background is always black (--reader-bg), also in the light theme.

import { h, icon, clear, seg, iconButton } from "./dom.js";
import { openPopover, closePopover, isOpen, toast } from "./popover.js";
import { t, tn } from "../i18n.js";
import * as S from "../settings.js";
import { pickMode, pickDirection, availableModes, doubleFits } from "../logic/mode.js";
import { buildSpreads, spreadIndexOf, fitSize, spreadSize, preloadPages } from "../logic/pages.js";
import { startPage, pageProgress, createDebouncer } from "../logic/progress.js";
import { createTextEngine } from "./text-reader.js";

const MODE_LABELS = { paged: "Paged", webtoon: "Webtoon", scroll: "Text" };

export function openReader(app, bookId, { onClosed } = {}) {
  let client = null;
  const root = h("div", { class: "lb-reader", role: "dialog", "aria-modal": "true", "aria-label": t("Reader"), tabindex: "-1", dataset: { bars: "on" } });
  const title = h("div", { class: "lb-rtitle" }, h("b", { text: t("Loading…") }), h("small", {}));
  const label = h("span", { class: "lb-rlabel", "aria-live": "polite" });
  const slider = h("input", { type: "range", class: "lb-slider", min: "1", max: "1", value: "1", "aria-label": t("Page") });
  const optBtn = iconButton("sliders", t("Reader Options"), () => openOptions(), { cls: "lb-rbtn" });
  const tocBtn = iconButton("toc", t("Contents"), () => engine?.openToc?.(tocBtn), { cls: "lb-rbtn" });
  tocBtn.hidden = true;
  const top = h("div", { class: "lb-rbar lb-rtop" },
    iconButton("x", t("Close Reader"), () => close(), { cls: "lb-rbtn" }), title, h("span", { class: "lb-flex" }), tocBtn, optBtn);
  const bottom = h("div", { class: "lb-rbar lb-rbottom" }, label, slider);
  const body = h("div", { class: "lb-rbody" });
  root.append(body, top, bottom);
  document.body.append(root);
  document.documentElement.classList.add("lb-noscroll");
  const prevFocus = document.activeElement;
  root.focus({ preventScroll: true });

  // Fullscreen API: entered while the click that opened the reader still counts as a user gesture.
  let wentFullscreen = false;
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: "hide" }).then(() => { wentFullscreen = true; }).catch(() => {});
    }
  } catch { /* not allowed */ }
  const onFs = () => { if (wentFullscreen && !document.fullscreenElement && alive) close(); };
  document.addEventListener("fullscreenchange", onFs);

  let alive = true, engine = null, book = null, series = null, pages = [], mode = null, nextBook;
  const prefs = S.readerPrefs();

  // ── controls auto-hide ──
  let barsTimer = null;
  function showBars(on = true, { stay = false } = {}) {
    root.dataset.bars = on ? "on" : "off";
    clearTimeout(barsTimer);
    if (on && !stay && S.readerPrefs().autoHide) barsTimer = setTimeout(() => { if (!isOpen("ropts") && !isOpen("toc") && !root.contains(document.activeElement?.closest?.(".lb-rbar") || null)) root.dataset.bars = "off"; }, 2800);
  }
  const toggleBars = () => showBars(root.dataset.bars !== "on");
  root.addEventListener("mousemove", (e) => { if (e.movementX || e.movementY) showBars(true); });
  [top, bottom].forEach((bar) => bar.addEventListener("focusin", () => showBars(true, { stay: true })));

  const shell = {
    root, body, slider, label, showBars, toggleBars,
    setTitle(a, b) { clear(title, h("b", { text: a }), h("small", { text: b || "" })); root.setAttribute("aria-label", `${t("Reader")}: ${a}${b ? `, ${b}` : ""}`); },
    setSlider(value, max, dir = "ltr") { slider.max = String(Math.max(1, max)); slider.value = String(value); slider.dir = dir; slider.disabled = max <= 1; },
    setLabel(text) { label.textContent = text; },
    close: () => close(),
    next: () => nextBook,
    openBook: (id) => app.openBook(id),
    backToSeries: () => close({ toSeries: true }),
  };

  // ── keys ──
  function onKey(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.("input, textarea, select") && e.key !== "Escape") return;
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    engine?.key?.(e);
  }
  document.addEventListener("keydown", onKey);

  // ── progress flush when the tab is hidden ──
  const onHide = () => { if (document.visibilityState === "hidden") engine?.flush?.(); };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);

  async function load() {
    try {
      client = await app.whenOnline();
      if (!alive) return;
      book = await client.book(bookId);
      if (!alive) return;
      series = app.store.get().series.find((s) => s.id === book.seriesId) || await client.series(book.seriesId).catch(() => null);
      shell.setTitle(book.seriesTitle, book.title !== book.seriesTitle ? book.title : "");
      client.nextBook(book.id).then((b) => { nextBook = b; }).catch(() => { nextBook = null; });
      if (book.mediaProfile !== "EPUB" || book.epubDivinaCompatible) pages = await client.pageList(book.id);
      if (!alive) return;
      mode = pickMode(book, { series, pages, bookMode: S.recall("book-modes", book.id), seriesMode: S.recall("series-modes", book.seriesId) });
      start();
    } catch (err) {
      if (!alive) return;
      clear(body, h("div", { class: "lb-rerror" }, h("p", { class: "m-notice", "data-level": "error", text: t("This book could not be opened: {msg}", { msg: err.message || String(err) }) }),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Close Reader"), onclick: () => close() })));
    }
  }

  function start(at) {
    engine?.destroy?.();
    root.dataset.mode = mode;
    tocBtn.hidden = mode !== "scroll";
    const ctx = { app, client, book, series, pages, shell, prefs: S.readerPrefs(), at };
    engine = mode === "scroll" ? createTextEngine(ctx) : mode === "webtoon" ? createStripEngine(ctx) : createPagedEngine(ctx);
    showBars(true);
  }

  function setMode(m) {
    if (m === mode) return;
    const at = engine?.position?.();
    engine?.flush?.();
    if (book.mediaProfile === "DIVINA") S.remember("series-modes", book.seriesId, m);
    else S.remember("book-modes", book.id, m);
    mode = m;
    start(at);
  }

  function openOptions() {
    showBars(true, { stay: true });
    const modes = availableModes(book || {});
    const ebook = book && book.mediaProfile !== "DIVINA";
    openPopover({
      id: "ropts", anchor: optBtn, label: t("Reader Options"), width: 340, onClose: () => showBars(true),
      content: () => h("div", { class: "lb-ropts" },
        modes.length > 1 ? h("div", { class: "m-row lb-prow" }, h("span", { text: t("Mode") }),
          seg(modes.map((m) => [m, t(m === "webtoon" && ebook ? "Continuous" : MODE_LABELS[m])]), mode, (m) => { closePopover(); setMode(m); }, t("Mode"))) : null,
        engine?.options?.() || null),
    });
  }

  function close({ silent = false, toSeries = false } = {}) {
    if (!alive) return undefined;
    alive = false;
    clearTimeout(barsTimer);
    closePopover({ restoreFocus: false });
    const written = Promise.resolve(engine?.flush?.()).catch(() => {});
    engine?.destroy?.();
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("fullscreenchange", onFs);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onHide);
    if (document.fullscreenElement && wentFullscreen) document.exitFullscreen?.().catch(() => {});
    root.remove();
    document.documentElement.classList.remove("lb-noscroll");
    written.then(() => app.refreshSoon());
    onClosed?.();
    if (!silent) app.closeReader(book?.seriesId);
    else if (toSeries) app.closeReader(book?.seriesId);
    if (prevFocus && document.contains(prevFocus)) prevFocus.focus?.({ preventScroll: true });
    return written;
  }

  load();
  return { bookId, close };
}

// ── shared: progress writer and end card ─────────────────────────────────────
function pageWriter(client, book) {
  const d = createDebouncer((p) => client.setPage(book.id, p.page, p.completed).catch((e) => toast(t("Progress not saved: {msg}", { msg: e.message }), { error: true })), 1200);
  d.seed(pageProgress(startPage(book), book.pagesCount));
  return { push: (page) => d.push(pageProgress(page, book.pagesCount || page)), flush: () => d.flush() };
}

function endCard(shell, book, { inline = false, onBack } = {}) {
  const nb = shell.next();
  return h("div", { class: inline ? "lb-endcard lb-endinline" : "lb-endcard", role: "group", "aria-label": t("End of Book") },
    h("span", { class: "lb-endico", "aria-hidden": "true" }, icon("check", { size: 26 })),
    h("b", { text: t("Finished {title}", { title: book.title }) }),
    nb ? h("button", { type: "button", class: "m-btn", onclick: () => shell.openBook(nb.id) }, icon("play"), t("Next Volume: {title}", { title: nb.title }))
      : h("span", { class: "lb-endnote", text: t("This was the last book of the series.") }),
    h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => shell.backToSeries() }, t("Back to Series")),
    onBack ? h("button", { type: "button", class: "lb-link lb-endback", text: t("Back to Last Page"), onclick: onBack }) : null);
}

// ── paged engine ──────────────────────────────────────────────────────────────
function createPagedEngine({ app, client, book, series, pages, shell, prefs, at }) {
  const stage = h("div", { class: "lb-stage", tabindex: "-1" });
  const spreadEl = h("div", { class: "lb-spread" });
  stage.append(spreadEl);
  clear(shell.body, stage);
  const writer = pageWriter(client, book);
  const dims = pages.map((p) => ({ w: p.w || 0, h: p.h || 0 }));
  let fit = prefs.fit;
  let layout = prefs.layout;
  let coverAlone = prefs.coverAlone;
  let dir = S.recall("series-dir", book.seriesId) || pickDirection(series, prefs.dir);
  let spreads = [], k = 0, ending = null, zoom = { s: 1, x: 0, y: 0 };
  const n = pages.length || book.pagesCount;
  const isDouble = () => layout === "double" || (layout === "auto" && doubleFits(stage.clientWidth || innerWidth, stage.clientHeight || innerHeight) && n > 2);

  function rebuild(keepPage) {
    spreads = buildSpreads(dims.length ? dims : Array.from({ length: n }, () => ({ w: 0, h: 0 })), { double: isDouble(), coverAlone });
    k = spreadIndexOf(spreads, Math.max(0, keepPage - 1));
  }
  const curPage = () => Math.max(...spreads[k]) + 1;

  function render() {
    const sp = spreads[k] || [0];
    const order = dir === "rtl" ? sp.slice().reverse() : sp;
    zoom = { s: 1, x: 0, y: 0 };
    spreadEl.style.transform = "";
    stage.dataset.zoom = "";
    clear(spreadEl, order.map((i) => {
      const img = h("img", { class: "lb-page", alt: t("Page {p}", { p: i + 1 }), draggable: "false", decoding: "async" });
      img.dataset.loading = "";
      client.pageUrl(book.id, i + 1).then((u) => { img.src = u; }).catch(() => { img.dataset.failed = ""; img.alt = t("Page {p} could not be loaded", { p: i + 1 }); });
      img.addEventListener("load", () => {
        delete img.dataset.loading;
        if (!dims[i]?.w) { dims[i] = { w: img.naturalWidth, h: img.naturalHeight }; size(); }
      });
      return img;
    }));
    size();
    stage.scrollTo(0, 0);
    const first = Math.min(...sp) + 1, last = Math.max(...sp) + 1;
    shell.setLabel(first === last ? t("{p} of {n}", { p: first, n }) : t("{a}–{b} of {n}", { a: first, b: last, n }));
    shell.setSlider(k + 1, spreads.length, dir);
    client.preload(book.id, preloadPages(spreads, k, 3));
    writer.push(curPage());
  }

  // Size the spread for the current fit; the page is scaled, never distorted.
  function size() {
    const sp = spreads[k] || [0];
    const ss = spreadSize(sp.map((i) => dims[i] || { w: 0, h: 0 }));
    const W = stage.clientWidth, H = stage.clientHeight;
    const r = ss.w ? fitSize(ss.w, ss.h, W, H, fit) : { w: Math.min(W, H / 1.5), h: H };
    spreadEl.style.width = `${r.w}px`;
    spreadEl.style.height = `${r.h}px`;
    const imgs = [...spreadEl.children];
    const order = dir === "rtl" ? sp.slice().reverse() : sp;
    imgs.forEach((img, j) => { const d = dims[order[j]]; img.style.width = d?.w && ss.h ? `${(d.w * (ss.h / d.h) / ss.w) * 100}%` : `${100 / imgs.length}%`; });
    stage.dataset.fit = fit;
  }

  function go(to) {
    if (ending) { ending.remove(); ending = null; }
    if (to >= spreads.length) { showEnd(); return; }
    k = Math.max(0, Math.min(spreads.length - 1, to));
    render();
  }
  function showEnd() {
    writer.push(n);
    writer.flush();
    ending = endCard(shell, book, { onBack: () => { ending?.remove(); ending = null; } });
    shell.body.append(ending);
    shell.showBars(true, { stay: true });
    ending.querySelector("button")?.focus({ preventScroll: true });
  }
  const next = () => go(k + 1);
  const prev = () => (ending ? (ending.remove(), ending = null) : go(k - 1));
  // Physical sides: in right-to-left books the next page is on the left.
  const leftAction = () => (dir === "rtl" ? next() : prev());
  const rightAction = () => (dir === "rtl" ? prev() : next());

  // ── zoom and pan (transform on the spread; origin top left) ──
  const scrolls = () => stage.scrollWidth > stage.clientWidth + 2 || stage.scrollHeight > stage.clientHeight + 2;
  function setZoom(s, cx, cy) {
    if (s <= 1) zoom = { s: 1, x: 0, y: 0 };
    else {
      const sr = stage.getBoundingClientRect();
      const ox = sr.left + spreadEl.offsetLeft, oy = sr.top + spreadEl.offsetTop;
      const px = (cx - ox - zoom.x) / zoom.s, py = (cy - oy - zoom.y) / zoom.s;
      zoom = { s, x: cx - ox - px * s, y: cy - oy - py * s };
      clampPan();
    }
    applyZoom();
  }
  function clampPan() {
    const ws = spreadEl.offsetWidth * zoom.s, hs = spreadEl.offsetHeight * zoom.s;
    const W = stage.clientWidth, H = stage.clientHeight, L = spreadEl.offsetLeft, T = spreadEl.offsetTop;
    zoom.x = ws <= W ? (W - ws) / 2 - L : Math.min(-L, Math.max(W - ws - L, zoom.x));
    zoom.y = hs <= H ? (H - hs) / 2 - T : Math.min(-T, Math.max(H - hs - T, zoom.y));
  }
  function applyZoom() {
    spreadEl.style.transform = zoom.s > 1 ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` : "";
    stage.dataset.zoom = zoom.s > 1 ? "on" : "";
  }

  // ── pointer: tap zones, swipe, double tap (center or while zoomed), pan ──
  let down = null, lastTap = 0, tapTimer = null;
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".lb-endcard")) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), zx: zoom.x, zy: zoom.y, id: e.pointerId, moved: false };
    if (zoom.s > 1) stage.setPointerCapture?.(e.pointerId);
  });
  stage.addEventListener("pointermove", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) down.moved = true;
    if (zoom.s > 1) { zoom.x = down.zx + dx; zoom.y = down.zy + dy; clampPan(); applyZoom(); }
  });
  stage.addEventListener("pointerup", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y, dt = performance.now() - down.t;
    const d = down; down = null;
    if (!d.moved) {
      const now = performance.now();
      const rect = stage.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / rect.width;
      const center = fx > 0.3 && fx < 0.7;
      if (zoom.s > 1 || center) {
        if (now - lastTap < 300 && (zoom.s > 1 || !scrolls())) { clearTimeout(tapTimer); lastTap = 0; setZoom(zoom.s > 1 ? 1 : 2.5, e.clientX, e.clientY); return; }
        lastTap = now;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => shell.toggleBars(), 300);
        return;
      }
      lastTap = 0;
      if (fx <= 0.3) leftAction(); else rightAction();
      return;
    }
    if (zoom.s === 1 && stage.scrollWidth <= stage.clientWidth + 2 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 700) {
      if (dx < 0) rightAction(); else leftAction();
    }
  });
  stage.addEventListener("pointercancel", () => { down = null; });
  stage.addEventListener("dblclick", (e) => e.preventDefault());

  shell.slider.oninput = () => { const v = Number(shell.slider.value) - 1; const sp = spreads[v]; if (sp) shell.setLabel(t("Go to {p}", { p: Math.min(...sp) + 1 })); };
  shell.slider.onchange = () => go(Number(shell.slider.value) - 1);

  const onResize = () => { const p = curPage(); const before = isDouble(); rebuild(p); render(); return before; };
  let rt = null;
  const resizeHandler = () => { clearTimeout(rt); rt = setTimeout(onResize, 100); };
  window.addEventListener("resize", resizeHandler);

  rebuild(at?.page || startPage(book));
  render();

  return {
    key(e) {
      const k2 = e.key;
      if (k2 === "ArrowRight") { e.preventDefault(); rightAction(); }
      else if (k2 === "ArrowLeft") { e.preventDefault(); leftAction(); }
      else if (k2 === " " || k2 === "PageDown") { if (fit === "width" && stage.scrollTop + stage.clientHeight < stage.scrollHeight - 4) return; e.preventDefault(); next(); }
      else if (k2 === "PageUp") { e.preventDefault(); prev(); }
      else if (k2 === "Home") { e.preventDefault(); go(0); }
      else if (k2 === "End") { e.preventDefault(); go(spreads.length - 1); }
    },
    position: () => ({ page: curPage() }),
    options() {
      const row = (label, control) => h("div", { class: "m-row lb-prow" }, h("span", { text: label }), control);
      const savePref = (patch) => S.setJson("reader", { ...S.readerPrefs(), ...patch });
      const cover = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(coverAlone), "aria-label": t("Cover Alone"),
        onclick: () => { coverAlone = !coverAlone; cover.setAttribute("aria-checked", String(coverAlone)); savePref({ coverAlone }); const p = curPage(); rebuild(p); render(); } });
      return h("div", {},
        row(t("Fit"), seg([["screen", t("Screen")], ["width", t("Width")], ["height", t("Height")]], fit, (v) => { fit = v; savePref({ fit: v }); render(); }, t("Fit"))),
        row(t("Pages"), seg([["auto", t("Auto")], ["single", t("Single")], ["double", t("Double")]], layout, (v) => { layout = v; savePref({ layout: v }); const p = curPage(); rebuild(p); render(); }, t("Pages"))),
        row(t("Cover Alone"), cover),
        row(t("Direction"), seg([["ltr", t("L to R")], ["rtl", t("R to L")]], dir, (v) => { dir = v; S.remember("series-dir", book.seriesId, v); render(); }, t("Direction"))),
        h("p", { class: "lb-note", text: t("Tap the left or right edge to turn pages, the middle to show the controls. Double tap zooms.") }));
    },
    flush: () => writer.flush(),
    destroy() { window.removeEventListener("resize", resizeHandler); clearTimeout(tapTimer); shell.slider.oninput = shell.slider.onchange = null; },
  };
}

// ── webtoon / continuous strip ────────────────────────────────────────────────
function createStripEngine({ client, book, pages, shell, at }) {
  const strip = h("div", { class: "lb-strip", tabindex: "-1" });
  const col = h("div", { class: "lb-stripcol" });
  strip.append(col);
  clear(shell.body, strip);
  const writer = pageWriter(client, book);
  const n = pages.length || book.pagesCount;
  const items = Array.from({ length: n }, (_, i) => {
    const p = pages[i] || {};
    const ratio = p.w && p.h ? p.h / p.w : 1.5;
    const img = h("img", { class: "lb-strippage", alt: t("Page {p}", { p: i + 1 }), draggable: "false", decoding: "async" });
    const box = h("div", { class: "lb-stripitem", dataset: { i: String(i) }, style: { aspectRatio: `1 / ${ratio}` } }, img);
    col.append(box);
    return { box, img, loaded: false };
  });
  const end = endCard(shell, book, { inline: true });
  col.append(end);

  // Load images near the viewport, drop them far away (the page cache stays small on phones).
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const it = items[Number(en.target.dataset.i)];
      if (en.isIntersecting && !it.loaded) {
        it.loaded = true;
        client.pageUrl(book.id, Number(en.target.dataset.i) + 1).then((u) => { if (it.loaded) it.img.src = u; }).catch(() => { it.img.alt = t("Page {p} could not be loaded", { p: Number(en.target.dataset.i) + 1 }); });
      } else if (!en.isIntersecting && it.loaded) { it.loaded = false; it.img.removeAttribute("src"); }
    }
  }, { root: strip, rootMargin: "1600px 0px" });
  items.forEach((it) => io.observe(it.box));
  const endIo = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { writer.push(n); writer.flush(); } }, { root: strip, threshold: 0.6 });
  endIo.observe(end);

  let cur = 0, frame = 0;
  function onScroll() {
    frame = 0;
    const mid = strip.scrollTop + strip.clientHeight * 0.35;
    let i = cur;
    while (i < n - 1 && items[i + 1].box.offsetTop <= mid) i++;
    while (i > 0 && items[i].box.offsetTop > mid) i--;
    if (i !== cur) { cur = i; update(); }
  }
  function update() {
    shell.setLabel(t("{p} of {n}", { p: cur + 1, n }));
    shell.setSlider(cur + 1, n);
    writer.push(cur + 1);
  }
  strip.addEventListener("scroll", () => { if (!frame) frame = requestAnimationFrame(onScroll); }, { passive: true });
  let down = null;
  strip.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  strip.addEventListener("pointerup", (e) => {
    if (!down || e.target.closest(".lb-endcard")) { down = null; return; }
    const moved = Math.abs(e.clientX - down.x) > 8 || Math.abs(e.clientY - down.y) > 8;
    if (!moved && performance.now() - down.t < 400) shell.toggleBars();
    down = null;
  });
  const jump = (i) => { cur = Math.max(0, Math.min(n - 1, i)); strip.scrollTop = items[cur].box.offsetTop; update(); };
  shell.slider.oninput = () => shell.setLabel(t("Go to {p}", { p: shell.slider.value }));
  shell.slider.onchange = () => jump(Number(shell.slider.value) - 1);

  const startAt = (at?.page || startPage(book)) - 1;
  requestAnimationFrame(() => { jump(startAt); writer.flush(); });
  writer.push(startAt + 1);

  return {
    key(e) {
      const step = strip.clientHeight * 0.85;
      if (e.key === "ArrowDown" || e.key === " " || e.key === "PageDown") { e.preventDefault(); strip.scrollBy({ top: e.shiftKey && e.key === " " ? -step : step, behavior: "smooth" }); }
      else if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); strip.scrollBy({ top: -step, behavior: "smooth" }); }
      else if (e.key === "Home") { e.preventDefault(); jump(0); }
      else if (e.key === "End") { e.preventDefault(); strip.scrollTop = strip.scrollHeight; }
    },
    position: () => ({ page: cur + 1 }),
    options: () => h("p", { class: "lb-note", text: t("Scroll down to read. Tap to show or hide the controls.") }),
    flush: () => writer.flush(),
    destroy() { io.disconnect(); endIo.disconnect(); cancelAnimationFrame(frame); shell.slider.oninput = shell.slider.onchange = null; },
  };
}

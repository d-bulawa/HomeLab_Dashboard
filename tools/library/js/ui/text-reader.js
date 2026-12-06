// EPUB text engine: endless scrolling through the chapters Komga unpacks (WebPub manifest +
// /resource/), with font size, line spacing, Light/Dark/Sepia paper and a table of contents.
// No EPUB library: Komga already serves every chapter as XHTML, so the reader fetches them with
// the auth header, keeps only safe elements (no scripts, styles, event handlers or publisher CSS)
// and loads images as blob URLs. Progress goes to Komga's Readium progression endpoint, which the
// Komga web reader and apps share.

import { h, clear, seg, icon } from "./dom.js";
import { openPopover, closePopover, toast } from "./popover.js";
import { t } from "../i18n.js";
import * as S from "../settings.js";
import { isDark } from "../../../shared/prefs.js";
import { epubProgression, locateChapter, totalOf, createDebouncer, snapToPosition } from "../logic/progress.js";

const KEEP = new Set(["p", "div", "span", "h1", "h2", "h3", "h4", "h5", "h6", "em", "strong", "b", "i", "u", "s", "sub", "sup", "small", "br", "hr",
  "blockquote", "pre", "code", "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "figure", "figcaption",
  "img", "a", "section", "article", "aside", "header", "footer", "nav", "main", "abbr", "cite", "q", "mark", "time", "ruby", "rt", "rp", "del", "ins"]);
const DROP = new Set(["script", "style", "link", "meta", "title", "head", "iframe", "object", "embed", "form", "input", "button", "select", "textarea", "video", "audio", "source", "canvas", "noscript", "template", "base"]);
const ATTRS = { "*": ["id", "lang", "dir", "title"], a: ["href"], img: ["src", "alt", "width", "height"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan"], ol: ["start"] };

const tail = (u) => decodeURIComponent(String(u).split("#")[0]).replace(/^.*\/resource\//, "");

/** Copy a parsed chapter into fresh, safe nodes. Ids get a prefix so they cannot clash with the page. */
export function sanitize(srcRoot, { resolve, onImage }) {
  const out = document.createDocumentFragment();
  const walk = (node, parent) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { parent.append(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if (DROP.has(tag)) continue;
      if (tag === "svg") {   // SVG covers: keep the referenced image only
        const im = n.querySelector("image");
        const href = im && (im.getAttribute("href") || im.getAttributeNS("http://www.w3.org/1999/xlink", "href"));
        if (href) { const img = document.createElement("img"); img.alt = ""; onImage(img, resolve(href)); parent.append(img); }
        continue;
      }
      if (!KEEP.has(tag)) { walk(n, parent); continue; }
      const el = document.createElement(tag);
      for (const a of [...(ATTRS["*"] || []), ...(ATTRS[tag] || [])]) {
        const v = n.getAttribute(a);
        if (v == null) continue;
        if (a === "id") el.id = `lbx-${v}`;
        else if (tag === "img" && a === "src") onImage(el, resolve(v));
        else if (tag === "a" && a === "href") {
          if (/^\s*(javascript|data|vbscript):/i.test(v)) continue;
          const abs = resolve(v);
          if (/^https?:/i.test(v)) { el.href = v; el.target = "_blank"; el.rel = "noopener noreferrer"; }
          else { el.href = "#"; el.dataset.href = abs; }
        } else el.setAttribute(a, v);
      }
      walk(n, el);
      parent.append(el);
    }
  };
  walk(srcRoot, out);
  return out;
}

function parse(text) {
  let doc = new DOMParser().parseFromString(text, "application/xhtml+xml");
  if (doc.querySelector("parsererror")) doc = new DOMParser().parseFromString(text, "text/html");
  return doc.body || doc.documentElement;
}

export function createTextEngine({ app, client, book, shell, at }) {
  const scroller = h("div", { class: "lb-textscroll", tabindex: "-1" });
  const col = h("article", { class: "lb-textcol" });
  scroller.append(col);
  clear(shell.body, h("div", { class: "lb-textwrap" }, scroller));
  let prefs = S.textPrefs();
  let manifest = null, order = [], positions = [], loaded = new Map(), busy = false, alive = true, cur = { index: 0, progression: 0 };

  const writer = createDebouncer((loc) => client.putProgression(book.id, epubProgression(loc, client.device)).catch((e) => toast(t("Progress not saved: {msg}", { msg: e.message }), { error: true })), 2000);

  function applyPrefs() {
    const paper = prefs.paper === "auto" ? (isDark() ? "dark" : "light") : prefs.paper;
    shell.body.dataset.paper = paper;
    col.style.setProperty("--lb-fs", `${(18 * prefs.size) / 100}px`);
    col.style.setProperty("--lb-lh", String(prefs.leading));
  }

  async function chapterNode(i) {
    const href = order[i].href;
    const text = await client.resourceText(href);
    const resolve = (rel) => { try { return new URL(rel, href).href; } catch { return rel; } };
    const frag = sanitize(parse(text), {
      resolve,
      onImage: (img, src) => { img.loading = "lazy"; client.resourceUrl(src).then((u) => { img.src = u; }).catch(() => { img.alt = img.alt || t("Image"); }); },
    });
    const sec = h("section", { class: "lb-chapter", dataset: { i: String(i) } });
    sec.append(frag);
    return sec;
  }

  async function ensure(i, where) {
    if (i < 0 || i >= order.length || loaded.has(i)) return;
    loaded.set(i, null);
    try {
      const sec = await chapterNode(i);
      if (!alive) return;
      loaded.set(i, sec);
      if (where === "before") {
        const before = scroller.scrollHeight;
        col.prepend(sec);
        scroller.scrollTop += scroller.scrollHeight - before;   // keep the reading position
      } else col.append(sec);
    } catch (err) {
      loaded.delete(i);
      toast(t("Chapter could not be loaded: {msg}", { msg: err.message }), { error: true });
    }
  }

  async function jump(index, progression = 0, fragment = null) {
    busy = true;
    loaded.clear();
    clear(col, h("div", { class: "lb-textloading", text: t("Loading…") }));
    await ensure(index);
    if (!alive) return;
    col.querySelector(".lb-textloading")?.remove();
    await ensure(index + 1);
    const sec = loaded.get(index);
    requestAnimationFrame(() => {
      const target = fragment && sec?.querySelector(`#lbx-${CSS.escape(fragment)}`);
      scroller.scrollTop = target ? target.offsetTop - 24 : (sec ? sec.offsetTop + sec.offsetHeight * progression : 0);
      busy = false;
      track();
    });
  }

  let frame = 0;
  function track() {
    frame = 0;
    if (busy) return;
    const y = scroller.scrollTop + scroller.clientHeight * 0.3;
    const secs = [...col.querySelectorAll(".lb-chapter")];
    const sec = secs.find((s) => s.offsetTop + s.offsetHeight > y) || secs[secs.length - 1];
    if (!sec) return;
    const index = Number(sec.dataset.i);
    const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4 && index === order.length - 1;
    const progression = atEnd ? 1 : Math.max(0, Math.min(1, (y - sec.offsetTop) / Math.max(1, sec.offsetHeight)));
    cur = { index, progression };
    const total = totalOf(index, progression, order.length);
    shell.setLabel(t("Chapter {c} of {n} · {p}%", { c: index + 1, n: order.length, p: Math.round(total * 100) }));
    shell.setSlider(Math.round(total * 1000), 1000);
    const here = { href: tail(order[index].href), type: order[index].type || "application/xhtml+xml", progression, totalProgression: total };
    writer.push(snapToPosition(positions, here, atEnd) || here);
    // Load neighbours near the edges.
    if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 1600) ensure(Math.max(...loaded.keys()) + 1);
    if (scroller.scrollTop < 900) ensure(Math.min(...loaded.keys()) - 1, "before");
  }
  scroller.addEventListener("scroll", () => { if (!frame) frame = requestAnimationFrame(track); }, { passive: true });

  // Taps toggle the controls; internal links jump to their chapter.
  let down = null;
  scroller.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  scroller.addEventListener("pointerup", (e) => {
    const d = down; down = null;
    if (!d || e.target.closest("a")) return;
    if (Math.abs(e.clientX - d.x) < 8 && Math.abs(e.clientY - d.y) < 8 && performance.now() - d.t < 400 && !getSelection()?.toString()) shell.toggleBars();
  });
  scroller.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-href]");
    if (!a) return;
    e.preventDefault();
    const [file, frag] = a.dataset.href.split("#");
    const i = order.findIndex((r) => tail(r.href) === tail(file));
    if (i >= 0) jump(i, 0, frag || null);
  });

  shell.slider.oninput = () => shell.setLabel(t("Go to {p}%", { p: Math.round(Number(shell.slider.value) / 10) }));
  shell.slider.onchange = () => {
    const total = Number(shell.slider.value) / 1000;
    const x = total * order.length;
    const i = Math.min(order.length - 1, Math.floor(x));
    jump(i, x - i);
  };

  async function init() {
    applyPrefs();
    try {
      manifest = await client.manifest(book.id);
      order = manifest.readingOrder;
      positions = await client.positions(book.id).catch(() => []);
      if (!order.length) throw new Error(t("The book has no chapters."));
      let start = { index: 0, progression: 0 };
      if (at?.chapter != null) start = { index: at.chapter, progression: at.progression || 0 };
      else {
        const saved = await client.getProgression(book.id).catch(() => null);
        if (saved?.locator?.href) start = locateChapter(order, saved.locator);
        else if (book.page > 0 && book.pagesCount && !book.completed) { const x = (book.page / book.pagesCount) * order.length; start = { index: Math.min(order.length - 1, Math.floor(x)), progression: x % 1 }; }
      }
      if (book.completed && at?.chapter == null) start = { index: 0, progression: 0 };
      const first = { href: tail(order[start.index].href), type: order[start.index].type || "application/xhtml+xml", progression: start.progression, totalProgression: totalOf(start.index, start.progression, order.length) };
      writer.seed(snapToPosition(positions, first) || first);
      await jump(start.index, start.progression);
    } catch (err) {
      clear(col, h("p", { class: "m-notice", "data-level": "error", text: t("This book could not be opened: {msg}", { msg: err.message || String(err) }) }));
    }
  }

  function openToc(anchor) {
    shell.showBars(true, { stay: true });
    const toc = manifest?.toc?.length ? manifest.toc : order.map((r, i) => ({ title: t("Chapter {c}", { c: i + 1 }), href: r.href, depth: 0 }));
    openPopover({
      id: "toc", anchor, label: t("Contents"), width: 320, onClose: () => shell.showBars(true),
      content: (close) => h("div", { class: "lb-menu lb-toc", role: "menu" },
        h("div", { class: "m-pop-title", text: t("Contents") }),
        toc.map((e) => {
          const i = order.findIndex((r) => tail(r.href) === tail(e.href));
          return h("button", { type: "button", class: "lb-menuitem m-row", role: "menuitem", style: { paddingLeft: `${12 + e.depth * 16}px` },
            "aria-current": String(i === cur.index && !e.depth), onclick: () => { close(); if (i >= 0) jump(i, 0, String(e.href).split("#")[1] || null); } },
          h("span", { text: e.title || t("Untitled") }));
        })),
    });
  }

  function restyle(patch) {
    const keep = { ...cur };
    prefs = { ...prefs, ...patch };
    S.setJson("text", prefs);
    applyPrefs();
    const sec = loaded.get(keep.index);
    if (sec) requestAnimationFrame(() => { busy = true; scroller.scrollTop = sec.offsetTop + sec.offsetHeight * keep.progression - scroller.clientHeight * 0.3; busy = false; });
  }

  init();

  return {
    openToc,
    key(e) {
      const step = scroller.clientHeight * 0.85;
      if (e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)) { e.preventDefault(); scroller.scrollBy({ top: step, behavior: "smooth" }); }
      else if (e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey)) { e.preventDefault(); scroller.scrollBy({ top: -step, behavior: "smooth" }); }
    },
    position: () => ({ chapter: cur.index, progression: cur.progression, page: book.pagesCount ? Math.max(1, Math.round(totalOf(cur.index, cur.progression, order.length) * book.pagesCount)) : 1 }),
    options() {
      const row = (label, control) => h("div", { class: "m-row lb-prow" }, h("span", { text: label }), control);
      const val = h("output", { class: "lb-stepval", text: `${prefs.size} %` });
      const step = (d) => { const size = Math.max(70, Math.min(220, prefs.size + d)); val.textContent = `${size} %`; restyle({ size }); };
      return h("div", {},
        row(t("Text Size"), h("div", { class: "m-stepper" },
          h("button", { type: "button", "aria-label": t("Smaller Text"), onclick: () => step(-10) }, icon("chevronLeft", { cls: "" })), val,
          h("button", { type: "button", "aria-label": t("Larger Text"), onclick: () => step(10) }, icon("chevronRight", { cls: "" })))),
        row(t("Line Spacing"), seg([["1.4", "1.4"], ["1.6", "1.6"], ["1.8", "1.8"], ["2", "2.0"]], String(prefs.leading), (v) => restyle({ leading: Number(v) }), t("Line Spacing"))),
        row(t("Paper"), seg([["auto", t("Auto")], ["light", t("Light")], ["dark", t("Dark")], ["sepia", t("Sepia")]], prefs.paper, (v) => restyle({ paper: v }), t("Paper"))));
    },
    flush: () => writer.flush(),
    destroy() { alive = false; cancelAnimationFrame(frame); shell.slider.oninput = shell.slider.onchange = null; closePopover({ restoreFocus: false }); },
  };
}

// Tree view: lays out the visible people, renders only what is on screen (culling),
// switches level of detail with the zoom (far: dot + first name, mid: photo + first name,
// near: photo, name and dates), draws the connector lines, the era rail at the right
// edge, the zoom stack and the minimap. Arrow keys move between people.

import { h, icon, iconButton, clear, isPhone } from "../ui/dom.js";
import { layoutTree, NODE_W, NODE_H, ROW_H } from "./layout.js";
import { Viewport } from "./viewport.js";
import { focusSet, relationLabel, collapsedHidden } from "../model/focus.js";
import { displayName, firstName, multipleBirthOf, isDeceased, parentsOf, childrenOf } from "../model/model.js";
import { sortKey, yearOf } from "../model/dates.js";
import { spanInfo } from "../model/events.js";
import { photo, lifeYears } from "../ui/person.js";
import { t, tn, getLang } from "../i18n.js";

const NEAR = 0.7, FAR = 0.42, NAMES_MIN = 0.2;
const SVGNS = "http://www.w3.org/2000/svg";

export function mountTree(app, root) {
  const { store } = app;
  const world = h("div", { class: "fam-world" });
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("class", "m-edges");
  svg.setAttribute("aria-hidden", "true");
  const edgeLayer = document.createElementNS(SVGNS, "g");
  svg.append(edgeLayer);
  const unionLayer = h("div", { class: "fam-layer", "aria-hidden": "true" });
  const labelLayer = h("div", { class: "fam-layer", "aria-hidden": "true" });
  const nodeLayer = h("div", { class: "fam-layer", role: "group" });
  const addLayer = h("div", { class: "fam-layer" });
  const foldLayer = h("div", { class: "fam-layer" });
  world.append(svg, unionLayer, labelLayer, nodeLayer, foldLayer, addLayer);

  const era = h("div", { class: "m-era", "aria-hidden": "true" });
  const zoomLevel = h("div", { class: "m-zoom-level", "aria-live": "off" });
  const zoom = h("div", { class: "m-zoom fam-zoom", role: "toolbar", "aria-label": t("Zoom") },
    iconButton("plus", t("Zoom in"), () => vp.zoomBy(1.3, undefined, undefined, { animate: true }), { size: "sm" }),
    zoomLevel,
    iconButton("minus", t("Zoom out"), () => vp.zoomBy(1 / 1.3, undefined, undefined, { animate: true }), { size: "sm" }),
    iconButton("fit", t("Show everything"), () => fitAll(true), { size: "sm" }),
    iconButton("target", t("Go to home person"), () => goHome(), { size: "sm" }));
  const mmCanvas = h("canvas", { "aria-hidden": "true" });
  const mmView = h("div", { class: "m-minimap-view" });
  const minimap = h("div", { class: "m-minimap fam-minimap", role: "img", "aria-label": t("Overview of the whole tree") }, mmCanvas, mmView);
  const count = h("div", { class: "fam-count", "aria-live": "polite" });
  const help = h("p", { id: "fam-tree-help", class: "fam-sr" }, t("Arrow keys move between people, Enter opens details, plus and minus zoom. The list view shows the same people as a list."));
  const vpEl = h("div", { class: "m-viewport fam-viewport", tabindex: "-1", "aria-describedby": "fam-tree-help" }, era, world);
  clear(root, h("section", { class: "fam-treewrap", "aria-label": t("Family tree") }, vpEl, zoom, minimap, count, help));

  const vp = new Viewport(vpEl);
  let L = null, focus = null, lod = null, firstFit = true;
  let fold = { hidden: new Set(), count: new Map() };
  const foldEls = new Map();
  const nodeEls = new Map(), edgeEls = new Map(), unionEls = new Map(), labelEls = new Map();
  let roving = null;

  // ── layout ──
  function relayout() {
    const s = store.get();
    const tree = app.ctl?.tree;
    if (!tree || !Object.keys(tree.people).length) { L = null; clearAll(); return; }
    const centerId = focusCenter();
    focus = focusSet(app.ctl.ix, centerId, { scope: s.scope, ext: s.ext });
    const keep = s.selected && L?.nodes.get(s.selected);
    const before = keep ? { x: keep.x, y: keep.y } : null;
    fold = collapsedHidden(app.ctl.ix, s.collapsed, tree.meta.homeId);
    let visible = s.others === "hide" ? focus : null;
    if (fold.hidden.size) visible = new Set([...(visible || Object.keys(tree.people))].filter((id) => !fold.hidden.has(id)));
    L = layoutTree(tree, { visible, homeId: tree.meta.homeId });
    clear(foldLayer); foldEls.clear();
    for (const el of nodeEls.values()) el.remove();
    nodeEls.clear(); clearEdges();
    if (firstFit) { firstFit = false; initialView(); }
    else if (before && L.nodes.get(s.selected)) {
      const n = L.nodes.get(s.selected);
      vp.set({ x: vp.v.x - (n.x - before.x) * vp.v.s, y: vp.v.y - (n.y - before.y) * vp.v.s });
    }
    renderCount();
    draw();
  }
  function clearAll() { for (const m of [nodeEls, edgeEls, unionEls, labelEls]) { for (const el of m.values()) el.remove(); m.clear(); } clear(era); }
  function clearEdges() { for (const m of [edgeEls, unionEls, labelEls]) { for (const el of m.values()) el.remove(); m.clear(); } }

  const focusCenter = () => { const s = store.get(); const tr = app.ctl?.tree; return (s.focusId && tr.people[s.focusId]) ? s.focusId : tr.meta.homeId; };
  const inFocus = (id) => !focus || focus.has(id);

  function initialView() {
    // show the focus family, readable
    const ids = focus ? [...focus].filter((id) => L.nodes.has(id)) : [...L.nodes.keys()];
    if (!ids.length) return fitAll(false);
    const b = boundsOf(ids);
    vp.fit(b, { pad: 60, max: 1, padRight: isPhone() ? 0 : 150, padTop: 30 });
  }
  function boundsOf(ids) {
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const id of ids) { const n = L.nodes.get(id); b.minX = Math.min(b.minX, n.x - NODE_W / 2); b.maxX = Math.max(b.maxX, n.x + NODE_W / 2); b.minY = Math.min(b.minY, n.y - NODE_H / 2); b.maxY = Math.max(b.maxY, n.y + NODE_H / 2); }
    return b;
  }
  function fitAll(animate) { if (L) vp.fit(L.bounds, { pad: 40, max: 1, animate, padRight: isPhone() ? 0 : 150 }); }
  function goHome() { const id = app.ctl?.tree?.meta.homeId; if (id) centerOn(id, { zoom: Math.max(vp.v.s, 0.9) }); }

  function centerOn(id, { zoom: z } = {}) {
    const n = L?.nodes.get(id);
    if (!n) return false;
    vp.centerOn(n.x, n.y, z ?? Math.max(vp.v.s, 0.75));
    return true;
  }

  // ── drawing ──
  function draw() {
    const { x, y, s } = vp.v;
    world.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    world.style.setProperty("--inv", String(1 / s));
    zoomLevel.textContent = `${Math.round(s * 100)}%`;
    if (!L) return;
    const nextLod = s >= NEAR ? "near" : s >= FAR ? "mid" : "far";
    if (nextLod !== lod) { lod = nextLod; for (const el of nodeEls.values()) el.remove(); nodeEls.clear(); for (const el of labelEls.values()) el.remove(); labelEls.clear(); }
    vpEl.dataset.lod = lod;
    vpEl.classList.toggle("fam-nonames", s < NAMES_MIN);
    const r = vp.worldRect(240);
    const sel = store.get().selected;
    const home = app.ctl?.tree.meta.homeId;
    const others = store.get().others;

    // nodes
    const seen = new Set();
    for (const n of L.nodes.values()) {
      if (n.x + NODE_W < r.minX || n.x - NODE_W > r.maxX || n.y + ROW_H / 2 < r.minY || n.y - ROW_H / 2 > r.maxY) continue;
      seen.add(n.id);
      let el = nodeEls.get(n.id);
      if (!el) { el = nodeEl(n.id); nodeEls.set(n.id, el); nodeLayer.append(el); }
      placeNode(el, n, s);
      el.setAttribute("aria-selected", String(sel === n.id));
      el.toggleAttribute("data-home", home === n.id);
      el.toggleAttribute("data-dim", !inFocus(n.id) && others === "dim" && sel !== n.id);
      el.tabIndex = n.id === rovingId() ? 0 : -1;
    }
    for (const [id, el] of nodeEls) if (!seen.has(id)) { if (el.contains(document.activeElement)) continue; el.remove(); nodeEls.delete(id); }

    // edges and union dots
    const seenE = new Set();
    for (const e of L.edges) {
      if (e.box.maxX < r.minX || e.box.minX > r.maxX || e.box.maxY < r.minY || e.box.minY > r.maxY) continue;
      seenE.add(e.id);
      let p = edgeEls.get(e.id);
      if (!p) { p = document.createElementNS(SVGNS, "path"); p.setAttribute("class", "m-edge"); p.setAttribute("vector-effect", "non-scaling-stroke"); edgeEls.set(e.id, p); edgeLayer.append(p); }
      p.setAttribute("d", e.d);
      const kind = e.type === "partner" ? (e.kind === "married" ? "" : e.kind === "divorced" ? "divorced" : "partner") : (e.kind === "biological" ? "" : e.kind);
      if (kind) p.dataset.kind = kind; else delete p.dataset.kind;
      const ends = e.type === "partner" ? [e.a, e.b] : [e.child, ...e.parents];
      const foc = !!focus && ends.every((id) => focus.has(id)) && ends.includes(focusCenter());
      p.toggleAttribute("data-focus", foc && e.type === "child" ? true : foc);
      p.toggleAttribute("data-dim", !!focus && others === "dim" && !ends.every(inFocus));
    }
    for (const [id, el] of edgeEls) if (!seenE.has(id)) { el.remove(); edgeEls.delete(id); }

    const seenU = new Set();
    for (const u of L.unions.values()) {
      if (u.x < r.minX || u.x > r.maxX || u.y < r.minY || u.y > r.maxY) continue;
      seenU.add(u.id);
      let el = unionEls.get(u.id);
      if (!el) { el = h("i", { class: "m-union" }); unionEls.set(u.id, el); unionLayer.append(el); }
      el.style.transform = `translate(${u.x}px, ${u.y}px) scale(${Math.min(1.6, 1 / s)})`;
      if (u.kind === "divorced") el.dataset.kind = "divorced"; else delete el.dataset.kind;
      el.toggleAttribute("data-focus", !!focus && u.partners.every((p) => focus.has(p)) && u.partners.includes(focusCenter()));
      el.toggleAttribute("data-dim", !!focus && others === "dim" && !u.partners.every(inFocus));
    }
    for (const [id, el] of unionEls) if (!seenU.has(id)) { el.remove(); unionEls.delete(id); }

    drawLabels(r, s);
    drawFold(r, s);
    drawAdd(s);
    drawEra();
    drawMinimap();
  }

  function rovingId() {
    const s = store.get();
    if (roving && L.nodes.has(roving)) return roving;
    if (s.selected && L.nodes.has(s.selected)) return s.selected;
    const home = app.ctl?.tree.meta.homeId;
    return L.nodes.has(home) ? home : L.nodes.keys().next().value;
  }

  function nodeEl(id) {
    const p = app.ctl?.tree.people[id];
    const rel = relationLabel(app.ctl.ix, app.ctl?.tree.meta.homeId, id);
    const years = lifeYears(p);
    const label = [displayName(p), years, rel ? t(rel) : "", isDeceased(p) && !years ? t("deceased") : ""].filter(Boolean).join(", ");
    const el = h("button", {
      type: "button", class: "m-person", "data-lod": lod, "data-id": id, "aria-label": label,
      "data-deceased": isDeceased(p) || null,
      onclick: () => app.select(id, { open: true }),
      onfocus: () => { roving = id; },
    });
    if (app.ctl?.tree.meta.homeId === id && lod !== "far") el.append(h("span", { class: "m-person-badge", "aria-hidden": "true" }, t("Home")));
    el.append(photo(app.ctl, p));
    const name = lod === "near" ? displayName(p) : firstName(p);
    el.append(h("span", { class: "m-person-text" }, h("span", { class: "m-person-name" }, name), lod === "near" ? h("span", { class: "m-person-dates" }, years) : null));
    return el;
  }

  function placeNode(el, n, s) {
    if (lod === "near") el.style.transform = `translate(${n.x - NODE_W / 2}px, ${n.y - NODE_H / 2}px)`;
    else if (lod === "mid") { const f = 0.85 / s; el.style.transform = `translate(${n.x - 52}px, ${n.y - 46}px) scale(${f})`; }
    else { const f = 1 / s; el.style.transform = `translate(${n.x - 40}px, ${n.y - 11}px) scale(${f})`; }
  }

  function drawLabels(r, s) {
    const want = new Map();
    if (lod !== "far") {
      for (const e of L.edges) {
        if (e.type === "child" && e.kind !== "biological" && e.label) {
          want.set(e.id, { x: e.label.x, y: e.label.y + (lod === "mid" ? -6 : 0), text: t(e.kind === "adopted" ? "Adopted" : e.kind === "foster" ? "Foster" : "Step") });
        } else if (e.type === "child" && e.kind !== "biological") {
          const cn = L.nodes.get(e.child);
          want.set(e.id, { x: cn.x, y: e.barY + (cn.y - NODE_H / 2 - e.barY) / 2 + (lod === "mid" ? -14 : 0), text: t(e.kind === "adopted" ? "Adopted" : e.kind === "foster" ? "Foster" : "Step") });
        } else if (e.type === "partner" && e.kind === "divorced") {
          const a = L.nodes.get(e.a), b = L.nodes.get(e.b);
          want.set(e.id, { x: (a.x + b.x) / 2, y: a.y - 18, text: t("Divorced") });
        }
      }
      // twins and other multiple births: one label between them
      const done = new Set();
      for (const id of L.nodes.keys()) {
        if (done.has(id)) continue;
        const sibs = multipleBirthOf(app.ctl.ix, id).filter((x) => L.nodes.has(x));
        if (!sibs.length) continue;
        const all = [id, ...sibs];
        all.forEach((x) => done.add(x));
        const xs = all.map((x) => L.nodes.get(x).x);
        want.set(`tw:${all.sort().join(",")}`, { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: L.nodes.get(id).y - NODE_H / 2 - 14, text: all.length === 2 ? t("Twins") : t("Multiple birth") });
      }
    }
    for (const [id, el] of labelEls) if (!want.has(id)) { el.remove(); labelEls.delete(id); }
    for (const [id, l] of want) {
      if (l.x < r.minX || l.x > r.maxX || l.y < r.minY || l.y > r.maxY) { labelEls.get(id)?.remove(); labelEls.delete(id); continue; }
      let el = labelEls.get(id);
      if (!el) { el = h("span", { class: "m-edge-label fam-label" }, l.text); labelEls.set(id, el); labelLayer.append(el); }
      el.style.transform = `translate(${l.x}px, ${l.y}px) translate(-50%, -50%) scale(${Math.min(1.5, 1 / s)})`;
    }
  }

  // fold / unfold a branch: a small pill at the lower right of a person with children,
  // always shown while folded, otherwise only for the selected person
  function drawFold(r, s) {
    const sel = store.get().selected;
    const collapsed = new Set(store.get().collapsed);
    const want = new Set();
    if (lod !== "far") {
      for (const n of L.nodes.values()) {
        const folded = collapsed.has(n.id);
        if (!folded && n.id !== sel) continue;
        if (n.x + NODE_W < r.minX || n.x - NODE_W > r.maxX || n.y + ROW_H / 2 < r.minY || n.y - ROW_H / 2 > r.maxY) continue;
        if (!childrenOf(app.ctl.ix, n.id).length) continue;
        const key = `${n.id}:${folded ? fold.count.get(n.id) || 0 : "open"}`;
        want.add(n.id);
        let el = foldEls.get(n.id);
        if (!el || el.dataset.key !== key) {
          el?.remove();
          const name = firstName(app.ctl?.tree.people[n.id]);
          const hiddenN = fold.count.get(n.id) || 0;
          const label = folded ? t("Show the branch below {name} ({n} hidden)", { name, n: hiddenN }) : t("Fold away the branch below {name}", { name });
          el = h("button", { type: "button", class: "m-pill fam-fold", "data-folded": folded || null, "aria-label": label, title: label, "aria-expanded": String(!folded),
            onclick: (e) => { e.stopPropagation(); app.toggleFold(n.id); } },
            icon(folded ? "chevronDown" : "chevronUp", { cls: "" }), folded ? h("span", {}, `+${hiddenN}`) : null);
          el.dataset.key = key;
          foldEls.set(n.id, el); foldLayer.append(el);
        }
        const half = lod === "near" ? { w: NODE_W / 2, h: NODE_H / 2 } : { w: 52 * 0.85 / s, h: 46 * 0.85 / s };
        const f = Math.min(1.6, 1 / s);
        el.style.transform = `translate(${n.x + half.w - 22 * f}px, ${n.y + half.h}px) translate(-50%, -50%) scale(${f})`;
      }
    }
    for (const [id, el] of foldEls) if (!want.has(id)) { if (el.contains(document.activeElement)) continue; el.remove(); foldEls.delete(id); }
  }

  // quick add around the selected person
  function drawAdd(s) {
    const sel = store.get().selected;
    const n = sel && L.nodes.get(sel);
    if (!n || lod === "far" || app.readOnly) { clear(addLayer); return; }
    const key = `${sel}:${lod}`;
    if (addLayer.dataset.key !== key) {
      addLayer.dataset.key = key;
      const name = firstName(app.ctl?.tree.people[sel]);
      const mk = (rel, label) => h("button", { type: "button", class: "m-person-add fam-add", "data-rel": rel, "aria-label": t(label, { name }), title: t(label, { name }),
        onclick: () => app.openAdd(sel, rel) }, icon("plus", { cls: "" }));
      clear(addLayer, mk("parent", "Add a parent of {name}"), mk("partner", "Add a partner of {name}"), mk("child", "Add a child of {name}"), mk("sibling", "Add a sibling of {name}"));
    }
    const half = lod === "near" ? { w: NODE_W / 2, h: NODE_H / 2 } : { w: 52 * 0.85 / s, h: 46 * 0.85 / s };
    const f = Math.min(1.6, 1 / s);
    const pos = { parent: [n.x, n.y - half.h - 18 * f], child: [n.x, n.y + half.h + 18 * f], partner: [n.x + half.w + 20 * f, n.y], sibling: [n.x - half.w - 20 * f, n.y] };
    for (const b of addLayer.children) { const [x, y] = pos[b.dataset.rel]; b.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${f})`; }
  }

  // ── era rail: years and short history at the right edge ──
  function drawEra() {
    if (isPhone() || !L) { clear(era); return; }
    const { y: ty, s } = vp.v;
    const H = vp.height, lang = getLang();
    const out = [];
    let lastDecade = null;
    for (const row of L.rows) {
      const sy = row.y * s + ty;
      if (sy < 20 || sy > H - 20) continue;
      const years = row.ids.map((id) => sortKey(app.ctl?.tree.people[id].birth?.date)).filter((v) => v != null).sort((a, b) => a - b);
      if (!years.length) continue;
      // middle half of the row, so one outlier does not stretch the span
      const lo = Math.floor(years[Math.floor(years.length * 0.25)]), hi = Math.floor(years[Math.ceil(years.length * 0.75) - 1]);
      let head, info;
      if (lod === "far") {
        const dec = Math.floor(((lo + hi) / 2) / 10) * 10;
        if (dec === lastDecade) continue;
        lastDecade = dec;
        head = lang === "de" ? `${dec}er` : `${dec}s`;
        info = spanInfo(dec, dec + 9, lang, { eraFirst: true });
      } else {
        head = lo === hi ? String(lo) : `${lo}–${hi}`;
        info = spanInfo(lo, hi, lang, { eraFirst: false });
      }
      const when = info?.when ? (info.when.from != null ? `${info.when.from}–${info.when.to}` : String(info.when.y)) : "";
      out.push(h("div", { class: "m-era-row", style: { top: `${sy}px` } },
        h("span", { class: "m-era-year" }, head),
        info && lod !== "far" ? h("span", { class: "m-era-info" }, `${info.text}, ${when}`) : info ? h("span", { class: "m-era-info" }, info.text) : null));
    }
    clear(era, out);
  }

  // ── minimap ──
  let mmScale = 1, mmOff = { x: 0, y: 0 };
  function drawMinimap() {
    if (!L || isPhone()) return;
    const W = 196, H = 124, dpr = window.devicePixelRatio || 1;
    if (mmCanvas.width !== W * dpr) { mmCanvas.width = W * dpr; mmCanvas.height = H * dpr; mmCanvas.style.width = `${W}px`; mmCanvas.style.height = `${H}px`; }
    const g = mmCanvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const b = L.bounds, pad = 10;
    mmScale = Math.min((W - pad * 2) / Math.max(1, b.maxX - b.minX), (H - pad * 2) / Math.max(1, b.maxY - b.minY));
    mmOff = { x: pad + ((W - pad * 2) - (b.maxX - b.minX) * mmScale) / 2 - b.minX * mmScale, y: pad + ((H - pad * 2) - (b.maxY - b.minY) * mmScale) / 2 - b.minY * mmScale };
    const cs = getComputedStyle(root);
    const dim = cs.getPropertyValue("--text-2").trim() || "#888", acc = cs.getPropertyValue("--accent").trim() || "orange";
    for (const n of L.nodes.values()) {
      const f = inFocus(n.id);
      g.globalAlpha = f ? 1 : 0.45;
      g.fillStyle = f && focus ? acc : dim;
      g.fillRect(n.x * mmScale + mmOff.x - 2, n.y * mmScale + mmOff.y - 2, 4, 4);
    }
    const r = vp.worldRect();
    const x0 = Math.max(0, r.minX * mmScale + mmOff.x), y0 = Math.max(0, r.minY * mmScale + mmOff.y);
    const x1 = Math.min(W, r.maxX * mmScale + mmOff.x), y1 = Math.min(H, r.maxY * mmScale + mmOff.y);
    Object.assign(mmView.style, { left: `${x0}px`, top: `${y0}px`, width: `${Math.max(6, x1 - x0)}px`, height: `${Math.max(6, y1 - y0)}px` });
  }
  const mmMove = (e) => {
    const rc = minimap.getBoundingClientRect();
    vp.centerOn((e.clientX - rc.left - mmOff.x) / mmScale, (e.clientY - rc.top - mmOff.y) / mmScale, vp.v.s, { animate: false });
  };
  minimap.addEventListener("pointerdown", (e) => { minimap.setPointerCapture(e.pointerId); mmMove(e); minimap.onpointermove = mmMove; });
  minimap.addEventListener("pointerup", () => { minimap.onpointermove = null; });

  function renderCount() {
    const total = Object.keys(app.ctl?.tree.people).length;
    const text = !focus ? tn(total, "{n} person", "{n} people") : t("{n} of {total} people in focus", { n: focus.size, total });
    const folded = fold.hidden.size;
    clear(count, h("span", {}, text),
      folded ? h("span", {}, ` · ${tn(folded, "{n} folded away", "{n} folded away")} `) : null,
      folded ? h("button", { type: "button", class: "fam-linkbtn", onclick: () => store.set({ collapsed: [] }) }, t("Unfold all")) : null);
    count.hidden = !total;
  }

  // ── keyboard: arrows move to the nearest person in that direction ──
  vpEl.addEventListener("keydown", (e) => {
    const node = e.target.closest?.(".m-person");
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && node && !e.altKey) {
      e.preventDefault();
      const id = node.dataset.id, from = L.nodes.get(id);
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      let best = null, bestD = Infinity;
      for (const n of L.nodes.values()) {
        if (n.id === id) continue;
        const dx = n.x - from.x, dy = n.y - from.y;
        const along = dx * dir[0] + dy * dir[1];
        if (along <= 1) continue;
        const across = Math.abs(dx * dir[1] - dy * dir[0]);
        const d = along + across * (dir[1] ? 0.6 : 3);
        if (d < bestD) { bestD = d; best = n; }
      }
      if (best) focusNode(best.id);
      return;
    }
    if (e.key === "Home" && node) { e.preventDefault(); const h0 = app.ctl?.tree.meta.homeId; if (h0) focusNode(h0); return; }
    if (vp.key(e)) e.preventDefault();
    else if (e.key === "0") { e.preventDefault(); fitAll(true); }
  });

  function focusNode(id) {
    roving = id;
    const n = L.nodes.get(id);
    const r = vp.worldRect(-60);
    if (n.x < r.minX || n.x > r.maxX || n.y < r.minY || n.y > r.maxY) vp.centerOn(n.x, n.y, vp.v.s, { animate: false });
    draw();
    nodeEls.get(id)?.focus({ preventScroll: true });
  }

  vp.addEventListener("change", draw);
  const ro = new ResizeObserver(() => draw());
  ro.observe(vpEl);

  const unsub = store.subscribe((changed) => {
    if (["rev", "scope", "ext", "others", "focusId", "collapsed"].some((k) => changed.has(k))) {
      // the node labels depend on names and relations, so rebuild nodes too
      relayout();
    } else if (changed.has("selected")) { addLayer.dataset.key = ""; draw(); }
  });
  relayout();

  return {
    destroy() { unsub(); ro.disconnect(); },
    centerOn,
    focusNode: (id) => { if (L?.nodes.has(id)) focusNode(id); },
    fitAll,
    has: (id) => !!L?.nodes.has(id),
    get viewport() { return vp; },
  };
}

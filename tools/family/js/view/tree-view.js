// Tree view: lays out the visible people, renders only what is on screen (culling),
// switches level of detail with the zoom (far: dot + first name, mid: photo + first name,
// near: photo, name and dates), draws the connector lines, the era rail at the right
// edge, the zoom stack and the minimap. Arrow keys move between people.

import { h, icon, iconButton, clear, isPhone } from "../ui/dom.js";
import { layoutTree, NODE_W, NODE_H, ROW_H } from "./layout.js";
import { Viewport } from "./viewport.js";
import { focusSet, collapsedHidden, ancestryHidden, genderedLabel, bloodLine } from "../model/focus.js";
import { personTip, relationTag } from "../model/kinship.js";
import { displayName, firstName, isDeceased, parentsOf, childrenOf } from "../model/model.js";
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
  const hitLayer = document.createElementNS(SVGNS, "g");
  // three stacks, so highlighted lines are never covered by grey ones: plain, focus / blood line, hover
  const edgeStacks = [0, 1, 2].map(() => document.createElementNS(SVGNS, "g"));
  edgeLayer.append(...edgeStacks);
  const stackEdge = (p) => {
    const g = edgeStacks[p.hasAttribute("data-hover") ? 2 : p.hasAttribute("data-focus") || p.hasAttribute("data-line") ? 1 : 0];
    if (p.parentNode !== g) g.append(p);
  };
  svg.append(edgeLayer, hitLayer);
  const unionLayer = h("div", { class: "fam-layer", "aria-hidden": "true" });
  const nodeLayer = h("div", { class: "fam-layer", role: "group" });
  const addLayer = h("div", { class: "fam-layer" });
  const foldLayer = h("div", { class: "fam-layer" });
  world.append(svg, unionLayer, nodeLayer, foldLayer, addLayer);

  const era = h("div", { class: "m-era", "aria-hidden": "true" });
  const zoomLevel = h("div", { class: "m-zoom-level", "aria-live": "off" });
  const zoom = h("div", { class: "m-zoom fam-zoom", role: "toolbar", "aria-label": t("Zoom") },
    iconButton("plus", t("Zoom In"), () => vp.zoomBy(1.3, undefined, undefined, { animate: true }), { size: "sm" }),
    zoomLevel,
    iconButton("minus", t("Zoom Out"), () => vp.zoomBy(1 / 1.3, undefined, undefined, { animate: true }), { size: "sm" }),
    iconButton("fit", t("Show Everything"), () => fitAll(true), { size: "sm" }),
    iconButton("target", t("Go to Home Person"), () => goHome(), { size: "sm" }));
  const mmCanvas = h("canvas", { "aria-hidden": "true" });
  const mmView = h("div", { class: "m-minimap-view" });
  const minimap = h("div", { class: "m-minimap fam-minimap", role: "img", "aria-label": t("Overview of the Whole Tree") }, mmCanvas, mmView);
  const count = h("div", { class: "fam-count", "aria-live": "polite" });
  // shown while any branch is folded: unfolds everything (below and above)
  const unfoldAll = h("button", { type: "button", class: "m-pill fam-unfoldall", hidden: true, onclick: () => store.set({ collapsed: [], collapsedUp: [] }) },
    icon("refresh", { cls: "" }), h("span", {}, t("Unfold All")));
  const help = h("p", { id: "fam-tree-help", class: "fam-sr" }, t("Arrow keys move between people, Enter opens details, plus and minus zoom. The list view shows the same people as a list."));
  const vpEl = h("div", { class: "m-viewport fam-viewport", tabindex: "-1", "aria-describedby": "fam-tree-help" }, era, world);
  const tip = h("div", { class: "fam-tip", role: "tooltip", hidden: true });
  const wrap = h("section", { class: "fam-treewrap", "aria-label": t("Family Tree") }, vpEl, zoom, minimap, count, unfoldAll, help, tip);
  clear(root, wrap);

  const vp = new Viewport(vpEl);
  let L = null, focus = null, lod = null, firstFit = true;
  let line = null; // direct blood line of the focus person, when highlighted
  let fold = { hidden: new Set(), count: new Map(), countUp: new Map() };
  const foldEls = new Map();
  const nodeEls = new Map(), edgeEls = new Map(), unionEls = new Map(), hitEls = new Map();
  let roving = null;

  // ── layout ──
  function relayout() {
    const s = store.get();
    const tree = app.ctl?.tree;
    if (!tree || !Object.keys(tree.people).length) { L = null; clearAll(); return; }
    const centerId = focusCenter();
    focus = focusSet(app.ctl.ix, centerId, { scope: s.scope, ext: s.ext, family: s.family });
    line = s.scope === "family" && s.bloodLine ? bloodLine(app.ctl.ix, centerId) : null;
    const keep = s.selected && L?.nodes.get(s.selected);
    const before = keep ? { x: keep.x, y: keep.y } : null;
    const down = collapsedHidden(app.ctl.ix, s.collapsed, tree.meta.homeId);
    const upF = ancestryHidden(app.ctl.ix, s.collapsedUp, tree.meta.homeId);
    fold = { hidden: new Set([...down.hidden, ...upF.hidden]), count: down.count, countUp: upF.count };
    let visible = s.others === "hide" ? focus : null;
    if (fold.hidden.size) visible = new Set([...(visible || Object.keys(tree.people))].filter((id) => !fold.hidden.has(id)));
    L = layoutTree(tree, { visible, homeId: tree.meta.homeId });
    vp.limits = { points: [...L.nodes.values()].map((n) => [n.x, n.y]) };
    // drawn card size on screen per level of detail (see placeNode)
    vp.cardHalf = (s) => (s >= NEAR ? [NODE_W * s / 2, NODE_H * s / 2] : s >= FAR ? [52 * 0.85, 46 * 0.85] : [40, 11]);
    vp.settle();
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
  function clearAll() { hideTip(); for (const m of [nodeEls, edgeEls, unionEls, hitEls]) { for (const el of m.values()) el.remove(); m.clear(); } clear(era); }
  function clearEdges() { for (const m of [edgeEls, unionEls, hitEls]) { for (const el of m.values()) el.remove(); m.clear(); } }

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
    if (nextLod !== lod) { lod = nextLod; for (const el of nodeEls.values()) el.remove(); nodeEls.clear(); }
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
      // focus on someone else: the home person steps back (grey), the focus person carries the frame
      const fc = focusCenter();
      el.toggleAttribute("data-muted", home === n.id && fc !== home);
      el.toggleAttribute("data-focusperson", fc === n.id && fc !== home);
      const onLine = !!line?.has(n.id);
      el.toggleAttribute("data-line", onLine);
      el.toggleAttribute("data-dim", !inFocus(n.id) && others === "dim" && sel !== n.id && !onLine);
      el.tabIndex = n.id === rovingId() ? 0 : -1;
      el.toggleAttribute("data-linked", hoverPeople.has(n.id));
    }
    for (const [id, el] of nodeEls) if (!seen.has(id)) { if (el.contains(document.activeElement)) continue; el.remove(); nodeEls.delete(id); }

    // edges and union dots
    const seenE = new Set();
    for (const e of L.edges) {
      if (e.box.maxX < r.minX || e.box.minX > r.maxX || e.box.maxY < r.minY || e.box.minY > r.maxY) continue;
      seenE.add(e.id);
      let p = edgeEls.get(e.id);
      if (!p) { p = document.createElementNS(SVGNS, "path"); p.setAttribute("class", "m-edge"); p.setAttribute("fill", "none"); p.setAttribute("vector-effect", "non-scaling-stroke"); edgeEls.set(e.id, p); }
      p.setAttribute("d", e.d);
      const kind = e.type === "partner" ? (e.kind === "married" ? "" : e.kind === "divorced" || e.kind === "separated" ? e.kind : "partner") : (e.kind === "biological" ? "" : e.kind);
      if (kind) p.dataset.kind = kind; else delete p.dataset.kind;
      const ends = e.type === "partner" ? [e.a, e.b] : [e.child, ...e.parents];
      const foc = !!focus && ends.every((id) => focus.has(id)) && ends.includes(focusCenter());
      p.toggleAttribute("data-focus", foc && e.type === "child" ? true : foc);
      // blood line: a birth link from a parent on the line to a child on it, or the couple of two line ancestors
      const lineEdge = !!line && (e.type === "partner" ? line.has(e.a) && line.has(e.b) : e.kind === "biological" && line.has(e.child) && e.parents.some((id) => line.has(id)));
      p.toggleAttribute("data-line", lineEdge);
      p.toggleAttribute("data-dim", !!focus && others === "dim" && !ends.every(inFocus) && !lineEdge);
      p.toggleAttribute("data-hover", hoverEdges.has(e.id));
      stackEdge(p);
      // a wider, invisible copy that takes the pointer for the tooltip
      let hp = hitEls.get(e.id);
      if (!hp) { hp = document.createElementNS(SVGNS, "path"); hp.setAttribute("class", "fam-edgehit"); hp.setAttribute("fill", "none"); hp.setAttribute("stroke", "transparent"); hp.setAttribute("stroke-width", "14"); hp.setAttribute("vector-effect", "non-scaling-stroke"); hp.dataset.edge = e.id; hitEls.set(e.id, hp); hitLayer.append(hp); }
      hp.setAttribute("d", e.d);
    }
    for (const [id, el] of edgeEls) if (!seenE.has(id)) { el.remove(); edgeEls.delete(id); }
    for (const [id, el] of hitEls) if (!seenE.has(id)) { el.remove(); hitEls.delete(id); }

    const seenU = new Set();
    for (const u of L.unions.values()) {
      if (u.single && !u.children.length) continue; // a lone parent entry without children left
      if (u.x < r.minX || u.x > r.maxX || u.y < r.minY || u.y > r.maxY) continue;
      seenU.add(u.id);
      let el = unionEls.get(u.id);
      if (!el) { el = h("i", { class: "m-union" }); unionEls.set(u.id, el); unionLayer.append(el); }
      el.style.transform = `translate(${u.x}px, ${u.y}px) scale(${Math.min(1.6, 1 / s)})`;
      if (u.kind === "divorced" || u.kind === "separated") el.dataset.kind = u.kind; else delete el.dataset.kind;
      el.toggleAttribute("data-focus", !!focus && u.partners.every((p) => focus.has(p)) && u.partners.includes(focusCenter()));
      const lineU = !!line && u.partners.every((id) => id && line.has(id));
      el.toggleAttribute("data-line", lineU);
      el.toggleAttribute("data-dim", !!focus && others === "dim" && !u.partners.every(inFocus) && !lineU);
      el.toggleAttribute("data-hover", hoverEdges.has(`p:${u.id}`) || hoverEdges.has(`u:${u.id}`));
    }
    for (const [id, el] of unionEls) if (!seenU.has(id)) { el.remove(); unionEls.delete(id); }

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
    const rel = relationTag(app.ctl.ix, app.ctl?.tree.meta.homeId, id);
    const years = lifeYears(p);
    const label = [displayName(p), years, rel ? t(rel) : "", isDeceased(p) && !years ? t("deceased") : ""].filter(Boolean).join(", ");
    const el = h("button", {
      type: "button", class: "m-person", "data-lod": lod, "data-id": id, "aria-label": label,
      "data-deceased": isDeceased(p) || null,
      onclick: () => app.select(id, { open: true }),
      onfocus: () => { roving = id; },
    });
    const fc = focusCenter();
    if (app.ctl?.tree.meta.homeId === id && lod !== "far") el.append(h("span", { class: "m-person-badge", "aria-hidden": "true" }, t("Home")));
    else if (fc === id && lod !== "far") el.append(h("span", { class: "m-person-badge", "aria-hidden": "true" }, t("Focus")));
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

  // fold / unfold a branch: a small pill at the lower right of a person with children (branch
  // below) and one at the upper right of a person with parents (branches above), always shown
  // while folded, otherwise only for the selected person; the card's Home/Focus badge moves
  // left of the upper pill (data-foldup)
  function drawFold(r, s) {
    const st = store.get();
    const sel = st.selected;
    const sets = { down: new Set(st.collapsed), up: new Set(st.collapsedUp) };
    const want = new Set();
    const marked = new Map();
    if (lod !== "far") {
      for (const n of L.nodes.values()) {
        if (n.x + NODE_W < r.minX || n.x - NODE_W > r.maxX || n.y + ROW_H / 2 < r.minY || n.y - ROW_H / 2 > r.maxY) continue;
        for (const dir of ["down", "up"]) {
          const folded = sets[dir].has(n.id);
          if (!folded && n.id !== sel) continue;
          if (!(dir === "down" ? childrenOf : parentsOf)(app.ctl.ix, n.id).length) continue;
          const counts = dir === "down" ? fold.count : fold.countUp;
          const hiddenN = counts.get(n.id) || 0;
          const id = `${dir}:${n.id}`;
          if (dir === "up") marked.set(n.id, folded ? "folded" : "open");
          const key = `${id}:${folded ? hiddenN : "open"}`;
          want.add(id);
          let el = foldEls.get(id);
          if (!el || el.dataset.key !== key) {
            el?.remove();
            const name = firstName(app.ctl?.tree.people[n.id]);
            const label = dir === "down"
              ? (folded ? t("Show the Branch below {name} ({n} Hidden)", { name, n: hiddenN }) : t("Fold Away the Branch below {name}", { name }))
              : (folded ? t("Show the Branches above {name} ({n} Hidden)", { name, n: hiddenN }) : t("Fold Away the Branches above {name}", { name }));
            // the arrow points where the branch goes: away from the card to show it, toward the card to fold it
            const ic = dir === "down" ? (folded ? "chevronDown" : "chevronUp") : (folded ? "chevronUp" : "chevronDown");
            el = h("button", { type: "button", class: "m-pill fam-fold", "data-dir": dir, "data-folded": folded || null, "aria-label": label, title: label, "aria-expanded": String(!folded),
              onclick: (e) => { e.stopPropagation(); app.toggleFold(n.id, dir === "down" ? "collapsed" : "collapsedUp"); } },
              icon(ic, { cls: "" }), folded ? h("span", {}, `+${hiddenN}`) : null);
            el.dataset.key = key;
            foldEls.set(id, el); foldLayer.append(el);
          }
          const half = lod === "near" ? { w: NODE_W / 2, h: NODE_H / 2 } : { w: 52 * 0.85 / s, h: 46 * 0.85 / s };
          const f = Math.min(1.6, 1 / s);
          el.style.transform = `translate(${n.x + half.w - 22 * f}px, ${n.y + (dir === "down" ? half.h : -half.h)}px) translate(-50%, -50%) scale(${f})`;
        }
      }
    }
    for (const [id, el] of foldEls) if (!want.has(id)) { if (el.contains(document.activeElement)) continue; el.remove(); foldEls.delete(id); }
    for (const [id, el] of nodeEls) {
      const v = marked.get(id) || null;
      if ((el.dataset.foldup || null) !== v) { if (v) el.dataset.foldup = v; else delete el.dataset.foldup; }
    }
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
      clear(addLayer, mk("parent", "Add a Parent of {name}"), mk("partner", "Add a Partner of {name}"), mk("child", "Add a Child of {name}"), mk("sibling", "Add a Sibling of {name}"));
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
    // the overview covers the tree and the visible area, so the frame is right even zoomed far out
    const vr = vp.worldRect(), lb = L.bounds;
    const b = { minX: Math.min(lb.minX, vr.minX), minY: Math.min(lb.minY, vr.minY), maxX: Math.max(lb.maxX, vr.maxX), maxY: Math.max(lb.maxY, vr.maxY) };
    const pad = 10;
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
    const text = !focus ? tn(total, "{n} Person", "{n} People") : t("{n} of {total} People in Focus", { n: focus.size, total });
    const folded = fold.hidden.size;
    clear(count, h("span", {}, text),
      folded ? h("span", {}, ` · ${tn(folded, "{n} Folded Away", "{n} Folded Away")}`) : null);
    unfoldAll.hidden = !folded;
    count.hidden = !total;
  }

  // ── hover: tooltip and highlight ──
  // A person card shows the kinship to the home person and lights up its lines; a line
  // shows what kind of connection it is and lights up the people it joins.
  let hoverEdges = new Set(), hoverPeople = new Set(), tipTimer = 0;
  function setHover(edges, people) {
    hoverEdges = new Set(edges); hoverPeople = new Set(people);
    for (const [id, p] of edgeEls) { p.toggleAttribute("data-hover", hoverEdges.has(id)); stackEdge(p); }
    for (const [id, el] of unionEls) el.toggleAttribute("data-hover", hoverEdges.has(`p:${id}`) || hoverEdges.has(`u:${id}`));
    for (const [id, el] of nodeEls) el.toggleAttribute("data-linked", hoverPeople.has(id));
  }
  function showTip(lines, ev) {
    clear(tip, lines.map((l, i) => h("div", { class: i ? "fam-tip-sub" : "fam-tip-main" }, l)));
    tip.hidden = !lines.length;
    moveTip(ev);
  }
  function moveTip(ev) {
    if (tip.hidden) return;
    const rc = wrap.getBoundingClientRect();
    const w = tip.offsetWidth, hgt = tip.offsetHeight;
    let x = ev.clientX - rc.left + 14, y = ev.clientY - rc.top + 18;
    if (x + w > rc.width - 8) x = ev.clientX - rc.left - w - 10;
    if (y + hgt > rc.height - 8) y = ev.clientY - rc.top - hgt - 12;
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  function hideTip() { clearTimeout(tipTimer); tip.hidden = true; }

  const nameOf = (id) => displayName(app.ctl.tree.people[id]);
  const joinNames = (ids) => { const n = ids.map(nameOf); return n.length > 1 ? `${n.slice(0, -1).join(", ")} ${t("and")} ${n[n.length - 1]}` : n[0] || ""; };
  function edgeTip(e) {
    if (e.type === "partner") {
      const key = e.kind === "married" ? "Married: {names}" : e.kind === "divorced" ? "Divorced: {names}" : e.kind === "separated" ? "Separated: {names}" : "Partners: {names}";
      const u = app.ctl.tree.unions[e.union];
      const lines = [t(key, { names: joinNames([e.a, e.b]) })];
      const from = u?.start ? yearOf(u.start) : null, to = u?.end ? yearOf(u.end) : null;
      if (from || to) lines.push([from, to].filter(Boolean).join("–"));
      return lines;
    }
    const word = { biological: "Child", adopted: "Adopted Child", foster: "Foster Child", step: "Stepchild" }[e.kind] || "Child";
    let rel = t(genderedLabel(word, app.ctl.tree.people[e.child]));
    if (getLang() !== "de") rel = rel.toLowerCase();
    return [t("{name}: {relation} of {parents}", { name: nameOf(e.child), relation: rel, parents: joinNames(e.parents) })];
  }
  // a child's line lights up together with the line between its parents and their dot
  // (u: marks the dot of a lone parent, which has no partner line)
  function withParents(ids) {
    const out = new Set(ids);
    for (const id of ids) {
      const e = L.edges.find((x) => x.id === id);
      if (e?.type === "child") { out.add(`p:${e.union}`); out.add(`u:${e.union}`); }
    }
    return [...out];
  }
  const finePointer = (ev) => ev.pointerType === "mouse" || ev.pointerType === "pen";
  svg.addEventListener("pointerover", (ev) => {
    const hp = ev.target.closest?.(".fam-edgehit");
    if (!hp || !finePointer(ev) || !L) return;
    const e = L.edges.find((x) => x.id === hp.dataset.edge);
    if (!e) return;
    const people = e.type === "partner" ? [e.a, e.b] : [e.child, ...e.parents];
    // the two halves of a step / adoptive / foster child's line light up together
    const sameChild = e.type === "child" ? L.edges.filter((x) => x.type === "child" && x.union === e.union && x.child === e.child).map((x) => x.id) : [e.id];
    setHover(withParents(sameChild), people);
    clearTimeout(tipTimer);
    showTip(edgeTip(e), ev);
  });
  svg.addEventListener("pointermove", moveTip);
  svg.addEventListener("pointerout", (ev) => { if (ev.target.closest?.(".fam-edgehit")) { hideTip(); setHover([], []); } });
  nodeLayer.addEventListener("pointerover", (ev) => {
    const el = ev.target.closest?.(".m-person");
    if (!el || !finePointer(ev) || !L || el.contains(ev.relatedTarget)) return;
    const id = el.dataset.id;
    setHover(withParents(L.edges.filter((e) => (e.type === "partner" ? [e.a, e.b] : [e.child, ...e.parents]).includes(id)).map((e) => e.id)), []);
    clearTimeout(tipTimer);
    const at = { clientX: ev.clientX, clientY: ev.clientY };
    tipTimer = setTimeout(() => showTip(personTip(app.ctl.ix, focusCenter(), id), at), 350);
  });
  nodeLayer.addEventListener("pointermove", (ev) => { if (ev.target.closest?.(".m-person")) moveTip(ev); });
  nodeLayer.addEventListener("pointerout", (ev) => {
    const el = ev.target.closest?.(".m-person");
    if (!el || el.contains(ev.relatedTarget)) return;
    hideTip(); setHover([], []);
  });
  vpEl.addEventListener("pointerdown", hideTip);
  // a click on the empty background (not a drag) clears the selection and closes the panel
  vpEl.addEventListener("click", (ev) => {
    if (vp.moved || ev.target.closest?.(".m-person, .fam-add, .fam-fold, button, a, input")) return;
    if (store.get().selected || store.get().panel) store.set({ selected: null, panel: false });
  });
  vpEl.addEventListener("wheel", hideTip, { passive: true });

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
  const ro = new ResizeObserver(() => { vp.settle(); draw(); });
  ro.observe(vpEl);

  const unsub = store.subscribe((changed) => {
    if (["rev", "scope", "family", "ext", "others", "focusId", "collapsed", "collapsedUp", "bloodLine"].some((k) => changed.has(k))) {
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

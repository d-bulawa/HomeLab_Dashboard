// Vector target drawn from the target type JSON (rings, black, inner ten) with hits, suggestions, the group
// circle and a heat map. SVG user units are millimetres; the y axis is flipped here (model: y up). Colours come
// from bundle.css m-target-* (paper tokens for the target, accent/chart tokens for hits, never red).
// Dennis' own vector target can later replace drawFace() without touching the rest.
import { ringsOf, outerRadius } from "../model/target.js";

const NS = "http://www.w3.org/2000/svg";
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  for (const k of kids.flat()) if (k != null) el.append(k);
  return el;
}
export const viewHalf = (type) => outerRadius(type) * 1.08;
/** Series index → chart colour slot 1…7 (bundle.css data-c). */
export const seriesColor = (sIdx) => String((sIdx % 7) + 1);

/** One filled symbol of a zone target (mm, y up in the model → flipped here). */
function shape(sh) {
  const cx = sh.x || 0, cy = -(sh.y || 0);
  if (sh.kind === "triangle") return s("path", { class: "m-target-black", d: `M${cx} ${cy - sh.h / 2}L${cx + sh.w / 2} ${cy + sh.h / 2}H${cx - sh.w / 2}Z` });
  if (sh.kind === "oval") return s("ellipse", { class: "m-target-black", cx, cy, rx: sh.w / 2, ry: sh.h / 2 });
  return s("circle", { class: "m-target-black", cx, cy, r: sh.d / 2 });
}

/**
 * Whole sheet of a target type for previews (discipline sheet, type list): sheets with several symbols
 * (Z 6) show every symbol, the rest the face. → svg
 */
export function faceSvg(type, { label } = {}) {
  if (type.shapes?.length) {
    const xs = type.shapes.flatMap((q) => { const w = (q.d || q.w) / 2, hh = (q.d || q.h) / 2; return [[q.x - w, -q.y - hh], [q.x + w, -q.y + hh]]; });
    const pad = 20, x0 = Math.min(...xs.map((p) => p[0])) - pad, y0 = Math.min(...xs.map((p) => p[1])) - pad;
    const x1 = Math.max(...xs.map((p) => p[0])) + pad, y1 = Math.max(...xs.map((p) => p[1])) + pad;
    const svg = s("svg", { class: "m-target", viewBox: `${x0} ${y0} ${x1 - x0} ${y1 - y0}`, role: "img", "aria-label": label || type.name });
    const g = s("g", { class: "m-target-face" }, s("rect", { class: "m-target-paper", x: x0, y: y0, width: x1 - x0, height: y1 - y0 }));
    for (const q of type.shapes) g.append(shape(q));
    svg.append(g);
    return svg;
  }
  return targetSvg(type, { label, numbers: type.tenths !== false });
}

function drawFace(type, half, { numbers = true } = {}) {
  const g = s("g", { class: "m-target-face" });
  const rings = ringsOf(type);
  const blackR = type.black ? type.black.d / 2 : 0;
  const blackIn = type.black?.inner ? type.black.inner / 2 : 0;          // BDS: black ring, paper inside
  const inBlack = (r) => r < blackR && r >= blackIn;
  g.append(s("rect", { class: "m-target-paper", x: -half, y: -half, width: 2 * half, height: 2 * half }));
  if (type.face === "symbol" || type.face === "plate") {          // zone targets: filled shapes, no ring lines
    for (const sh of type.shapes || [{ kind: "circle", d: type.black?.d || rings[0].r * 2, x: 0, y: 0 }]) g.append(shape(sh));
    return g;
  }
  if (blackR) g.append(s("circle", { class: "m-target-black", r: blackR }));
  if (blackIn) g.append(s("circle", { class: "m-target-paper", r: blackIn }));
  const lines = [...rings.map((x) => x.r), ...(type.innerTen ? [type.innerTen / 2] : [])];
  for (const r of lines) g.append(s("circle", { class: "m-target-line", r, "data-in-black": inBlack(r) || null }));
  if (numbers) {
    const fs = Math.max(rings[rings.length - 1].r / 26, 0.8);
    rings.forEach((x, i) => {
      if (i === 0) return;
      const mid = (rings[i - 1].r + x.r) / 2;
      if (x.r - rings[i - 1].r < fs * 1.1) return;
      for (const [cx, cy] of [[mid, 0], [-mid, 0], [0, -mid], [0, mid]]) g.append(s("text", { class: "m-target-num", x: cx, y: cy, "font-size": fs, "text-anchor": "middle", "dominant-baseline": "central", "data-in-black": inBlack(mid) || null }, String(x.value)));
    });
  }
  return g;
}

/**
 * targetSvg(type, { hits [{x, y, s}], gauge, suggestions [{x, y, conf}], group (groupStats), heat ({cells, max}, cell),
 * photo (url of the rectified image), photoHalf, selected (index), numbers, label, half })
 */
export function targetSvg(type, o = {}) {
  const half = o.half || viewHalf(type);
  const svg = s("svg", { class: `m-target ${o.cls || ""}`.trim(), viewBox: `${-half} ${-half} ${2 * half} ${2 * half}`, role: "img", "aria-label": o.label || type.name });
  svg.append(drawFace(type, half, { numbers: o.numbers !== false }));
  if (o.photo) {
    const ph = o.photoHalf || half;
    svg.append(s("image", { class: "m-target-photo", href: o.photo, x: -ph, y: -ph, width: 2 * ph, height: 2 * ph, preserveAspectRatio: "none", "data-show": o.showPhoto ? "" : null }));
    const over = drawFace(type, half, { numbers: false });
    over.querySelectorAll(".m-target-paper, .m-target-black").forEach((el) => el.remove());
    over.setAttribute("class", "m-target-face m-target-overlay");
    svg.append(over);
  }
  if (o.heat) {
    const g = s("g", { class: "m-target-heatmap" });
    for (const c of o.heat.cells) g.append(s("rect", { class: "m-target-heat", x: c.x - o.cell / 2, y: -c.y - o.cell / 2, width: o.cell, height: o.cell, rx: o.cell / 4, "fill-opacity": (0.18 + 0.72 * (c.n / o.heat.max)).toFixed(2) }));
    svg.append(g);
  }
  const r = (o.gauge || 9) / 2;
  if (o.group && o.group.count > 1) {
    const { circle, center } = o.group;
    svg.append(s("circle", { class: "m-target-group", cx: circle.x, cy: -circle.y, r: circle.r + r }));
  }
  if (o.group) {
    const c = o.group.center, k = Math.max(r * 1.2, half / 40);
    svg.append(s("path", { class: "m-target-center", d: `M${c.x - k} ${-c.y}H${c.x + k}M${c.x} ${-c.y - k}V${-c.y + k}` }));
  }
  for (const p of o.suggestions || []) svg.append(s("circle", { class: "m-target-suggest", cx: p.x, cy: -p.y, r, "data-low": p.conf < 0.5 || null }));
  (o.hits || []).forEach((p, i) => {
    svg.append(s("circle", { class: "m-target-hit", cx: p.x, cy: -p.y, r, "data-c": o.series === false ? null : seriesColor(p.s || 0), "data-selected": o.selected === i || null, "data-i": i }));
  });
  return svg;
}

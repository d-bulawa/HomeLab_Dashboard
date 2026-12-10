// Charts as plain SVG with the design-system classes (bundle.css m-chart-*), drawn at the real width
// (ResizeObserver) so text stays readable on phones. Colours only through data-c → --chart-N tokens.
// Every chart here has a table twin in stats.js; the svg carries a short description (role=img, aria-label).
import { niceTicks } from "../model/stats.js";

const NS = "http://www.w3.org/2000/svg";
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

/** Calls draw(width) now and whenever the box changes width; returns the box. */
export function responsive(box, draw) {
  let last = 0;
  const run = () => { const w = Math.floor(box.clientWidth); if (w > 0 && w !== last) { last = w; draw(w); } };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(run).observe(box);
  queueMicrotask(run);
  return box;
}

const AX = { left: 44, right: 10, top: 12, bottom: 26 };

function yAxis(svg, ticks, y, w, fmt) {
  ticks.forEach((v, i) => {
    svg.append(s("line", { x1: AX.left, x2: w - AX.right, y1: y(v), y2: y(v), class: i === 0 ? "m-chart-axis" : "m-chart-grid" }));
    svg.append(s("text", { x: AX.left - 6, y: y(v), class: "m-chart-tick", "text-anchor": "end", "dominant-baseline": "middle" }, fmt(v)));
  });
}

/** Bars: items [{ label, value, title }]; c = colour index. */
export function barChart(box, items, { describe, fmt = String, c = "1", height = 200 }) {
  return responsive(box, (w) => {
    const H = height, plotW = w - AX.left - AX.right, plotH = H - AX.top - AX.bottom;
    const ticks = niceTicks(0, Math.max(1, ...items.map((i) => i.value)), 4);
    const top = ticks[ticks.length - 1] || 1;
    const y = (v) => AX.top + plotH - (v / top) * plotH;
    const svg = s("svg", { viewBox: `0 0 ${w} ${H}`, width: w, height: H, role: "img", "aria-label": describe, class: "m-chart" });
    yAxis(svg, ticks, y, w, fmt);
    const band = plotW / Math.max(1, items.length);
    const bw = Math.max(3, Math.min(26, band * 0.6));
    const every = Math.max(1, Math.ceil(items.length / Math.max(2, Math.floor(plotW / 56))));
    items.forEach((it, i) => {
      const cx = AX.left + band * (i + 0.5);
      const hgt = Math.max(it.value > 0 ? 2 : 0, y(0) - y(it.value));
      svg.append(s("rect", { x: cx - bw / 2, y: y(0) - hgt, width: bw, height: hgt, rx: Math.min(4, bw / 2), class: "m-chart-bar", "data-c": c }, s("title", {}, it.title)));
      if (i % every === 0) svg.append(s("text", { x: cx, y: H - 8, class: "m-chart-tick", "text-anchor": "middle" }, it.label));
    });
    box.replaceChildren(svg);
  });
}

/**
 * Line over time with a min–max whisker per point: points [{ date, y, lo, hi, title }], oldest first.
 * xLabel(date) gives the axis label; a few labels are spread over the width.
 */
export function trendChart(box, points, { describe, fmt = String, xLabel, c = "1", height = 220 }) {
  return responsive(box, (w) => {
    const H = height, plotW = w - AX.left - AX.right - 8, plotH = H - AX.top - AX.bottom;
    const lo = Math.min(...points.map((p) => p.lo ?? p.y)), hi = Math.max(...points.map((p) => p.hi ?? p.y));
    const ticks = niceTicks(lo, hi, 4);
    const t0 = ticks[0], t1 = ticks[ticks.length - 1];
    const y = (v) => AX.top + plotH - ((v - t0) / (t1 - t0 || 1)) * plotH;
    const d0 = Date.parse(points[0].date), d1 = Date.parse(points[points.length - 1].date);
    const x = (d) => AX.left + 8 + (d1 === d0 ? plotW / 2 : ((Date.parse(d) - d0) / (d1 - d0)) * plotW);
    const svg = s("svg", { viewBox: `0 0 ${w} ${H}`, width: w, height: H, role: "img", "aria-label": describe, class: "m-chart" });
    yAxis(svg, ticks, y, w, fmt);
    const g = s("g", { "data-c": c });
    for (const p of points) if (p.lo != null && p.hi != null && p.hi > p.lo) g.append(s("line", { x1: x(p.date), x2: x(p.date), y1: y(p.lo), y2: y(p.hi), class: "m-chart-range" }));
    if (points.length > 1) g.append(s("path", { d: points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)} ${y(p.y).toFixed(1)}`).join(""), class: "m-chart-line" }));
    for (const p of points) g.append(s("circle", { cx: x(p.date), cy: y(p.y), r: 4, class: "m-chart-dot" }, s("title", {}, p.title)));
    svg.append(g);
    // a few date labels, never closer than 70 px (first and last win)
    const n = Math.max(2, Math.min(points.length, Math.floor(plotW / 90)));
    const picks = [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (points.length - 1)) / Math.max(1, n - 1))))];
    const xs = [];
    for (const i of picks) {
      const px = Math.min(Math.max(x(points[i].date), AX.left + 18), w - AX.right - 18);
      if (xs.some((q) => Math.abs(q - px) < 70)) { if (i !== points.length - 1) continue; xs.pop(); svg.lastChild?.remove(); }
      xs.push(px);
      svg.append(s("text", { x: px, y: H - 8, class: "m-chart-tick", "text-anchor": "middle" }, xLabel(points[i].date)));
    }
    box.replaceChildren(svg);
  });
}

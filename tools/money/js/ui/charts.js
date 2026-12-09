// Charts as plain SVG, drawn at the real width (ResizeObserver) so text stays readable on phones.
// Colours come from the --chart-* tokens through CSS classes (mn-c1 … mn-c7, mn-cother), never literals.
// Every chart has a table twin (see overview.js); values are never only in the picture.
import { h } from "./dom.js";
import { areaPath } from "../../../shared/chart.js";
import { locale, getLang } from "../i18n.js";
import { monthLabel } from "../model/dates.js";
import { niceTicks } from "../model/stats.js";

export { niceTicks };

const NS = "http://www.w3.org/2000/svg";
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

/** "1.5K" / "1,5 Tsd." style short axis label for an amount in cents. */
export const axisLabel = (cents) => new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);

/** Calls draw(width) now and whenever the box changes width; returns the box. */
export function responsive(box, draw) {
  let last = 0;
  const run = () => { const w = Math.floor(box.clientWidth); if (w > 0 && w !== last) { last = w; draw(w); } };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(run).observe(box);
  queueMicrotask(run);
  return box;
}

const AXIS = { left: 46, right: 10, top: 10, bottom: 26 };

function yAxis(svg, ticks, y, w, { zero = true } = {}) {
  for (const v of ticks) {
    svg.append(s("line", { x1: AXIS.left, x2: w - AXIS.right, y1: y(v), y2: y(v), class: v === 0 && zero ? "mn-axis mn-zero" : "mn-grid" }));
    svg.append(s("text", { x: AXIS.left - 6, y: y(v), class: "mn-tick", "text-anchor": "end", "dominant-baseline": "middle" }, axisLabel(v)));
  }
}

/** Grouped bars per month: months [{ ym, income, expenses }]. */
export function barChart(box, months, { labelIncome, labelExpenses, describe }) {
  return responsive(box, (w) => {
    const H = 230, plotW = w - AXIS.left - AXIS.right, plotH = H - AXIS.top - AXIS.bottom;
    const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expenses]));
    const ticks = niceTicks(0, max, 4);
    const top = ticks[ticks.length - 1] || 1;
    const y = (v) => AXIS.top + plotH - (v / top) * plotH;
    const svg = s("svg", { viewBox: `0 0 ${w} ${H}`, width: w, height: H, role: "img", "aria-label": describe, class: "mn-svg" });
    yAxis(svg, ticks, y, w);
    const band = plotW / months.length;
    const bw = Math.max(3, Math.min(22, band * 0.36));
    const every = Math.max(1, Math.ceil(months.length / Math.max(2, Math.floor(plotW / 72))));
    months.forEach((m, i) => {
      const cx = AXIS.left + band * (i + 0.5);
      const g = s("g", {}, s("title", {}, `${monthLabel(m.ym, getLang(), "long")}: ${labelIncome} ${axisLabel(m.income)}, ${labelExpenses} ${axisLabel(m.expenses)}`));
      for (const [k, v, dx] of [["income", m.income, -bw - 1], ["expenses", m.expenses, 1]]) {
        const hgt = Math.max(v > 0 ? 2 : 0, y(0) - y(v));
        g.append(s("rect", { x: cx + dx, y: y(0) - hgt, width: bw, height: hgt, rx: Math.min(3, bw / 2), class: k === "income" ? "mn-c2" : "mn-c1" }));
      }
      svg.append(g);
      if (i % every === 0) svg.append(s("text", { x: cx, y: H - 8, class: "mn-tick", "text-anchor": "middle" }, monthLabel(m.ym, getLang(), "short")));
    });
    box.replaceChildren(svg);
  });
}

/** Line with a gradient area (shared areaPath) for the balance: points [{ date, balance }]. */
export function lineChart(box, points, { describe }) {
  return responsive(box, (w) => {
    const H = 230, plotW = w - AXIS.left - AXIS.right, plotH = H - AXIS.top - AXIS.bottom;
    const vals = points.map((p) => p.balance);
    const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
    const lo = ticks[0], hi = ticks[ticks.length - 1] || 1;
    const y = (v) => AXIS.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
    const t0 = Date.parse(points[0].date), t1 = Date.parse(points[points.length - 1].date);
    const x = (d) => AXIS.left + (t1 === t0 ? plotW / 2 : ((Date.parse(d) - t0) / (t1 - t0)) * plotW);
    const svg = s("svg", { viewBox: `0 0 ${w} ${H}`, width: w, height: H, role: "img", "aria-label": describe, class: "mn-svg" });
    yAxis(svg, ticks, y, w);
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)} ${y(p.balance).toFixed(1)}`).join("");
    if (points.length > 1) {
      svg.append(areaPath(svg, `${line}L${x(points[points.length - 1].date).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)}L${x(points[0].date).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)}Z`, "mn-area"));
      svg.append(s("path", { d: line, class: "mn-line", fill: "none" }));
    }
    const last = points[points.length - 1];
    svg.append(s("circle", { cx: x(last.date), cy: y(last.balance), r: 4, class: "mn-dot" }));
    // x labels: first of the month on a few evenly spread months
    const months = [...new Set(points.map((p) => p.date.slice(0, 7)))];
    const every = Math.max(1, Math.ceil(months.length / Math.max(2, Math.floor(plotW / 80))));
    months.forEach((ym, i) => { if (i % every) return; const first = points.find((p) => p.date.startsWith(ym)); svg.append(s("text", { x: Math.min(Math.max(x(first.date), AXIS.left + 12), w - AXIS.right - 12), y: H - 8, class: "mn-tick", "text-anchor": "middle" }, monthLabel(ym, getLang(), "short"))); });
    box.replaceChildren(svg);
  });
}

/** Donut of shares: items [{ cat, total, share }] and the class (colour) index of each: classes[i]. */
export function donut(items, classes, { size = 176, ring = 26, describe, centerTop = "", centerBottom = "" } = {}) {
  const r = (size - ring) / 2, c = size / 2, C = 2 * Math.PI * r;
  const svg = s("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: "img", "aria-label": describe, class: "mn-donut" });
  svg.append(s("circle", { cx: c, cy: c, r, fill: "none", class: "mn-donut-track", "stroke-width": ring }));
  let acc = 0;
  items.forEach((it, i) => {
    const len = it.share * C;
    if (len <= 0) return;
    const gap = items.length > 1 ? Math.min(2, len / 3) : 0;
    svg.append(s("circle", { cx: c, cy: c, r, fill: "none", class: classes[i], "stroke-width": ring, "stroke-dasharray": `${Math.max(0.1, len - gap)} ${C}`, "stroke-dashoffset": -acc, transform: `rotate(-90 ${c} ${c})` }));
    acc += len;
  });
  svg.append(s("text", { x: c, y: c - 2, class: "mn-donut-top", "text-anchor": "middle" }, centerTop));
  svg.append(s("text", { x: c, y: c + 15, class: "mn-donut-sub", "text-anchor": "middle" }, centerBottom));
  return svg;
}

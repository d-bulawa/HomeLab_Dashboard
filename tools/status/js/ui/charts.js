// Two small charts drawn with tokens only: the heartbeat strip (Uptime Kuma) and a sparkline (speed).
import { h } from "./dom.js";
import { areaPath } from "../../../shared/chart.js";

const NS = "http://www.w3.org/2000/svg";
export const BEAT_COUNT = 40;

/** One bar per heartbeat, newest right; older slots without data stay empty. data-s: up | slow | down | paused | unknown | none */
export function beatStrip(beats) {
  const shown = beats.slice(-BEAT_COUNT);
  const bars = [];
  for (let i = 0; i < BEAT_COUNT - shown.length; i++) bars.push(h("i", { dataset: { s: "none" } }));
  for (const b of shown) bars.push(h("i", { dataset: { s: b.s } }));
  return h("span", { class: "st-beats", "aria-hidden": "true" }, bars);
}

/** Line + gradient area under it (shared areaPath); the last point gets a dot. values: numbers, oldest first. */
export function sparkline(values, label) {
  const W = 320, H = 64, PAD = 6;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "st-spark");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  if (values.length < 2) return svg;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => [PAD + (i / (values.length - 1)) * (W - 2 * PAD), H - PAD - ((v - lo) / span) * (H - 2 * PAD)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const area = `${line}L${pts[pts.length - 1][0].toFixed(1)} ${H}L${pts[0][0].toFixed(1)} ${H}Z`;
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  svg.append(areaPath(svg, area, "st-area"), mk("path", { d: line, class: "st-line", "vector-effect": "non-scaling-stroke" }));
  return svg;
}

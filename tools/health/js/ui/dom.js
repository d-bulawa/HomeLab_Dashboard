// DOM helpers and the interface icons (24px grid, stroke 1.9, currentColor).
import { h, clear } from "../../../shared/dom.js";

export { h, clear };

const PATHS = {
  home: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  pin: '<path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6ZM12 15v6"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
  flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.6 3-5.4 3.6-9.4 2.4 1.5 3.4 3.7 3.4 5.5 1-.7 1.6-1.9 1.7-3 2.1 1.6 4.3 4.2 4.3 7 0 3.4-2.6 6-6.5 6Z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.5 10.5 6 3h4l2 4 2-4h4l-2.5 7.5M12 12.5l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3.9-1.8Z"/>',
  // activity types
  run: '<circle cx="14" cy="4.5" r="2"/><path d="M6 21l3.5-5.5 3 2.5V21M9.5 15.5 11 9l4 2 2.5 3.5M11 9 7.5 10.5 6 13.5M15 11l-2 4"/>',
  ride: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-1M13.5 5H16l-1 4"/>',
  swim: '<path d="M3 17c2 0 2-1.5 4.5-1.5S10 17 12 17s2.5-1.5 4.5-1.5S19 17 21 17M3 21c2 0 2-1.5 4.5-1.5S10 21 12 21s2.5-1.5 4.5-1.5S19 21 21 21"/><circle cx="16" cy="7" r="2"/><path d="M5 13l4.5-4.5 3 2.5 3.5 2"/>',
  strength: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  walk: '<circle cx="12.5" cy="4.5" r="2"/><path d="M8 21l2.5-6 2 2v4M10.5 15l1-6 3 3.5 2.5 1M11.5 9 8 11v3"/>',
  hike: '<path d="M3 20l6-10 4 6 2.5-3.5L21 20H3Z"/><path d="M9 10l1.5-2.5"/>',
  row: '<path d="M3 17h18M6 17l3-6h6l3 6M9 11l-2-5M15 11l2-5"/>',
  yoga: '<circle cx="12" cy="5" r="2"/><path d="M4 20h16M7 20l5-4 5 4M12 8v8M6 11l6 2 6-2"/>',
  cardio: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  mobility: '<circle cx="12" cy="5" r="2"/><path d="M4 20h16M7 20l5-4 5 4M12 8v8M6 11l6 2 6-2"/>',
  other: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4l2.5 2.5"/>',
};

const NS = "http://www.w3.org/2000/svg";
export function icon(name, { size, label, cls = "hl-ico" } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  if (size) { svg.style.width = `${size}px`; svg.style.height = `${size}px`; }
  if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
  else svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = PATHS[name] || PATHS.other;
  return svg;
}

/** Round icon button (m-circle). */
export function iconButton(name, label, onClick, { cls = "" } = {}) {
  const b = h("button", { type: "button", class: `m-circle ${cls}`.trim(), "aria-label": label, title: label, onclick: onClick });
  b.append(icon(name, { cls: "" }));
  return b;
}

/** Segmented control (m-seg): options [[value, label]], onPick(value). */
export function seg(options, value, onPick, label) {
  const el = h("div", { class: "m-seg", role: "group", "aria-label": label });
  const draw = (v) => el.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === String(v))));
  for (const [v, text] of options) el.append(h("button", { type: "button", dataset: { v: String(v) }, text, onclick: () => { draw(v); onPick(v); } }));
  draw(value);
  return el;
}

export const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

// DOM helpers and the interface icons (24px grid, stroke 1.9, currentColor).
import { h, clear } from "../../../shared/dom.js";

export { h, clear };

const PATHS = {
  home: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
};

const NS = "http://www.w3.org/2000/svg";
export function icon(name, { size, label, cls = "st-ico" } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  if (size) { svg.style.width = `${size}px`; svg.style.height = `${size}px`; }
  if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
  else svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = PATHS[name] || "";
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

// DOM helpers and the interface icons (24px grid, stroke 1.9, currentColor).
import { h, clear } from "../../../shared/dom.js";

export { h, clear };

const PATHS = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  roof: '<path d="M3 12 12 4l9 8M6 10v9h12v-9"/>',
  layers: '<path d="m12 4 9 5-9 5-9-5 9-5Z"/><path d="m3 14 9 5 9-5"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>',
  plan: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 11h7v9M11 4v4M15 11h5"/>',
};

const NS = "http://www.w3.org/2000/svg";
export function icon(name, { size, label, cls = "hm-ico" } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  if (cls) svg.setAttribute("class", cls);
  if (size) { svg.style.width = `${size}px`; svg.style.height = `${size}px`; }
  if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
  else svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = PATHS[name] || "";
  return svg;
}

/** Round icon button (m-circle). */
export function iconButton(name, label, onClick, { cls = "", size } = {}) {
  const b = h("button", { type: "button", class: `m-circle ${cls}`.trim(), "aria-label": label, title: label, onclick: onClick, "data-size": size || null });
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

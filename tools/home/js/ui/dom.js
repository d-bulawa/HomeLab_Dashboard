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
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  cursor: '<path d="M5 3l14 8-6 1.5L10 19 5 3Z"/>',
  wall: '<path d="M4 17 18 5"/><path d="M6 19 20 7"/>',
  door: '<path d="M5 20V4h9v16M5 20h14"/><path d="M14 4c3.5 1 5 4 5 8"/>',
  window: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M12 5v14M4 12h16"/>',
  room: '<path d="M4 6l8-2 8 4-2 11H6L4 6Z"/>',
  ruler: '<path d="m3 17 14-14 4 4L7 21l-4-4Z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v6V4.5a1.5 1.5 0 0 1 3 0V12V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-4.6-2.2L3.6 15a1.5 1.5 0 0 1 2.2-2L8 15"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  plan: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 11h7v9M11 4v4M15 11h5"/>',
  // device icons (ha/entities.js ICONS)
  light: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0V8Z"/><path d="M12 17v4"/>',
  switch: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="16" cy="12" r="2"/>',
  fan: '<circle cx="12" cy="12" r="1.5"/><path d="M12 10.5C12 6 13 3 15.5 3S18 6 12 10.5ZM13.5 12c4.5 0 7.5 1 7.5 3.5S18 18 13.5 12ZM12 13.5c0 4.5-1 7.5-3.5 7.5S6 18 12 13.5ZM10.5 12C6 12 3 11 3 8.5S6 6 10.5 12Z"/>',
  temperature: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z"/><path d="M12 9v7"/>',
  humidity: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>',
  power: '<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z"/>',
  motion: '<circle cx="13" cy="4.5" r="1.5"/><path d="m9 21 2.5-6 2.5 2v4M7 12l3-4h4l3 3 2 0M11.5 15l1-6"/>',
  presence: '<circle cx="12" cy="7" r="3"/><path d="M6 20a6 6 0 0 1 12 0"/><path d="M3 9a9 9 0 0 1 2-5M21 9a9 9 0 0 0-2-5"/>',
  cover: '<path d="M4 4h16M5 4v12h14V4"/><path d="M5 8h14M5 12h14M12 16v4"/>',
  garage: '<path d="M3 10 12 4l9 6v10H3V10Z"/><path d="M7 20v-7h10v7M7 16h10"/>',
  climate: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  alarm: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z"/><path d="M12 9v4M12 16h.01"/>',
  scene: '<path d="m12 3 2 5 5 .5-4 3.5 1.2 5L12 14.5 7.8 17 9 12 5 8.5l5-.5 2-5Z"/>',
  media: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5v-7Z"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
  computer: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M3 19h18"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/>',
  router: '<rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 16.5h.01M11 16.5h.01M17 13V9"/><path d="M14 6a4 4 0 0 1 6 0"/>',
  console: '<path d="M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.5 13h-5l-1.1 1.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4Z"/><path d="M7 10.5v2M6 11.5h2M16 11h.01M18 12.5h.01"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5h.01M8 17.5h.01"/>',
  sensor: '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  generic: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
  house: '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  // light moods
  auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  sunset: '<path d="M7 16a5 5 0 0 1 10 0"/><path d="M3 16h18M12 6v3M5.6 9.6 7 11M18.4 9.6 17 11M7 20h10"/>',
  dusk: '<path d="M8 15a4 4 0 0 1 8 0"/><path d="M3 15h18M6 19h12"/><path d="M17 4.5a3 3 0 0 0 2.5 4.5 3 3 0 0 1-2.5-4.5Z"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/><path d="M17 3v3M15.5 4.5h3"/>',
  turnleft: '<path d="M4 8h11a5 5 0 0 1 0 10H9"/><path d="m8 4-4 4 4 4"/>',
  turnright: '<path d="M20 8H9a5 5 0 0 0 0 10h6"/><path d="m16 4 4 4-4 4"/>',
  device: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  cabinet: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 3v18M10 11v2M14 11v2"/>',
  shelf: '<path d="M4 3v18M20 3v18M4 9h16M4 15h16M4 21h16"/><path d="M7 9V5.5h2.5V9M13 15v-3.5h2V15"/>',
  box: '<path d="M3 8l9-4 9 4-9 4-9-4Z"/><path d="M3 8v8l9 4 9-4V8M12 12v8"/>',
  drawer: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16M10 8h4M10 16h4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/>',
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

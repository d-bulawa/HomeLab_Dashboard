// DOM helpers (h/clear from tools/shared) and the interface icons (24px grid, stroke,
// currentColor). Category icons are drawn large and faint on photo placeholders.
import { h, clear } from "../../../shared/dom.js";

export { h, clear };

const PATHS = {
  home: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6"/><path d="M4 3v5.6h5.6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  unlink: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1M4 4l16 16"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  crop: '<path d="M6 2v16h16M2 6h16v16"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8 11h6"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  heart: '<path d="M12 20s-7.5-4.4-9.2-9A4.8 4.8 0 0 1 12 6.6 4.8 4.8 0 0 1 21.2 11c-1.7 4.6-9.2 9-9.2 9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  scale: '<path d="M12 4v16M5 8h14M5 8l-3 7h6zM19 8l-3 7h6z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  basket: '<path d="M3 10h18l-2 10H5zM8 10l4-6 4 6"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21a2 2 0 0 1 2-2h13v2"/><path d="M9 7h6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  chef: '<path d="M7 14a4 4 0 1 1 1.5-7.7A4 4 0 0 1 16 6a4 4 0 1 1 1 8v6H7z"/><path d="M7 17h10"/>',
  // category placeholders
  utensils: '<path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v6M9 3v6M17 21V3c-2 1-3 4-3 7s1 4 3 4"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0zM8 7c0-1 1-1 1-2M12 7c0-1 1-1 1-2M16 7c0-1 1-1 1-2M9 20h6"/>',
  egg: '<path d="M12 3c3.5 0 7 6 7 11a7 7 0 0 1-14 0c0-5 3.5-11 7-11z"/>',
  leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15zM5 19l8-8"/>',
  cake: '<path d="M4 21h16v-8H4zM4 16c2 1 4-1 6 0s4 1 6 0 3-1 4 0M12 13V9M12 6.5a1 1 0 0 1 0-2"/>',
  bread: '<path d="M5 20V11a4 4 0 0 1 0-6h14a4 4 0 0 1 0 6v9zM9 9l2 2M13 9l2 2"/>',
  cup: '<path d="M6 4h12l-1.5 16h-9zM6.5 9h11"/>',
  jar: '<path d="M8 3h8M7 6h10v14a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1zM7 10h10"/>',
  pot: '<path d="M4 9h16v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM2 9h2M20 9h2M10 6h4"/>',
  carrot: '<path d="M14 10 4 20M14 10c2-2 5-2 6 0-1 2-3 3-6 0zM14 10c-1-3 0-5 2-6M8 12l1.5 1.5M10.5 9.5 12 11"/>',
};

export const CATEGORY_ICON = { breakfast: "egg", starters: "leaf", soups: "bowl", salads: "leaf", mains: "pot", sides: "carrot", desserts: "cake", baking: "bread", drinks: "cup", basics: "jar" };

const NS = "http://www.w3.org/2000/svg";
export function icon(name, { size, label, cls = "m-ico" } = {}) {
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
export function iconButton(name, label, onClick, { cls = "", size, expanded, pressed, id, disabled, haspopup } = {}) {
  const b = h("button", { type: "button", class: `m-circle ${cls}`.trim(), "aria-label": label, title: label, onclick: onClick, id, disabled, "aria-haspopup": haspopup, "data-size": size });
  if (expanded != null) b.setAttribute("aria-expanded", String(expanded));
  if (pressed != null) b.setAttribute("aria-pressed", String(pressed));
  b.append(icon(name, { cls: "" }));
  return b;
}

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const PHONE = "(max-width: 760px)";
export const isPhone = () => window.matchMedia(PHONE).matches;

let uid = 0;
export const nextId = (p = "ml") => `${p}-${++uid}`;

/** Object URL cache for blobs that belong to file ids (revoked on reset). */
export class BlobUrls {
  constructor(load) { this.load = load; this.map = new Map(); }
  get(id) {
    if (!this.map.has(id)) {
      const p = this.load(id).then((b) => URL.createObjectURL(b));
      this.map.set(id, p);
      p.catch(() => this.map.delete(id));
    }
    return this.map.get(id);
  }
  reset() { for (const p of this.map.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); this.map.clear(); }
}

/** Screen-reader announcement in a shared polite live region. */
export function announce(text) {
  let el = document.getElementById("ml-live");
  if (!el) { el = h("div", { id: "ml-live", class: "ml-sr", "aria-live": "polite", role: "status" }); document.body.append(el); }
  el.textContent = "";
  setTimeout(() => { el.textContent = text; }, 30);
}

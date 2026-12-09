// Shared by every tool: the header logo opens the tool overview (app launcher), the same grid the
// dashboard shows when its logo is clicked. Dashboard tile first, then the favorites in their order
// ("np-favorites"), then all other cards in dashboard order. The list comes from the dashboard
// (custom.js writes "np-apps" to localStorage on the same origin); before the dashboard has been
// opened once (or on GitHub Pages without it), a built-in list of the own tools is used.
// Styles: launcher.css next to this file (loaded once by launcherLogo, tokens only).

import { h } from "./dom.js";
import { getLang } from "./prefs.js";
import { openPopover, closePopover, isOpen } from "./popover.js";

const TEXT = {
  en: { open: "All tools", dashboard: "Dashboard", favorites: "Favorites", all: "All Tools" },
  de: { open: "Alle Tools", dashboard: "Dashboard", favorites: "Favoriten", all: "Alle Tools" },
};
const tx = (k) => (TEXT[getLang()] || TEXT.en)[k];

// Fallback without the dashboard's list: own tools only, relative to this file (works under /<repo>/ too)
const OWN = [
  ["Family Tree", "Stammbaum", "family", "family-tree"], ["Health", "Gesundheit", "health", "health"],
  ["Library", "Library", "library", "library"], ["Meals", "Rezepte", "meals", "meals"],
  ["Money", "Finanzen", "money", "money"], ["Music Player", "Music Player", "music-player", "music-player"],
  ["PDF Editor", "PDF Editor", "pdf-editor", "pdf-editor"], ["Status", "Status", "status", "status"],
];
const here = (p) => new URL(p, import.meta.url).href;

function readApps() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem("np-apps") || "null"); } catch { /* ignore */ }
  if (data && Array.isArray(data.items) && data.items.length) return data;
  return {
    dashboard: null,
    items: OWN.map(([name, de, dir, slug]) => ({
      name, de, href: here(`../${dir}/index.html`), target: "_self", img: here(`../../images/tiles/${slug}.webp`), titled: true,
    })),
  };
}
function readFavorites() {
  try { const f = JSON.parse(localStorage.getItem("np-favorites") || "null"); return Array.isArray(f) ? f : []; } catch { return []; }
}

let cssDone = false;
function ensureCss() {
  if (cssDone) return;
  cssDone = true;
  document.head.append(h("link", { rel: "stylesheet", href: here("./launcher.css") }));
}

function tile({ name, label, href, target, img, titled, colors, current, logo }) {
  const icon = h("span", { class: "lx-icon", "aria-hidden": "true" });
  if (colors) { icon.style.setProperty("--lx-g1", colors[0]); icon.style.setProperty("--lx-g2", colors[1]); }
  if (logo) { icon.classList.add("lx-logo"); icon.append(h("img", { src: logo, alt: "" })); }
  else if (img) {
    // only show the picture once it really loads (the fallback list may name a file that is missing)
    const probe = new Image();
    probe.onload = () => { icon.classList.add("lx-has-img"); icon.style.setProperty("--lx-img", `url("${img}")`); };
    probe.src = img;
    if (titled) icon.classList.add("lx-titled");
  }
  return h("a", { class: "lx-app", href, target: target === "_blank" ? "_blank" : null, rel: target === "_blank" ? "noreferrer" : null,
    title: label, "aria-current": current ? "page" : null, onclick: () => closePopover({ restoreFocus: false }) },
  icon, h("span", { class: "lx-name", text: label }));
}

/**
 * launcherLogo(img, { current, dashboardUrl }) → the header logo as a button that opens the overview.
 * current: card name of this tool (marked in the grid). dashboardUrl: fallback address of the dashboard.
 */
export function launcherLogo(img, { current = "", dashboardUrl = "" } = {}) {
  ensureCss();
  const btn = h("button", { type: "button", class: "m-logo lx-btn", "aria-haspopup": "dialog", "aria-expanded": "false",
    "aria-label": tx("open"), title: tx("open") }, img);
  btn.addEventListener("click", () => {
    if (isOpen("launcher")) { closePopover(); return; }
    btn.setAttribute("aria-label", tx("open"));
    btn.title = tx("open");
    openPopover({ id: "launcher", anchor: btn, label: tx("open"), width: 392, focus: false, content: () => content(current, dashboardUrl) });
  });
  return btn;
}

function content(current, dashboardUrl) {
  const data = readApps();
  const de = getLang() === "de";
  const favs = readFavorites();
  const byName = new Map(data.items.map((it) => [it.name, it]));
  const mk = (it) => tile({ ...it, label: de ? it.de || it.name : it.name, current: it.name === current });
  const favItems = favs.filter((n) => byName.has(n)).map((n) => byName.get(n));
  const rest = data.items.filter((it) => !favs.includes(it.name));
  const dash = data.dashboard || dashboardUrl || here("../../");
  const root = h("div", { class: "lx-root" },
    h("div", { class: "lx-grid lx-top" }, tile({ label: tx("dashboard"), href: dash, target: "_self", logo: here("../../images/logo.png") })));
  [[tx("favorites"), favItems], [tx("all"), rest]].forEach(([title, list]) => {
    if (!list.length) return;
    root.append(h("div", { class: "lx-title", text: title }), h("div", { class: "lx-grid" }, list.map(mk)));
  });
  return root;
}

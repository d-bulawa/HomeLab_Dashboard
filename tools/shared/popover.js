// Shared by the tools (family, music-player, meals).
// One popover at a time (design system rule). Desktop: m-popover anchored below
// (or above) its button, kept 12px inside the viewport. Phone: a bottom sheet with a
// backdrop. Esc and outside clicks close it; focus returns to the anchor.

import { h } from "./dom.js";

// Class prefix of the tool (its CSS styles PREFIX-pop, -sheet, -backdrop and #PREFIX-toast),
// the class of the sheet grip and the phone breakpoint.
const cfg = { prefix: "m", grip: "m-sheet-grip", phone: "(max-width: 760px)" };
export function configurePopover(opts) { Object.assign(cfg, opts); }
const isPhone = () => window.matchMedia(cfg.phone).matches;

let current = null;

export function closePopover({ restoreFocus = true } = {}) {
  if (!current) return;
  const { root, backdrop, anchor, onClose, onKey, onDown } = current;
  current = null;
  document.removeEventListener("keydown", onKey, true);
  document.removeEventListener("pointerdown", onDown, true);
  root.remove();
  backdrop?.remove();
  anchor?.setAttribute?.("aria-expanded", "false");
  onClose?.();
  if (restoreFocus && anchor && document.contains(anchor)) anchor.focus({ preventScroll: true });
}

export function isOpen(id) { return current?.id === id; }

/**
 * open({ id, anchor, label, role, content, width, placement: "below"|"above", sheet: bool, onClose })
 * content: Node, or (close) => Node
 */
export function openPopover({ id, anchor, label, role = "dialog", content, width = 280, placement = "below", sheet, onClose, focus = true }) {
  closePopover({ restoreFocus: false });
  const asSheet = sheet ?? isPhone();
  const root = h("div", {
    class: asSheet ? `m-popover ${cfg.prefix}-sheet` : `m-popover ${cfg.prefix}-pop`,
    role, "aria-label": label, "aria-modal": asSheet && role === "dialog" ? "true" : null, tabindex: "-1",
  });
  let backdrop = null;
  if (asSheet) {
    backdrop = h("div", { class: `${cfg.prefix}-backdrop`, "aria-hidden": "true" });
    root.append(h("div", { class: cfg.grip, "aria-hidden": "true" }));
    document.body.append(backdrop);
  } else root.style.width = `${width}px`;
  const close = () => closePopover();
  root.append(typeof content === "function" ? content(close) : content);
  document.body.append(root);
  anchor?.setAttribute?.("aria-expanded", "true");

  if (!asSheet && anchor) position(root, anchor, placement);

  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePopover(); }
    else if (e.key === "Tab" && asSheet) trapTab(e, root);
  };
  const onDown = (e) => {
    if (root.contains(e.target) || (anchor && anchor.contains(e.target))) return;
    closePopover({ restoreFocus: false });
  };
  document.addEventListener("keydown", onKey, true);
  setTimeout(() => document.addEventListener("pointerdown", onDown, true), 0);
  current = { id, root, backdrop, anchor, onClose, onKey, onDown };
  if (focus) {
    const first = root.querySelector("[data-autofocus]") || root.querySelector("input, button:not([disabled]), [tabindex='0'], [role=menuitem], [role=radio][aria-checked=true]");
    (first || root).focus({ preventScroll: true });
  }
  return root;
}

function position(root, anchor, placement) {
  const r = anchor.getBoundingClientRect();
  const w = root.offsetWidth, hgt = root.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  let left = r.right - w;
  if (left < 12) left = Math.min(r.left, vw - w - 12);
  left = Math.max(12, Math.min(left, vw - w - 12));
  let top = placement === "above" ? r.top - hgt - 8 : r.bottom + 8;
  if (top + hgt > vh - 12) top = Math.max(12, r.top - hgt - 8);
  if (top < 12) top = 12;
  root.style.left = `${left + window.scrollX}px`;
  root.style.top = `${top + window.scrollY}px`;
  root.style.maxHeight = `${vh - 24}px`;
}

function trapTab(e, root) {
  const items = [...root.querySelectorAll("button:not([disabled]), input, [tabindex='0']")].filter((x) => x.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/** Arrow-key navigation for role=menu lists. */
export function menuKeys(menu) {
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("[role=menuitem]:not([disabled]), [role=menuitemcheckbox]")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
  });
}

let toastTimer = null;
/** Short status message (role=status), e.g. "Added to Focus." */
export function toast(text, { error = false } = {}) {
  let el = document.getElementById(`${cfg.prefix}-toast`);
  if (!el) { el = h("div", { id: `${cfg.prefix}-toast`, role: "status", "aria-live": "polite" }); document.body.append(el); }
  el.textContent = text;
  el.dataset.error = error ? "true" : "";
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), 3200);
}

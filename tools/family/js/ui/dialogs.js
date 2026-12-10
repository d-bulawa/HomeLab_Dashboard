// Modal dialog (m-scrim + m-dialog, focus trapped, Esc closes, focus returns), inline
// confirmation (no confirm()), the lightbox for photos and documents, and the photo crop.

import { h, icon, iconButton, clear, nextId } from "./dom.js";
import { closePopover } from "./popover.js";
import { t } from "../i18n.js";
import { loadImage, cropSquare } from "../data/images.js";

const stack = [];

export function openDialog({ title, content, wide = false, cls = "", onClose, label }) {
  closePopover({ restoreFocus: false });
  const opener = document.activeElement;
  const titleId = nextId("fam-dlg");
  const dialog = h("div", { class: `m-dialog fam-dialog ${wide ? "fam-wide" : ""} ${cls}`.trim(), role: "dialog", "aria-modal": "true", "aria-labelledby": title ? titleId : null, "aria-label": title ? null : label, tabindex: "-1" });
  const scrim = h("div", { class: "m-scrim fam-scrim" });
  const wrap = h("div", { class: "fam-modal" }, scrim, dialog);
  let closed = false;
  const close = (val) => {
    if (closed) return;
    closed = true;
    wrap.remove();
    document.removeEventListener("keydown", onKey, true);
    stack.splice(stack.indexOf(close), 1);
    document.body.classList.toggle("fam-noscroll", stack.length > 0);
    onClose?.(val);
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };
  const head = title ? h("div", { class: "fam-dialoghead" }, h("h2", { class: "m-dialog-title", id: titleId }, title), iconButton("x", t("Close"), () => close(), { size: "xs" })) : null;
  dialog.append(...[head, typeof content === "function" ? content(close) : content].flat().filter(Boolean));
  scrim.addEventListener("click", () => close());
  const onKey = (e) => {
    if (stack[stack.length - 1] !== close) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") trap(e, dialog);
  };
  document.addEventListener("keydown", onKey, true);
  document.body.append(wrap);
  document.body.classList.add("fam-noscroll");
  stack.push(close);
  const first = dialog.querySelector("[data-autofocus]") || dialog.querySelector("input:not([type=hidden]), select, textarea, button:not([disabled])");
  (first || dialog).focus({ preventScroll: true });
  return { close, dialog };
}

function trap(e, root) {
  const items = [...root.querySelectorAll("button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex='0']")].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/**
 * Inline confirmation: the trigger is replaced by a short notice with Cancel / confirm.
 * Nothing happens until the confirm button is pressed.
 */
export function confirmInline(trigger, { text, confirm, onConfirm, level = "warn" }) {
  const parent = trigger.parentNode;
  if (!parent) return;
  const cancelBtn = h("button", { type: "button", class: "m-btn", "data-variant": "ghost" }, t("Cancel"));
  const okBtn = h("button", { type: "button", class: "m-btn", "data-variant": "ink" }, confirm);
  const box = h("div", { class: "m-notice fam-confirm", "data-level": level, role: "group", "aria-label": text },
    h("div", { class: "fam-confirmtext" }, h("span", {}, text), h("div", { class: "fam-confirmbar" }, cancelBtn, okBtn)));
  const restore = () => { box.replaceWith(trigger); trigger.focus(); };
  cancelBtn.addEventListener("click", restore);
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); restore(); } });
  okBtn.addEventListener("click", async () => { okBtn.disabled = true; cancelBtn.disabled = true; try { await onConfirm(); } finally { if (box.isConnected) box.replaceWith(trigger); } });
  trigger.replaceWith(box);
  cancelBtn.focus();
}

/**
 * Lightbox for photos and documents. items: [{ kind: "image"|"pdf"|"text", url | load(): Promise<string>, title, sub }]
 */
export function openLightbox(items, index = 0, { title = t("Preview") } = {}) {
  let i = index;
  const stage = h("div", { class: "fam-lbstage" });
  const cap = h("div", { class: "fam-lbcap", "aria-live": "polite" });
  const prev = iconButton("chevronLeft", t("Previous"), () => show(i - 1), { cls: "fam-lbnav" });
  const next = iconButton("chevronRight", t("Next"), () => show(i + 1), { cls: "fam-lbnav" });
  const { close, dialog } = openDialog({
    label: title, cls: "m-lightbox fam-lightbox",
    content: (close) => [h("div", { class: "fam-lbbar" }, cap, iconButton("x", t("Close"), () => close(), { cls: "fam-lbclose" })), h("div", { class: "fam-lbbody" }, prev, stage, next)],
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.target.closest("iframe, pre")) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); show(i - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(i + 1); }
  });
  let token = 0;
  async function show(k) {
    if (k < 0 || k >= items.length) return;
    i = k;
    const it = items[i];
    prev.hidden = next.hidden = items.length < 2;
    prev.disabled = i === 0; next.disabled = i === items.length - 1;
    clear(cap, h("b", {}, it.title || ""), it.sub ? h("span", {}, it.sub) : null, items.length > 1 ? h("span", {}, `${i + 1} / ${items.length}`) : null);
    clear(stage, h("div", { class: "fam-spinner", role: "status" }, t("Loading…")));
    const my = ++token;
    try {
      const url = it.url || (await it.load());
      if (my !== token) return;
      if (it.kind === "image") clear(stage, h("img", { src: url, alt: it.title || "" }));
      else if (it.kind === "pdf") clear(stage, h("iframe", { src: url, title: it.title || "PDF", class: "fam-lbdoc" }));
      else {
        const text = await (await fetch(url)).text();
        if (my !== token) return;
        clear(stage, h("pre", { class: "fam-lbtext", tabindex: "0" }, text));
      }
    } catch (err) {
      if (my === token) clear(stage, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Could Not Load the File: {msg}", { msg: err?.message || "" })));
    }
  }
  show(i);
  return close;
}

/** Crop a square profile photo. Resolves a 640 px JPEG Blob, or null when cancelled. */
export function openCrop(file) {
  return new Promise(async (resolve) => {
    let loaded;
    try { loaded = await loadImage(file); } catch { resolve(null); return; }
    const { img, url } = loaded;
    const W = Math.min(320, Math.max(200, window.innerWidth - 96)), H = W;
    const base = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    let zoom = 1, cx = img.naturalWidth / 2, cy = img.naturalHeight / 2; // crop centre in image px
    const side0 = Math.min(img.naturalWidth, img.naturalHeight);
    const picture = h("img", { src: url, alt: "", draggable: "false" });
    const ring = h("div", { class: "m-crop-ring" });
    const area = h("div", { class: "m-crop fam-crop", style: `width:${W}px;height:${H}px`, tabindex: "0", role: "application", "aria-label": t("Photo crop. Drag or use arrow keys to move, plus and minus to zoom.") }, picture, ring);
    const range = h("input", { type: "range", min: "1", max: "4", step: "0.01", value: "1", class: "fam-range", "aria-label": t("Zoom") });
    let result = null;
    const layout = () => {
      const side = side0 / zoom;
      cx = Math.min(Math.max(cx, side / 2), img.naturalWidth - side / 2);
      cy = Math.min(Math.max(cy, side / 2), img.naturalHeight - side / 2);
      // show the whole image, ring marks the crop
      const s = base;
      Object.assign(picture.style, { width: `${img.naturalWidth * s}px`, height: `${img.naturalHeight * s}px`, left: `${(W - img.naturalWidth * s) / 2}px`, top: `${(H - img.naturalHeight * s) / 2}px` });
      const ox = (W - img.naturalWidth * s) / 2, oy = (H - img.naturalHeight * s) / 2;
      Object.assign(ring.style, { width: `${side * s}px`, height: `${side * s}px`, left: `${ox + (cx - side / 2) * s}px`, top: `${oy + (cy - side / 2) * s}px` });
    };
    let drag = null;
    area.addEventListener("pointerdown", (e) => { area.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, cx, cy }; });
    area.addEventListener("pointermove", (e) => { if (!drag) return; cx = drag.cx + (e.clientX - drag.x) / base; cy = drag.cy + (e.clientY - drag.y) / base; layout(); });
    area.addEventListener("pointerup", () => { drag = null; });
    area.addEventListener("keydown", (e) => {
      const step = (side0 / zoom) * 0.05;
      const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (k) { e.preventDefault(); cx += k[0]; cy += k[1]; layout(); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom = Math.min(4, zoom * 1.1); range.value = zoom; layout(); }
      else if (e.key === "-") { e.preventDefault(); zoom = Math.max(1, zoom / 1.1); range.value = zoom; layout(); }
    });
    range.addEventListener("input", () => { zoom = Number(range.value); layout(); });
    const { close } = openDialog({
      title: t("Crop Profile Photo"),
      onClose: () => { URL.revokeObjectURL(url); resolve(result); },
      content: (close) => [
        h("div", { class: "fam-dialogbody" }, area, h("label", { class: "fam-rangerow" }, icon("zoomOut"), range, icon("zoomIn")),
          h("p", { class: "m-hint" }, t("Saved as a 640 × 640 px copy. The original is not kept."))),
        h("div", { class: "fam-dialogbar" },
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
          h("button", { type: "button", class: "m-btn", onclick: async () => {
            const side = side0 / zoom;
            result = await cropSquare(img, { sx: cx - side / 2, sy: cy - side / 2, ss: side }, 640);
            close();
          } }, t("Use Photo"))),
      ],
    });
    layout();
    void close;
  });
}

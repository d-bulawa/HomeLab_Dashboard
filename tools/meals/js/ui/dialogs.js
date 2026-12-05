// Modal dialog (m-scrim + m-dialog, focus trapped, Esc closes, focus returns), inline
// confirmation (no confirm()) and the 2:1 photo crop. Pattern from Mace Family.

import { h, icon, iconButton, nextId } from "./dom.js";
import { closePopover } from "./popover.js";
import { t } from "../i18n.js";
import { loadImage, cropWide } from "../data/images.js";

const stack = [];

export function openDialog({ title, content, wide = false, cls = "", onClose, label }) {
  closePopover({ restoreFocus: false });
  const opener = document.activeElement;
  const titleId = nextId("ml-dlg");
  const dialog = h("div", { class: `m-dialog ml-dialog ${wide ? "ml-wide" : ""} ${cls}`.trim(), role: "dialog", "aria-modal": "true", "aria-labelledby": title ? titleId : null, "aria-label": title ? null : label, tabindex: "-1" });
  const scrim = h("div", { class: "m-scrim ml-scrim" });
  const wrap = h("div", { class: "ml-modal" }, scrim, dialog);
  let closed = false;
  const close = (val) => {
    if (closed) return;
    closed = true;
    wrap.remove();
    document.removeEventListener("keydown", onKey, true);
    stack.splice(stack.indexOf(close), 1);
    document.body.classList.toggle("ml-noscroll", stack.length > 0);
    onClose?.(val);
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };
  const head = title ? h("div", { class: "ml-dialoghead" }, h("h2", { class: "m-dialog-title", id: titleId }, title), iconButton("x", t("Close"), () => close(), { size: "xs" })) : null;
  dialog.append(...[head, typeof content === "function" ? content(close) : content].flat().filter(Boolean));
  scrim.addEventListener("click", () => close());
  const onKey = (e) => {
    if (stack[stack.length - 1] !== close) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") trap(e, dialog);
  };
  document.addEventListener("keydown", onKey, true);
  document.body.append(wrap);
  document.body.classList.add("ml-noscroll");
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

/** Inline confirmation: the trigger is replaced by a notice with Cancel / confirm. */
export function confirmInline(trigger, { text, confirm, onConfirm, level = "warn" }) {
  if (!trigger.parentNode) return;
  const cancelBtn = h("button", { type: "button", class: "m-btn", "data-variant": "ghost" }, t("Cancel"));
  const okBtn = h("button", { type: "button", class: "m-btn", "data-variant": "ink" }, confirm);
  const box = h("div", { class: "m-notice ml-confirm", "data-level": level, role: "group", "aria-label": text },
    h("div", { class: "ml-confirmtext" }, h("span", {}, text), h("div", { class: "ml-confirmbar" }, cancelBtn, okBtn)));
  const restore = () => { box.replaceWith(trigger); trigger.focus(); };
  cancelBtn.addEventListener("click", restore);
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); restore(); } });
  okBtn.addEventListener("click", async () => { okBtn.disabled = true; cancelBtn.disabled = true; try { await onConfirm(); } finally { if (box.isConnected) box.replaceWith(trigger); } });
  trigger.replaceWith(box);
  cancelBtn.focus();
}

/** Crop a 2:1 recipe photo. Resolves a JPEG Blob (up to 1600 × 800), or null when cancelled. */
export function openCrop(file) {
  return new Promise(async (resolve) => {
    let loaded;
    try { loaded = await loadImage(file); } catch { resolve(null); return; }
    const { img, url } = loaded;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const W = Math.min(440, Math.max(240, window.innerWidth - 72)), H = Math.round(W * 0.75);
    const base = Math.min(W / nw, H / nh);
    const full = Math.min(nw, nh * 2); // widest 2:1 frame that fits
    let zoom = 1, cx = nw / 2, cy = nh / 2;
    const picture = h("img", { src: url, alt: "", draggable: "false" });
    const frame = h("div", { class: "ml-cropframe" });
    const area = h("div", { class: "m-crop ml-crop", style: `width:${W}px;height:${H}px`, tabindex: "0", role: "application", "aria-label": t("Photo crop. Drag or use arrow keys to move, plus and minus to zoom.") }, picture, frame);
    const range = h("input", { type: "range", min: "1", max: "4", step: "0.01", value: "1", class: "ml-range", "aria-label": t("Zoom") });
    let result = null;
    const layout = () => {
      const fw = full / zoom, fh = fw / 2;
      cx = Math.min(Math.max(cx, fw / 2), nw - fw / 2);
      cy = Math.min(Math.max(cy, fh / 2), nh - fh / 2);
      const ox = (W - nw * base) / 2, oy = (H - nh * base) / 2;
      Object.assign(picture.style, { width: `${nw * base}px`, height: `${nh * base}px`, left: `${ox}px`, top: `${oy}px` });
      Object.assign(frame.style, { width: `${fw * base}px`, height: `${fh * base}px`, left: `${ox + (cx - fw / 2) * base}px`, top: `${oy + (cy - fh / 2) * base}px` });
    };
    let drag = null;
    area.addEventListener("pointerdown", (e) => { area.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, cx, cy }; });
    area.addEventListener("pointermove", (e) => { if (!drag) return; cx = drag.cx + (e.clientX - drag.x) / base; cy = drag.cy + (e.clientY - drag.y) / base; layout(); });
    area.addEventListener("pointerup", () => { drag = null; });
    area.addEventListener("keydown", (e) => {
      const step = (full / zoom) * 0.04;
      const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (k) { e.preventDefault(); cx += k[0]; cy += k[1]; layout(); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom = Math.min(4, zoom * 1.1); range.value = zoom; layout(); }
      else if (e.key === "-") { e.preventDefault(); zoom = Math.max(1, zoom / 1.1); range.value = zoom; layout(); }
    });
    range.addEventListener("input", () => { zoom = Number(range.value); layout(); });
    openDialog({
      title: t("Crop Photo"),
      onClose: () => { URL.revokeObjectURL(url); resolve(result); },
      content: (close) => [
        h("div", { class: "ml-dialogbody" }, area, h("label", { class: "ml-rangerow" }, icon("zoomOut"), range, icon("zoomIn")),
          h("p", { class: "m-hint" }, t("Saved as a 2:1 copy up to 1600 px wide. The original is not kept."))),
        h("div", { class: "ml-dialogbar" },
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
          h("button", { type: "button", class: "m-btn", onclick: async () => {
            const fw = full / zoom;
            result = await cropWide(img, { sx: cx - fw / 2, sy: cy - fw / 4, sw: fw, sh: fw / 2 });
            close();
          } }, t("Use Photo"))),
      ],
    });
    layout();
  });
}

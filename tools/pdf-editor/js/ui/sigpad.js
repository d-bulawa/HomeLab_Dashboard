// Signature and stamp popovers. The signature is drawn with the pointer (mouse, pen, finger) or
// loaded from an image; the result is a transparent PNG cropped to the ink. Stamps are text boxes
// with a border (presets or own text). Both hand their result to onDone; nothing is stored.

import { h, btn, seg } from "./dom.js";
import { openPopover } from "./popover.js";
import { picker } from "./files.js";
import { t, locale } from "../i18n.js";
import { INKS } from "../model/items.js";

const css = (c) => `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`;

export function openSignature(anchor, { onImage, onFile }) {
  let ink = "blue";
  let strokes = 0;
  const canvas = h("canvas", { class: "pe-sigpad", width: 960, height: 360, "aria-label": t("Signature area: draw with the mouse, a pen or your finger") });
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 5;
  let last = null;
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) }; };
  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); last = pos(e); ctx.strokeStyle = css(INKS[ink]); ctx.beginPath(); ctx.arc(last.x, last.y, 2.4, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); strokes++; use.disabled = false; });
  canvas.addEventListener("pointermove", (e) => {
    if (!last) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y);
    const mx = (last.x + p.x) / 2, my = (last.y + p.y) / 2;
    ctx.quadraticCurveTo(last.x, last.y, mx, my); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
  });
  const end = () => { last = null; };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  const input = picker((f) => { close?.(); onFile(f[0]); }, { multiple: false, accept: "image/png,image/jpeg,image/webp" });
  const use = btn(t("Use Signature"), () => {
    const png = cropped(canvas);
    if (!png) return;
    close?.();
    png.toBlob((b) => onImage(b), "image/png");
  }, { iconName: "check", disabled: true });
  let close = null;
  openPopover({
    id: "sign", anchor, label: t("Signature"), width: 520,
    content: (c) => { close = c; return h("div", { class: "pe-form" },
      h("div", { class: "m-pop-title", text: t("Draw Your Signature") }),
      h("div", { class: "pe-sigwrap" }, canvas),
      h("div", { class: "pe-endrow pe-spread" },
        seg([["blue", t("Blue")], ["black", t("Black")]], ink, (v) => { ink = v; }, t("Ink")),
        btn(t("Clear"), () => { ctx.clearRect(0, 0, canvas.width, canvas.height); strokes = 0; use.disabled = true; }, { variant: "ghost" })),
      h("div", { class: "pe-endrow pe-spread" }, btn(t("Upload Image Instead"), () => input.click(), { iconName: "upload", variant: "ghost" }), use),
      h("p", { class: "m-hint pe-pnote", text: t("A drawn or pictured signature is not a certificate signature. For that, see Convert & Sign.") }),
      input); },
  });
}

// Smallest PNG around the ink (with a little room), or null when empty.
function cropped(src) {
  const { width: w, height: hgt } = src;
  const data = src.getContext("2d").getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const pad = 8;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hgt - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d").drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

const PRESETS = ["Approved", "Draft", "Paid", "Received", "Copy", "Confidential"];

export function openStamp(anchor, { onStamp }) {
  let color = "green";
  const today = new Date().toLocaleDateString(locale());
  const own = h("input", { class: "m-input", type: "text", placeholder: t("Own Text"), "aria-label": t("Own Text") });
  let close = null;
  const pick = (text) => { if (!text.trim()) return; close?.(); onStamp({ text: text.trim(), color }); };
  openPopover({
    id: "stamp", anchor, label: t("Stamp"), width: 340,
    content: (c) => { close = c; return h("div", { class: "pe-form" },
      h("div", { class: "m-pop-title", text: t("Choose a Stamp") }),
      h("div", { class: "pe-stamps" }, PRESETS.map((p) => h("button", { type: "button", class: "m-chip pe-stampbtn", onclick: () => pick(`${t(p)} ${today}`) }, t(p)))),
      h("label", { class: "m-field pe-pfield" }, h("span", { class: "m-label", text: t("Own Text") }), own),
      h("div", { class: "pe-endrow pe-spread" },
        seg([["green", t("Green")], ["blue", t("Blue")], ["gray", t("Gray")], ["black", t("Black")]], color, (v) => { color = v; }, t("Ink")),
        btn(t("Use"), () => pick(own.value), { iconName: "check" }))); },
  });
  own.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); pick(own.value); } });
}

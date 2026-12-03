// Horizontal slider (role=slider) for seek and volume: pointer drag and keyboard
// (arrows, PageUp/PageDown, Home/End). onInput fires while dragging, onCommit once.

import { h } from "./dom.js";

export function slider({ label, value = 0, max = 100, step = 1, bigStep = 10, valueText, onInput, onCommit, cls = "", disabled = false }) {
  const fill = h("div", { class: "mp-fill" });
  const knob = h("div", { class: "mp-knob" });
  const el = h("div", { class: `mp-track ${cls}`.trim(), role: "slider", tabindex: disabled ? "-1" : "0", "aria-label": label, "aria-valuemin": "0" }, fill, knob);
  let cur = value, mx = max, dragging = false, off = disabled;

  function draw() {
    const pct = mx > 0 ? Math.max(0, Math.min(100, (cur / mx) * 100)) : 0;
    fill.style.width = `${pct}%`;
    knob.style.left = `${pct}%`;
    el.setAttribute("aria-valuemax", String(Math.round(mx)));
    el.setAttribute("aria-valuenow", String(Math.round(cur)));
    if (valueText) el.setAttribute("aria-valuetext", valueText(cur, mx));
    el.setAttribute("aria-disabled", off ? "true" : "false");
  }
  const fromX = (x) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / (r.width || 1))) * mx; };

  el.addEventListener("pointerdown", (e) => {
    if (off || e.button !== 0) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    dragging = true;
    el.classList.add("is-drag");
    el.setPointerCapture(e.pointerId);
    cur = fromX(e.clientX); draw(); onInput?.(cur);
  });
  el.addEventListener("pointermove", (e) => { if (!dragging) return; cur = fromX(e.clientX); draw(); onInput?.(cur); });
  const end = () => { if (!dragging) return; dragging = false; el.classList.remove("is-drag"); onCommit?.(cur); };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    if (off) return;
    const map = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: bigStep, PageDown: -bigStep };
    let v = null;
    if (e.key in map) v = cur + map[e.key];
    else if (e.key === "Home") v = 0;
    else if (e.key === "End") v = mx;
    if (v == null) return;
    e.preventDefault();
    cur = Math.max(0, Math.min(mx, v)); draw(); onInput?.(cur); onCommit?.(cur);
  });
  draw();
  return {
    el,
    get dragging() { return dragging; },
    set(v, m = mx) { if (dragging) return; cur = v; mx = m; draw(); },
    disable(d) { off = d; el.tabIndex = d ? -1 : 0; draw(); },
  };
}

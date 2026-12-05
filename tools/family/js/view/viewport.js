// Pan and zoom for the tree: mouse drag, wheel zooms (trackpad pinch arrives as ctrl+wheel),
// two-finger pinch on touch, keyboard (+ − 0 and arrows). The view is { x, y, s }:
// screen = world * s + (x, y). Listeners get "change" on every frame that moved.

import { prefersReducedMotion } from "../ui/dom.js";
import { NODE_W, NODE_H } from "./layout.js";

export const MIN_S = 0.08, MAX_S = 2.2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Viewport extends EventTarget {
  constructor(el) {
    super();
    this.el = el;
    this.v = { x: 0, y: 0, s: 1 };
    this.pointers = new Map();
    this.anim = null;
    this.raf = 0;
    this.moved = false;
    this.limits = null; // { points: card centres }; one card always stays on screen
    this.cardHalf = null; // s -> [half width, half height] of a card on screen (set by the tree view)
    this.bind();
  }

  get width() { return this.el.clientWidth; }
  get height() { return this.el.clientHeight; }

  /**
   * Keep some of the tree in view: it may be moved out of the screen until only one
   * card is left, fully visible (limits.points = card centres in world coordinates).
   * Zoom is not limited by it.
   */
  constrain(v) {
    const pts = this.limits?.points;
    if (!pts?.length || !this.width || !this.height) return v;
    const { s } = v, W = this.width, H = this.height;
    // keep the card clear of the overlays: zoom buttons on the right (wide screens), counter at the bottom
    const L = 8, T = 8, R = W > 760 ? 72 : 8, B = 56;
    const [cw, ch] = this.cardHalf ? this.cardHalf(s) : [NODE_W * s / 2, NODE_H * s / 2];
    const hw = Math.min(cw, (W - L - R) / 2), hh = Math.min(ch, (H - T - B) / 2);
    let best = null, bd = Infinity;
    for (const [px, py] of pts) {
      // view positions at which this card is fully on screen
      const x = clamp(v.x, L + hw - px * s, W - R - hw - px * s);
      const y = clamp(v.y, T + hh - py * s, H - B - hh - py * s);
      const d = (x - v.x) ** 2 + (y - v.y) ** 2;
      if (d < bd) { bd = d; best = { x, y }; if (!d) break; }
    }
    return { s, x: best.x, y: best.y };
  }

  /** Re-apply the limits (after the tree or the viewport size changed). */
  settle() { const c = this.constrain(this.v); if (c.x !== this.v.x || c.y !== this.v.y) { this.v = c; this.emit(); } }

  set(v, { animate = false } = {}) {
    const next = this.constrain({ x: v.x ?? this.v.x, y: v.y ?? this.v.y, s: clamp(v.s ?? this.v.s, MIN_S, MAX_S) });
    cancelAnimationFrame(this.anim);
    if (!animate || prefersReducedMotion()) { this.v = next; this.emit(); return; }
    const from = { ...this.v }, t0 = performance.now(), dur = 380;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (now) => {
      const k = ease(Math.min(1, (now - t0) / dur));
      // interpolate in log scale for zoom so it feels even
      const s = Math.exp(Math.log(from.s) + (Math.log(next.s) - Math.log(from.s)) * k);
      // keep the world point that ends in the centre moving on a straight line
      const cxW0 = (this.width / 2 - from.x) / from.s, cyW0 = (this.height / 2 - from.y) / from.s;
      const cxW1 = (this.width / 2 - next.x) / next.s, cyW1 = (this.height / 2 - next.y) / next.s;
      const cx = cxW0 + (cxW1 - cxW0) * k, cy = cyW0 + (cyW1 - cyW0) * k;
      this.v = { s, x: this.width / 2 - cx * s, y: this.height / 2 - cy * s };
      this.emit();
      if (k < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  emit() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.dispatchEvent(new Event("change")); });
  }

  /** Zoom by factor around a screen point (default: centre). */
  zoomBy(f, px = this.width / 2, py = this.height / 2, opts) {
    const s = clamp(this.v.s * f, MIN_S, MAX_S);
    const k = s / this.v.s;
    this.set({ s, x: px - (px - this.v.x) * k, y: py - (py - this.v.y) * k }, opts);
  }

  /** Centre a world point, optionally at a scale. */
  centerOn(wx, wy, s = this.v.s, opts = { animate: true }) {
    s = clamp(s, MIN_S, MAX_S);
    this.set({ s, x: this.width / 2 - wx * s, y: this.height / 2 - wy * s }, opts);
  }

  /** Fit a world rectangle with padding (px). */
  fit(b, { pad = 48, max = 1, animate = false, padRight = 0, padTop = 0 } = {}) {
    const w = Math.max(1, b.maxX - b.minX), hgt = Math.max(1, b.maxY - b.minY);
    const aw = Math.max(50, this.width - pad * 2 - padRight), ah = Math.max(50, this.height - pad * 2 - padTop);
    const s = clamp(Math.min(aw / w, ah / hgt, max), MIN_S, MAX_S);
    const x = pad + (aw - w * s) / 2 - b.minX * s;
    const y = pad + padTop + (ah - hgt * s) / 2 - b.minY * s;
    this.set({ s, x, y }, { animate });
  }

  /** Visible world rectangle. */
  worldRect(margin = 0) {
    const { x, y, s } = this.v;
    return { minX: (-x - margin) / s, minY: (-y - margin) / s, maxX: (this.width - x + margin) / s, maxY: (this.height - y + margin) / s };
  }

  bind() {
    const el = this.el;
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.anim);
      const r = el.getBoundingClientRect();
      // Wheel zooms (like a map): mouse wheels in any browser, with page zoom or smooth scrolling
      // alike. Ctrl+wheel and trackpad pinch (which arrives as ctrl+wheel) zoom too, in steps
      // limited per event. Sideways scrolling (trackpad swipe) or Shift+wheel moves the view.
      if (!e.ctrlKey && !e.metaKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        this.set({ x: this.v.x - dx, y: this.v.y - (e.shiftKey ? 0 : e.deltaY) });
      } else {
        const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
        // a wheel notch (about 100 px) zooms by about 15 %; pinch steps are small, so Ctrl gets a
        // stronger factor but the same limit per event
        const pinch = e.ctrlKey || e.metaKey;
        const step = pinch ? clamp(px, -14, 14) * 0.01 : clamp(px, -100, 100) * 0.0014;
        this.zoomBy(Math.exp(-step), e.clientX - r.left, e.clientY - r.top);
      }
    }, { passive: false });

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target.closest("button, a, input, select, textarea, .fam-nodrag")) {
        // allow dragging from nodes too, but only after the pointer actually moved
        if (!e.target.closest(".m-person")) return;
      }
      cancelAnimationFrame(this.anim);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      this.moved = false;
      this.start = { ...this.v, dist: this.pinchDist(), mid: this.pinchMid() };
    });
    el.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (!this.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6) return;
      if (!this.moved) { this.moved = true; try { el.setPointerCapture(e.pointerId); } catch { /* gone */ } el.classList.add("is-panning"); }
      if (this.pointers.size >= 2) {
        const d = this.pinchDist(), m = this.pinchMid();
        const r = el.getBoundingClientRect();
        if (this.start.dist > 0) {
          const s = clamp(this.start.s * (d / this.start.dist), MIN_S, MAX_S);
          const k = s / this.start.s;
          const sx = this.start.mid.x - r.left, sy = this.start.mid.y - r.top;
          this.set({ s, x: m.x - r.left - (sx - this.start.x) * k, y: m.y - r.top - (sy - this.start.y) * k });
        }
      } else this.set({ x: this.v.x + dx, y: this.v.y + dy });
    });
    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      this.start = { ...this.v, dist: this.pinchDist(), mid: this.pinchMid() };
      if (!this.pointers.size) el.classList.remove("is-panning");
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    // a drag must not count as a click on a node
    el.addEventListener("click", (e) => { if (this.moved) { e.stopPropagation(); e.preventDefault(); this.moved = false; } }, true);
  }

  pinchDist() {
    const ps = [...this.pointers.values()];
    return ps.length >= 2 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0;
  }
  pinchMid() {
    const ps = [...this.pointers.values()];
    return ps.length >= 2 ? { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 } : { x: 0, y: 0 };
  }

  /** Keyboard on the viewport itself (nodes handle arrows between people). */
  key(e) {
    const step = 80;
    switch (e.key) {
      case "+": case "=": this.zoomBy(1.25, undefined, undefined, { animate: true }); return true;
      case "-": case "_": this.zoomBy(0.8, undefined, undefined, { animate: true }); return true;
      case "ArrowLeft": this.set({ x: this.v.x + step }); return true;
      case "ArrowRight": this.set({ x: this.v.x - step }); return true;
      case "ArrowUp": this.set({ y: this.v.y + step }); return true;
      case "ArrowDown": this.set({ y: this.v.y - step }); return true;
      default: return false;
    }
  }
}

// Drag and drop to reorder a list or a grid with Pointer Events (mouse, pen; touch only where
// allowed, e.g. on a grip). While dragging, the item follows the pointer and a line marks the
// gap it would drop into. onDrop(insertAt) gets the index in the full list before which the
// dragged item(s) go (items.length = at the end). Clicks right after a drag are swallowed.

export function enableReorder(container, { itemSelector, canStart = () => true, touch = false, onDrop, axis = "y" }) {
  let drag = null;

  const items = () => [...container.querySelectorAll(itemSelector)];

  function down(e) {
    if (e.button !== 0) return;
    if (e.pointerType === "touch" && !touch) return;
    const el = e.target.closest(itemSelector);
    if (!el || !container.contains(el) || !canStart(el, e)) return;
    if (e.target.closest("input, textarea, select")) return;
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, at: null };
  }

  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.on = true;
      try { container.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      drag.el.classList.add("is-dragging");
      document.body.classList.add("pe-noselect");
    }
    e.preventDefault();
    drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
    // nearest gap
    const list = items();
    let best = null;
    list.forEach((it, i) => {
      if (it === drag.el) return;
      const r = it.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (!best || d < best.d) best = { i, it, d, after: axis === "x" ? e.clientX > cx : e.clientY > cy };
    });
    list.forEach((it) => it.classList.remove("pe-drop-before", "pe-drop-after"));
    if (best) {
      best.it.classList.add(best.after ? "pe-drop-after" : "pe-drop-before");
      drag.at = best.after ? best.i + 1 : best.i;
    }
    autoScroll(e.clientY);
  }

  function up(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    items().forEach((it) => it.classList.remove("pe-drop-before", "pe-drop-after"));
    if (!d.on) return;
    d.el.classList.remove("is-dragging");
    d.el.style.transform = "";
    document.body.classList.remove("pe-noselect");
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    container.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => container.removeEventListener("click", swallow, { capture: true }), 0);
    if (d.at != null && e.type === "pointerup") onDrop(d.at, d.el);
  }

  function autoScroll(y) {
    const edge = 60;
    if (y < edge) window.scrollBy(0, -12);
    else if (y > window.innerHeight - edge) window.scrollBy(0, 12);
  }

  container.addEventListener("pointerdown", down);
  container.addEventListener("pointermove", move);
  container.addEventListener("pointerup", up);
  container.addEventListener("pointercancel", up);
  return () => {
    container.removeEventListener("pointerdown", down);
    container.removeEventListener("pointermove", move);
    container.removeEventListener("pointerup", up);
    container.removeEventListener("pointercancel", up);
  };
}

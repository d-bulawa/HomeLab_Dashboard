// HTML overlays over the 3D/2D view: room names now, device buttons (stage 3). Each item is a real DOM
// element (focusable, tappable, styled with the design system) moved to the projected position of its
// world point with a transform. Items behind a solid wall get data-behind (dimmed, never hidden); that
// test runs only when the camera rests (not on every frame of a drag).

export function createOverlay(layer, { occluded, isMoving }) {
  const items = new Map();   // key → { el, world, floor, occlude }
  let last = null;

  function set(list) {
    const keep = new Set();
    for (const it of list) {
      keep.add(it.key);
      const cur = items.get(it.key);
      if (cur && cur.el !== it.el) cur.el.remove();
      if (!cur || cur.el !== it.el) layer.append(it.el);
      items.set(it.key, { ...it, behind: cur?.behind ?? false });
    }
    for (const [k, it] of items) if (!keep.has(k)) { it.el.remove(); items.delete(k); }
    if (last) update(last.view, last.shown);
  }

  /** view: { project, width, height }, shown(item) → bool (floor shown, label wanted) */
  function update(view, shown) {
    last = { view, shown };
    const moving = isMoving();
    for (const it of items.values()) {
      const p = view.project(it.world);
      const show = p.visible && shown(it);
      it.el.hidden = !show;
      if (!show) continue;
      it.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
      it.el.style.zIndex = String(1000 - Math.round((p.depth + 1) * 400));
      if (it.occlude && !moving) it.behind = occluded(it.world);
      it.el.toggleAttribute("data-behind", !!it.behind);
    }
  }

  return { set, update, get size() { return items.size; }, clear() { set([]); } };
}

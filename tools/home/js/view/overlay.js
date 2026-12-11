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
    const vis = [];
    for (const it of items.values()) {
      const world = typeof it.world === "function" ? it.world(view) : it.world;   // room names follow the front edge
      const p = view.project(world);
      const show = p.visible && shown(it);
      it.el.hidden = !show;
      if (!show) continue;
      it.x = p.x; it.y = p.y; it.depth = p.depth;
      if (!it.w || !moving) it.w = it.el.offsetWidth || 36;
      it.at = world;
      vis.push(it);
    }
    declutter(vis.filter((it) => it.kind === "device"), vis.filter((it) => it.kind === "room"));
    for (const it of vis) {
      it.el.style.transform = `translate(${Math.round(it.x)}px, ${Math.round(it.y)}px) translate(-50%, -50%)`;
      it.el.style.zIndex = String(1000 - Math.round((it.depth + 1) * 400));
      if (it.occlude && !moving) it.behind = occluded(it.at);
      it.el.toggleAttribute("data-behind", !!it.behind);
    }
  }

  // Device buttons whose points project close together (the iso view stacks a ceiling light and a
  // thermostat on the same spot) are pushed apart a few times, so each stays tappable; room names stay
  // where they are and push the device buttons off them.
  function declutter(list, fixed = []) {
    const gap = 4, hgt = 36;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const ox = (a.w + b.w) / 2 + gap - Math.abs(dx), oy = hgt + gap - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          if (ox * 0.6 < oy) {   // cheaper to separate sideways
            const s = (dx < 0 ? -1 : 1) * ox / 2;
            a.x -= s; b.x += s;
          } else {
            const s = (dy < 0 ? -1 : 1) * oy / 2;
            a.y -= s; b.y += s;
          }
        }
      }
      // last, so the names end up clear even when two buttons pushed each other onto one
      for (const a of fixed) for (const b of list) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + gap - Math.abs(dx), oy = (hgt + 30) / 2 + gap - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox * 0.6 < oy) b.x += (dx < 0 ? -1 : 1) * ox; else b.y += (dy < 0 ? -1 : 1) * oy;
      }
      if (!moved) break;
    }
  }

  return { set, update, get size() { return items.size; }, clear() { set([]); } };
}

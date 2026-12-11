// HTML overlays over the 3D/2D view: room names now, device buttons (stage 3). Each item is a real DOM
// element (focusable, tappable, styled with the design system) moved to the projected position of its
// world point with a transform. Items behind a solid wall get data-behind (dimmed, never hidden); that
// test runs only when the camera rests (not on every frame of a drag).

const SVGNS = "http://www.w3.org/2000/svg";
// A room shows its device buttons once its floor covers this many px² per device on screen; below that
// (with a little hysteresis, so it does not flicker at the edge) its cluster button stands in for them.
export const CELL_PX = 7500, CELL_HYST = 0.8;

export function createOverlay(layer, { occluded, isMoving, grouping = true }) {
  const items = new Map();   // key → { el, world, floor, occlude, target? }
  let last = null;
  // leader lines from room names (outside the house) to their rooms, under every overlay item
  const leaders = document.createElementNS(SVGNS, "svg");
  leaders.setAttribute("class", "hm-leaders");
  leaders.setAttribute("aria-hidden", "true");
  layer.prepend(leaders);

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
    // clusters: open (devices shown) when the room is big enough on screen
    const open = new Map();
    for (const it of items.values()) {
      if (it.kind !== "cluster") continue;
      const a = screenArea(view, it.poly), need = it.count * CELL_PX;
      it.open = !grouping || (it.open ? a >= need * CELL_HYST : a >= need);
      open.set(it.group, it.open);
    }
    for (const it of items.values()) {
      const world = it.world;
      const p = view.project(world);
      const grouped = it.kind === "device" ? open.get(it.group) === false : it.kind === "cluster" ? it.open : false;
      const show = p.visible && shown(it) && !grouped;
      it.el.hidden = !show;
      if (!show) continue;
      it.x = p.x; it.y = p.y; it.depth = p.depth;
      if (!it.w || !moving) it.w = it.el.offsetWidth || 36;
      it.at = world;
      vis.push(it);
    }
    const names = vis.filter((it) => it.kind === "room");
    outside(view, names);
    spread(names);
    outside(view, names);
    declutter(vis.filter((it) => it.kind === "device" || it.kind === "cluster"), names);
    drawLeaders(view, names);
    for (const it of vis) {
      it.el.style.transform = `translate(${Math.round(it.x)}px, ${Math.round(it.y)}px) translate(-50%, -50%)`;
      it.el.style.zIndex = String(1000 - Math.round((it.depth + 1) * 400));
      if (it.occlude && !moving) it.behind = occluded(it.at);
      it.el.toggleAttribute("data-behind", !!it.behind);
    }
  }

  // Names stay outside the floor as seen on screen: each moves away from the outline's centre until its box
  // clears the projected outline (plus a gap), then stays inside the view.
  function outside(view, list) {
    const rings = new Map();
    for (const it of list) {
      if (!it.ring) continue;
      let poly = rings.get(it.ring);
      if (!poly) { poly = hull(it.ring.map((w) => view.project(w))); rings.set(it.ring, poly); }
      const cx = poly.reduce((a, q) => a + q.x, 0) / poly.length, cy = poly.reduce((a, q) => a + q.y, 0) / poly.length;
      let dx = it.x - cx, dy = it.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      const hw = it.w / 2 + 6, hh = 15 + 6;
      const hits = () => [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [0, -hh], [0, hh], [-hw, 0], [hw, 0]].some(([ox, oy]) => inPoly(it.x + ox, it.y + oy, poly));
      for (let n = 0; n < 80 && hits(); n++) { it.x += dx * 4; it.y += dy * 4; }
      it.x = Math.max(hw, Math.min(view.width - hw, it.x));
      it.y = Math.max(hh, Math.min(view.height - hh, it.y));
    }
  }
  /** area in px² of a world polygon on screen (shoelace) */
  function screenArea(view, poly) {
    let a = 0;
    const q = poly.map((w) => view.project(w));
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) a += (q[j].x + q[i].x) * (q[j].y - q[i].y);
    return Math.abs(a) / 2;
  }
  /** convex hull of projected points (monotone chain) */
  function hull(pts) {
    const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function inPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  // Room names that land on each other outside the house are pushed apart (both move).
  function spread(list) {
    const gap = 6, hgt = 30;
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + gap - Math.abs(dx), oy = hgt + gap - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy * 2) { const s = (dx < 0 ? -1 : 1) * ox / 2; a.x -= s; b.x += s; }
        else { const s = (dy < 0 ? -1 : 1) * oy / 2; a.y -= s; b.y += s; }
      }
      if (!moved) break;
    }
  }

  function drawLeaders(view, list) {
    const out = [];
    for (const it of list) {
      if (!it.target) continue;
      const q = view.project(it.target);
      if (!q.visible) continue;
      const line = document.createElementNS(SVGNS, "line");
      line.setAttribute("x1", Math.round(it.x)); line.setAttribute("y1", Math.round(it.y));
      line.setAttribute("x2", Math.round(q.x)); line.setAttribute("y2", Math.round(q.y));
      const dot = document.createElementNS(SVGNS, "circle");
      dot.setAttribute("cx", Math.round(q.x)); dot.setAttribute("cy", Math.round(q.y)); dot.setAttribute("r", "2.5");
      if (it.el.hasAttribute("data-tint")) dot.setAttribute("data-tint", it.el.getAttribute("data-tint"));
      out.push(line, dot);
    }
    leaders.replaceChildren(...out);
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

  return { set, update, get size() { return items.size; }, clear() { set([]); leaders.replaceChildren(); } };
}

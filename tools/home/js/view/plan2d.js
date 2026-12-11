// 2D top view in SVG: the fallback when WebGL is missing or its context is lost (and ?gl=0 for tests).
// Same interface as scene3d.js, so main.js and the overlays do not care which one runs.
// Shows one floor (the selected one; with "All" the lowest), rooms tinted, walls cut at their openings.

import { wallFrame, cutWall, fitView, labelPoint } from "../model/geometry.js";
import { wallHeightOf, openingsOf, floorBounds } from "../model/house.js";
import { palette, roomColor } from "./colors.js";

const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

export function createPlan2D(host, { onFrame } = {}) {
  const svg = el("svg", { class: "hm-plan2d", "aria-hidden": "true" });
  host.append(svg);
  let house = null, floor = null, colors = palette();
  let view = { scale: 40, ox: 0, oy: 0 };
  let shades = new Map(), tempMode = false;

  function pickFloor(vis) {
    const solid = house.floors.filter((f) => vis.get(f.id) === "solid" && !f.shell);
    const living = house.floors.filter((f) => !f.shell);
    return solid.length === 1 ? solid[0] : living[0] || house.floors[0] || null;
  }

  function draw() {
    svg.replaceChildren();
    if (!floor) { frame(); return; }
    const g = el("g", { transform: `translate(${view.ox} ${view.oy}) scale(${view.scale})` });
    for (const r of floor.rooms) {
      g.append(el("polygon", { points: r.polygon.map((p) => p.join(",")).join(" "), fill: roomColor(colors, r, shades.get(`${floor.id}:${r.id}`), tempMode), "data-room": r.id }));
    }
    for (const wall of floor.walls) {
      const { length, dir } = wallFrame(wall);
      const H = wallHeightOf(floor, wall);
      // drawn where the wall reaches the floor (doors leave a gap); windows get a thin glass line
      for (const b of cutWall(length, H, openingsOf(floor, wall.id))) {
        if (b.bottom > 1e-6) continue;
        const from = b.from <= 1e-6 ? -wall.thickness / 2 : b.from, to = b.to >= length - 1e-6 ? length + wall.thickness / 2 : b.to;
        g.append(el("line", { x1: wall.a[0] + dir[0] * from, y1: wall.a[1] + dir[1] * from, x2: wall.a[0] + dir[0] * to, y2: wall.a[1] + dir[1] * to,
          stroke: colors.wallCut, "stroke-width": wall.thickness, "stroke-linecap": "butt" }));
      }
      for (const o of openingsOf(floor, wall.id)) {
        if (o.kind !== "window") continue;
        const a = o.offset - o.width / 2, b2 = o.offset + o.width / 2;
        g.append(el("line", { x1: wall.a[0] + dir[0] * a, y1: wall.a[1] + dir[1] * a, x2: wall.a[0] + dir[0] * b2, y2: wall.a[1] + dir[1] * b2,
          stroke: colors.glass, "stroke-width": Math.max(0.05, wall.thickness * 0.35) }));
      }
    }
    svg.append(g);
    frame();
  }

  function frame() {
    const width = host.clientWidth, height = host.clientHeight;
    onFrame?.({
      mode: "top", width, height,
      // world [x, height, planY] → screen; only the shown floor is "visible"
      project: ([x, y, z]) => ({ x: view.ox + x * view.scale, y: view.oy + z * view.scale, depth: 0,
        visible: !!floor && Math.abs(y - floor.elevation) < floor.height && x * view.scale + view.ox >= 0 && x * view.scale + view.ox <= width && z * view.scale + view.oy >= 0 && z * view.scale + view.oy <= height }),
    });
  }

  function reset() {
    if (!floor) return draw();
    const b = floorBounds(floor), r = 1.6;   // room names around the house (see scene3d NAME_RING)
    view = fitView({ ...b, minX: b.minX - r, minY: b.minY - r, maxX: b.maxX + r, maxY: b.maxY + r, w: b.w + 2 * r, h: b.h + 2 * r }, host.clientWidth, host.clientHeight, 32);
    draw();
  }
  /** Zoom into a room (its cluster button was tapped): the room fills the view. */
  function focusRoom(poly) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), r = 0.6;
    const minX = Math.min(...xs) - r, maxX = Math.max(...xs) + r, minY = Math.min(...ys) - r, maxY = Math.max(...ys) + r;
    const next = fitView({ minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }, host.clientWidth, host.clientHeight, 48);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    // never zoom out on a tap: an already closer view only centres the room
    view = next.scale > view.scale ? next : { ...view, ox: host.clientWidth / 2 - cx * view.scale, oy: host.clientHeight / 2 - cy * view.scale };
    draw();
  }
  function zoom(f, cx = host.clientWidth / 2, cy = host.clientHeight / 2) {
    const s = Math.max(4, Math.min(600, view.scale * f));
    const k = s / view.scale;
    view = { scale: s, ox: cx - (cx - view.ox) * k, oy: cy - (cy - view.oy) * k };
    draw();
  }
  function pan(dx, dy) { view = { ...view, ox: view.ox + dx, oy: view.oy + dy }; draw(); }

  // mouse/touch: drag pans, wheel and pinch zoom
  const pts = new Map();
  let pinch = null;
  host.addEventListener("pointerdown", (e) => { if (e.target.closest("button,a,input")) return; pts.set(e.pointerId, [e.clientX, e.clientY]); host.setPointerCapture?.(e.pointerId); });
  host.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) pan(e.clientX - prev[0], e.clientY - prev[1]);
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { const r = host.getBoundingClientRect(); zoom(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); }
      pinch = d;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", up);
  host.addEventListener("wheel", (e) => { e.preventDefault(); const r = host.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });

  const ro = new ResizeObserver(() => draw());
  ro.observe(host);

  return {
    setHouse(h, vis, { keepCamera = false } = {}) {
      house = h;
      const next = pickFloor(vis);
      const same = floor && next && floor.id === next.id;
      floor = next;
      if (keepCamera && same) draw(); else reset();
    },
    setMode() { reset(); },
    focusRoom,
    shade(next, temp) { shades = next; tempMode = temp; draw(); },
    reset,
    key(e) {
      switch (e.key) {
        case "ArrowLeft": pan(40, 0); break;
        case "ArrowRight": pan(-40, 0); break;
        case "ArrowUp": pan(0, 40); break;
        case "ArrowDown": pan(0, -40); break;
        case "+": case "=": zoom(1.2); break;
        case "-": case "_": zoom(1 / 1.2); break;
        default: return false;
      }
      return true;
    },
    zoom,
    occluded: () => false,
    requestRender: draw,
    recolor() { colors = palette(); draw(); },
    get mode() { return "top"; },
    get floor() { return floor; },
    info: { calls: 0, triangles: 0, pixelRatio: 1 },
    dispose() { ro.disconnect(); svg.remove(); },
  };
}

export { labelPoint };

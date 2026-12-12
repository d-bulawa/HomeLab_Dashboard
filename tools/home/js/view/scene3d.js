// 3D view with three.js (vendor/three, MIT). Renders only on change (camera move, data, resize, theme),
// never in a loop (a 90° turn animates for a moment); pixel ratio capped so phones stay smooth.
// The 3D mode is an isometric 3/4 view (orthographic, fixed tilt) that turns in 90° steps to all four
// sides; drag pans, wheel/pinch zooms. Light walls, thick floor slabs and soft shadows (the look of
// Xiaomi Home 3D, Dennis 2026-12-10). Device buttons and room names are HTML
// overlays (view/overlay.js) placed with project(); this module only draws the house.
// World axes: plan x → x, plan y → z, height → y (see toWorld).

import * as THREE from "../../vendor/three/three.module.min.js";
import { OrbitControls } from "../../vendor/three/OrbitControls.min.js";
import { wallFrame, cutWall, bounds, project, pointInPolygon } from "../model/geometry.js";
import { wallHeightOf, openingsOf, houseBounds, wallLoop, roomAt, ceilingAt } from "../model/house.js";
import { palette, roomColor } from "./colors.js";
import { MOOD_LIGHT } from "./moods.js";
import { furnitureGroup } from "./furniture.js";

export const MAX_PIXEL_RATIO = 1.75;
// cutaway: outer walls that face the camera are cut to this height on the top shown floor (a doll's
// house look: the rooms stay visible, the back walls keep their full height)
export const CUT_H = 0.9;
const SLOPE_STEP = 0.2;   // m: wall pieces under a sloped ceiling
// room names sit this far outside the house (main.js LABEL_MARGIN plus half a label); the view fits it
export const NAME_RING = 1.6;
// the start view fills the screen with the floor plus this much room for the names (labels may reach a bit further)
const FILL_RING = 1.1;
export const ISO_TILT = 50 * Math.PI / 180;            // 3/4 view from above: steeper than true isometric (35.26°), so walls hide less of the rooms
const TURN_MS = 420, SLAB = 0.18;
export const toWorld = (floor, [x, y], z = 0) => [x, floor.elevation + z, y];

/** Can this browser make a WebGL context? (no renderer is kept) */
export function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

/**
 * createScene3D(host, { onFrame(view), onLost(), insets() }) → api or null (no WebGL).
 * insets() → { left, right, top, bottom } in px: screen edges covered by buttons; the start view fills the rest.
 * view passed to onFrame: { mode, width, height, project(world) → { x, y, depth, visible } }.
 */
export function createScene3D(host, { onFrame, onLost, insets } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power", preserveDrawingBuffer: false });
  } catch { return null; }
  if (!renderer.getContext()) return null;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.className = "hm-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);

  const scene = new THREE.Scene();
  // soft daylight: sky fill plus one sun that casts soft shadows (follows the house, not the camera)
  const hemi = new THREE.HemisphereLight(0xfffaf3, 0xe2d8cc, 2.5);   // lint-ok warm daylight (light colours, not UI colours)
  const sun = new THREE.DirectionalLight(0xfff6ea, 1.25);            // lint-ok
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const fill = new THREE.AmbientLight(0xfff4e6, 0.45);                // lint-ok lifts the wall sides
  scene.add(hemi, fill, sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.13 }));
  // light mood (moods.js) and the lamps that are on: pools of light on their room's floor plus a glow
  let mood = "day", lamps = [], glassMats = [], sunBox = null;
  const lampGroup = new THREE.Group();
  scene.add(lampGroup);
  ground.rotateX(-Math.PI / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
  const camera = ortho;
  let mode = "3d", quarter = 0, turnAnim = 0;   // quarter: which of the four sides faces the viewer
  let controls = null;

  const houseGroup = new THREE.Group();
  let shades = new Map(), tempMode = false;
  scene.add(houseGroup);
  let house = null, vis = new Map(), showRoof = false, colors = palette(), focus = null;
  let solids = [];          // meshes used for the "behind a wall" test
  let fitBox = null;        // bounds + height of what is shown, for reset()
  let fitted = false;       // still the start view (not panned or zoomed by hand): turns and resizes re-fill it

  let lost = false;
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; onLost?.(); });

  // ── render on demand ──
  let queued = false;
  function requestRender() {
    if (queued || lost) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; renderNow(); });
  }
  function renderNow() {
    if (lost) return;
    controls?.update();
    renderer.render(scene, camera);
    camera.updateMatrixWorld();
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const width = host.clientWidth, height = host.clientHeight, el = m.elements;
    onFrame?.({ mode, width, height, project: (w) => project(w, el, width, height) });
  }

  function makeControls() {
    controls?.dispose();
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = false;           // damping needs a render loop
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.minZoom = 0.4; controls.maxZoom = 10;
    // no free orbit: the view turns only in 90° steps (turn()); drag pans in both modes
    controls.enableRotate = false;
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.addEventListener("change", requestRender);
    controls.addEventListener("start", () => { fitted = false; host.toggleAttribute("data-moving", true); });
    controls.addEventListener("end", () => { host.toggleAttribute("data-moving", false); requestRender(); });
  }

  // ── geometry ──
  function disposeGroup(g) {
    g.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    g.clear();
  }

  /** One merged, vertex-coloured mesh for all wall boxes of a floor (few draw calls). */
  /** Outer walls of a floor whose outside faces the camera (they get cut down in the cutaway). */
  function frontWalls(floor) {
    const az = azimuth(quarter), cam = [Math.sin(az), Math.cos(az)];
    const areas = floor.rooms.length ? floor.rooms.map((r) => r.polygon) : [wallLoop(floor)].filter(Boolean);
    const inside = (pt) => areas.some((poly) => pointInPolygon(pt, poly));
    const out = new Set();
    for (const w of floor.walls) {
      const { length, dir } = wallFrame(w);
      if (length < 0.05) continue;
      const nrm = [-dir[1], dir[0]], mid = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], d = w.thickness / 2 + 0.15;
      const pIn = inside([mid[0] + nrm[0] * d, mid[1] + nrm[1] * d]), mIn = inside([mid[0] - nrm[0] * d, mid[1] - nrm[1] * d]);
      if (pIn === mIn) continue;                       // inner wall (or outside both)
      const outward = pIn ? [-nrm[0], -nrm[1]] : nrm;
      if (outward[0] * cam[0] + outward[1] * cam[1] > 0.2) out.add(w.id);
    }
    return out;
  }

  const patterns = {};

  function wallMesh(floor, ghost, cut = null) {
    const pos = [], nor = [], col = [];
    // a shell floor (not lived in) is the plain outside of the house: wall colour, no dark cut on top
    const side = new THREE.Color(colors.wall), top = new THREE.Color(floor.shell ? colors.wall : colors.wallTop);
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const bp = box.getAttribute("position"), bn = box.getAttribute("normal");
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    const painted = ghost || floor.shell ? [] : floor.rooms.filter((r) => r.wallColor);
    let lowered = 0;
    const paints = new Map(), paint = (hex) => paints.get(hex) || paints.set(hex, new THREE.Color(hex)).get(hex);
    for (const wall of floor.walls) {
      const { length, dir, angle } = wallFrame(wall);
      const H = cut?.has(wall.id) ? Math.min(CUT_H, wallHeightOf(floor, wall)) : wallHeightOf(floor, wall), T = wall.thickness;
      // painted rooms: split the wall's boxes where a room's corner meets the wall, so each piece faces one room
      const cuts = [];
      for (const r of painted) for (const [x, y] of r.polygon) {
        const rx = x - wall.a[0], ry = y - wall.a[1], along = rx * dir[0] + ry * dir[1], off = Math.abs(rx * -dir[1] + ry * dir[0]);
        if (off <= T && along > 0.01 && along < length - 0.01) cuts.push(along);
      }
      // sloped ceilings: the wall's top follows the ceiling, so the wall is cut into short pieces
      const sloped = floor.slopes?.length > 0;
      const ceil = (along) => ceilingAt(floor, wall.a[0] + dir[0] * along, wall.a[1] + dir[1] * along);
      if (sloped) for (let k = SLOPE_STEP; k < length; k += SLOPE_STEP) cuts.push(k);
      const boxes = cutWall(length, H, openingsOf(floor, wall.id)).flatMap((b) => {
        const at = [...new Set(cuts.filter((c) => c > b.from + 0.01 && c < b.to - 0.01))].sort((x, y) => x - y);
        if (!at.length) return [b];
        const edges = [b.from, ...at, b.to];
        // inner joints get no end faces (they would flicker against the neighbour's)
        return edges.slice(1).map((to, k) => ({ ...b, from: edges[k], to, joinFrom: k > 0, joinTo: k < edges.length - 2 }));
      }).filter((b) => !sloped || Math.max(ceil(b.from), ceil(b.to), ceil((b.from + b.to) / 2)) > b.bottom + 0.02);
      for (const b of boxes) {
        // close corners: the end boxes reach half a thickness past the wall's end points
        const from = b.from <= 1e-6 ? -T / 2 : b.from, to = b.to >= length - 1e-6 ? length + T / 2 : b.to;   // (split pieces keep their exact ends)
        const mid = (from + to) / 2;
        const cx = wall.a[0] + dir[0] * mid, cz = wall.a[1] + dir[1] * mid;
        s.set(to - from, b.top - b.bottom, T);
        p.set(cx, floor.elevation + (b.bottom + b.top) / 2, cz);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
        m.compose(p, q, s);
        nm.getNormalMatrix(m);
        for (let i = 0; i < bp.count; i += 3) {
          const lx = bn.getX(i);
          if ((lx > 0.9 && b.joinTo) || (lx < -0.9 && b.joinFrom)) continue;
          // one triangle: a side face takes the paint of the room it faces (room.wallColor), if any
          const tri = [0, 1, 2].map((k) => {
            const w = v.fromBufferAttribute(bp, i + k).applyMatrix4(m).clone();
            // under a slope the top corners drop to the ceiling there (never below the piece's bottom)
            if (sloped && w.y > floor.elevation + b.top - 1e-4) {
              const y = floor.elevation + Math.max(b.bottom + 0.02, Math.min(b.top, ceilingAt(floor, w.x, w.z)));
              if (y < w.y - 0.05) lowered++;
              w.y = y;
            }
            return w;
          });
          n.fromBufferAttribute(bn, i).applyMatrix3(nm).normalize();
          let c = n.y > 0.9 && b.top >= H - 1e-6 ? top : side;
          if (painted.length && Math.abs(n.y) < 0.5) {
            const cx = (tri[0].x + tri[1].x + tri[2].x) / 3 + n.x * 0.06, cz = (tri[0].z + tri[1].z + tri[2].z) / 3 + n.z * 0.06;
            const r = painted.find((x) => pointInPolygon([cx, cz], x.polygon));
            if (r) c = paint(r.wallColor);
          }
          for (const t of tri) { pos.push(t.x, t.y, t.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
        }
      }
    }
    box.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: ghost, opacity: ghost ? 0.16 : 1, depthWrite: !ghost });
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.floor = floor.id;
    mesh.userData.lowered = lowered;
    mesh.castShadow = !ghost;   // shadows fall on the ground only: inside, they would grey out the room colours
    return mesh;
  }

  function glassMesh(floor, cut = null) {
    const geos = [];
    for (const o of floor.openings) {
      if (o.kind !== "window" || cut?.has(o.wall)) continue;
      const wall = floor.walls.find((w) => w.id === o.wall);
      const { dir, angle } = wallFrame(wall);
      const cx = wall.a[0] + dir[0] * o.offset, cz = wall.a[1] + dir[1] * o.offset;
      const top = Math.min(o.sill + o.height, ceilingAt(floor, cx, cz) - 0.02);   // a window under a slope ends at the ceiling
      if (top < o.sill + 0.1) continue;
      const g = new THREE.BoxGeometry(o.width, top - o.sill, 0.03);
      g.rotateY(-angle);
      g.translate(cx, floor.elevation + (o.sill + top) / 2, cz);
      geos.push(g.toNonIndexed());
      g.dispose();
    }
    if (!geos.length) return null;
    const merged = mergeGeos(geos);
    const m = new THREE.MeshLambertMaterial({ color: colors.glass, transparent: true, opacity: 0.35, depthWrite: false });
    glassMats.push(m);
    return new THREE.Mesh(merged, m);
  }

  function floorMeshes(floor, ghost) {
    const out = [];
    const mat = (color, kind) => new THREE.MeshLambertMaterial({ color, map: !ghost && kind ? pattern(kind) : null, transparent: ghost, opacity: ghost ? 0.12 : 1, depthWrite: !ghost });
    // a thick slab: the room polygons (they tile the floor) or, without rooms, the outline of the walls
    const slab = (poly, color, kind = null, top = floor.elevation + 0.002) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y))), { depth: SLAB, bevelEnabled: false });
      g.rotateX(Math.PI / 2);              // shape xy → world xz (plan y → +z), extruded downwards
      g.translate(0, top, 0);
      const m = new THREE.Mesh(g, mat(color, kind));
      m.castShadow = !ghost;
      return m;
    };
    const rooms = floor.shell ? [] : floor.rooms;
    if (!rooms.length) {
      const loop = wallLoop(floor);
      const b = bounds([...floor.walls.flatMap((w) => [w.a, w.b])]);
      if (loop) out.push(slab(loop, floor.shell ? colors.shell : colors.floor));
      // a shell floor is closed on top (flat roof of a wing that has no floor above it)
      if (loop && floor.shell && !ghost) out.push(slab(loop, colors.roof, null, floor.elevation + floor.wallHeight + 0.002));
      else if (b.w && b.h) out.push(slab([[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]], colors.floor));
    }
    for (const r of rooms) {
      const color = roomColor(colors, r, shades.get(`${floor.id}:${r.id}`), tempMode);
      const mesh = slab(r.polygon, color, r.floor);
      mesh.userData.room = r.id;
      mesh.userData.key = `${floor.id}:${r.id}`;
      mesh.userData.r = r;
      out.push(mesh);
    }
    return out;
  }

  /** Grey pattern of a floor covering (multiplied with the room colour), one texture per kind, kept for
   * the life of the view: planks for wood, square tiles for tile, large slabs for stone. 256 px = SIZE m. */
  function pattern(kind) {
    if (patterns[kind]) return patterns[kind];
    const SIZE = { wood: 1.2, boards: 1.32, tile: 0.6, stone: 1.2 }[kind] || 1;
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d");
    x.fillStyle = "#fff";                                            // lint-ok neutral base of a grey mask
    x.fillRect(0, 0, 256, 256);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const shade = (a) => `rgba(0,0,0,${a})`;                         // lint-ok mask shades, not UI colours
    if (kind === "wood") {
      const rows = 8, hgt = 256 / rows;                              // planks 15 cm wide
      for (let r = 0; r < rows; r++) {
        let at = -rnd() * 256;
        while (at < 256) {
          const len = 140 + rnd() * 120;
          x.fillStyle = shade(rnd() * 0.07);
          x.fillRect(at, r * hgt, len, hgt);
          x.fillStyle = shade(0.16);
          x.fillRect(at, r * hgt, 1.5, hgt);                         // end joint
          at += len;
        }
        x.fillStyle = shade(0.2);
        x.fillRect(0, r * hgt, 256, 1.5);                            // long joint
      }
    } else if (kind === "boards") {
      // old floorboards (Dennis's photo): 22 cm wide, running through the room, grain and knots
      const rows = 6, hgt = 256 / rows;
      for (let r = 0; r < rows; r++) {
        x.fillStyle = shade(rnd() * 0.08);
        x.fillRect(0, r * hgt, 256, hgt);
        for (let k = 0; k < 7; k++) { x.fillStyle = shade(0.03 + rnd() * 0.04); x.fillRect(rnd() * 256, r * hgt + 3 + rnd() * (hgt - 6), 40 + rnd() * 120, 1); }
        for (let k = 0; k < 2; k++) { x.fillStyle = shade(0.22); x.beginPath(); x.ellipse(rnd() * 256, r * hgt + 6 + rnd() * (hgt - 12), 2.5, 1.6, 0, 0, Math.PI * 2); x.fill(); }
        x.fillStyle = shade(0.3);
        x.fillRect(0, r * hgt, 256, 2);                              // gap between boards
      }
    } else {
      const n = kind === "tile" ? 2 : 3;
      const step = 256 / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = shade(rnd() * (kind === "tile" ? 0.03 : 0.06)); x.fillRect(i * step, j * step, step, step); }
      x.fillStyle = shade(kind === "tile" ? 0.18 : 0.12);
      for (let i = 0; i < n; i++) { x.fillRect(i * step, 0, 2, 256); x.fillRect(0, i * step, 256, 2); }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / SIZE, 1 / SIZE);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return (patterns[kind] = tex);
  }

  // one roof body: gable (ridge along axis, gable ends inside the wall line), hip (four slopes, ridge
  // shortened by half the depth) or flat (a 15 cm slab); b = eave rectangle without overhang, y0 = eave
  function roofBody(tri, kind, axis, b, o, y0, rise) {
    const quad = (a, b2, c, d) => tri.push(...a, ...b2, ...c, ...a, ...c, ...d);
    const x0 = b.minX - o, x1 = b.maxX + o, z0 = b.minY - o, z1 = b.maxY + o;
    if (kind === "flat") {
      const y1 = y0 + 0.15;
      quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]);
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
      quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]);
      return;
    }
    const y1 = y0 + rise;
    // work in (u along the ridge, v across), then map to world x/z
    const [u0, u1, v0, v1] = axis === "x" ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    const P = (u, y, v) => (axis === "x" ? [u, y, v] : [v, y, u]);
    const vm = (v0 + v1) / 2, inset = kind === "hip" ? Math.min((v1 - v0) / 2, (u1 - u0) / 2) : 0;
    const ra = P(u0 + inset, y1, vm), rb = P(u1 - inset, y1, vm);
    quad(P(u0, y0, v0), P(u1, y0, v0), rb, ra);
    quad(P(u0, y0, v1), ra, rb, P(u1, y0, v1));
    if (kind === "hip") {
      tri.push(...P(u0, y0, v0), ...ra, ...P(u0, y0, v1));
      tri.push(...P(u1, y0, v0), ...P(u1, y0, v1), ...rb);
    } else {
      const [w0, w1, s0, s1] = axis === "x" ? [b.minX, b.maxX, b.minY, b.maxY] : [b.minY, b.maxY, b.minX, b.maxX];
      for (const w of [w0, w1]) tri.push(...P(w, y0, s0), ...P(w, y0, s1), ...P(w, y1, (s0 + s1) / 2));
    }
  }

  function roofMesh(floor) {
    const r = floor.roof;
    const b = r.box ? bounds([r.box.slice(0, 2), r.box.slice(2)]) : bounds(floor.walls.flatMap((w) => [w.a, w.b]));
    const tri = [];
    roofBody(tri, "gable", r.axis, b, r.overhang, floor.elevation + (r.eave ?? floor.wallHeight), r.rise);
    for (const p of r.parts || []) roofBody(tri, p.kind, p.axis, bounds([p.box.slice(0, 2), p.box.slice(2)]), p.overhang, p.eave, p.rise);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(tri, 3));
    geo.computeVertexNormals();
    const roof = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colors.roof, side: THREE.DoubleSide }));
    roof.castShadow = true;
    return roof;
  }

  function build() {
    disposeGroup(houseGroup);
    solids = [];
    glassMats = [];
    if (!house) return;
    const shown = [];
    // the cutaway applies to the top solid floor in 3D, unless the roof closes the house
    const solidTop = [...house.floors].reverse().find((f) => (vis.get(f.id) || "solid") === "solid");
    const roofOn = showRoof && !!roofFloor();
    for (const f of house.floors) {
      const how = vis.get(f.id) || "solid";
      if (how === "hidden") continue;
      const ghost = how === "ghost";
      const g = new THREE.Group();
      g.name = f.id;
      for (const m of floorMeshes(f, ghost)) g.add(m);
      const cut = !ghost && mode === "3d" && !roofOn && f === solidTop && !f.shell ? frontWalls(f) : null;
      const walls = wallMesh(f, ghost, cut);
      g.add(walls);
      if (!ghost) { solids.push(walls); const glass = glassMesh(f, cut); if (glass) g.add(glass); shown.push(f); }
      if (!ghost && f.furniture?.length) { const fu = furnitureGroup(f, { cut, cutH: CUT_H }); fu.position.y = f.elevation; g.add(fu); }
      if (showRoof && f.roof && !ghost && f === roofFloor()) g.add(roofMesh(f));
      houseGroup.add(g);
    }
    const ids = shown.map((f) => f.id);
    const hb = houseBounds(house, ids.length ? ids : null);
    const lo = shown.length ? Math.min(...shown.map((f) => f.elevation)) : 0;
    const hi = shown.length ? Math.max(...shown.map((f) => f.elevation + f.wallHeight)) : 3;
    // room names sit around the house (LABEL_MARGIN in main.js): fit that ring too
    // the start view fills the screen with the chosen floor (lower floors may run off the bottom edge)
    const ff = shown.find((f) => f.id === focus);
    const fill = ff ? { ...houseBounds(house, [ff.id]), lo: ff.elevation, hi: ff.elevation + ff.wallHeight } : { ...hb, lo, hi };
    fitBox = { ...hb, w: hb.w + 2 * NAME_RING, h: hb.h + 2 * NAME_RING, lo, hi, fill };
    // ground shadow catcher and the sun's shadow box follow the house
    const size = Math.max(hb.w, hb.h, 4) * 3;
    ground.scale.set(size, size, 1);
    ground.position.set(hb.cx, Math.min(0, house.floors[0]?.elevation ?? 0) - SLAB - 0.01, hb.cy);
    sunBox = { cx: hb.cx, cy: hb.cy, lo, hi, r: Math.max(hb.w, hb.h, hi - lo) * 0.9 + 2 };
    applyMood();
    buildLamps();
  }

  /** Sun (or moon) at the mood's elevation, always from the same side; a low sun gets a bigger shadow box. */
  function placeSun() {
    if (!sunBox) return;
    const { cx, cy, lo, hi, r } = sunBox;
    const e = MOOD_LIGHT[mood].sun[2] * Math.PI / 180, hx = -0.55, hz = -0.83;
    const d = r * 1.7;
    sun.position.set(cx + hx * Math.cos(e) * d, hi + Math.sin(e) * d, cy + hz * Math.cos(e) * d);
    sun.target.position.set(cx, lo, cy);
    const k = 1.3 / Math.max(Math.sin(e), 0.4);
    Object.assign(sun.shadow.camera, { left: -r * k, right: r * k, top: r * k, bottom: -r * k, near: 0.5, far: r * 6 });
    sun.shadow.camera.updateProjectionMatrix();
  }
  /** Room floors: colour (tint, temperature, glow) and, in the evening, a warm glow of rooms with a light on. */
  function paintRooms() {
    const k = MOOD_LIGHT[mood].lamp * 0.32;
    houseGroup.traverse((o) => {
      if (!o.userData.key) return;
      const sh = shades.get(o.userData.key);
      o.material.color.set(roomColor(colors, o.userData.r, sh, tempMode));
      o.material.emissive.setHex(sh?.glow ? 0xffb066 : 0x000000);   // lint-ok lamp light
      o.material.emissiveIntensity = sh?.glow ? k : 0;
    });
  }
  function applyMood() {
    paintRooms();
    const m = MOOD_LIGHT[mood];
    hemi.color.setHex(m.sky); hemi.groundColor.setHex(m.ground); hemi.intensity = m.hemi;
    fill.color.setHex(m.amb[0]); fill.intensity = m.amb[1];
    sun.color.setHex(m.sun[0]); sun.intensity = m.sun[1];
    ground.material.opacity = m.shadow;
    for (const g of glassMats) { g.emissive.setHex(0xffc98a); g.emissiveIntensity = m.glass * 0.9; g.opacity = 0.35 + m.glass * 0.45; }   // lint-ok lit windows
    placeSun();
  }

  // one soft round texture for the lamp pools and glows, made once
  let poolTex = null;
  function softTexture() {
    if (poolTex) return poolTex;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d");
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");   // lint-ok alpha mask
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    poolTex = new THREE.CanvasTexture(c);
    return poolTex;
  }
  function clearLamps() {
    for (const o of lampGroup.children) { if (!o.isSprite) o.geometry.dispose(); o.material.dispose(); }   // sprites share one geometry
    lampGroup.clear();
  }
  /** Lamps that are on (from main): a pool of light clipped to the lamp's room and a glow at the lamp. */
  function buildLamps() {
    clearLamps();
    if (!house) return;
    const strength = MOOD_LIGHT[mood].lamp;
    for (const l of lamps) {
      const f = house.floors.find((x) => x.id === l.floor);
      if (!f || (vis.get(f.id) || "solid") !== "solid" || f.shell) continue;
      const k = Math.min(1, strength * l.level);
      if (k <= 0) continue;
      const R = 3 + 0.8 * l.level, y = f.elevation + 0.012;
      const room = roomAt(f, l.at, pointInPolygon);
      const poly = room ? room.polygon : [[l.at[0] - R, l.at[1] - R], [l.at[0] + R, l.at[1] - R], [l.at[0] + R, l.at[1] + R], [l.at[0] - R, l.at[1] + R]];
      const geo = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([px, py]) => new THREE.Vector2(px, py))));
      // shape xy → world xz; UVs centre the soft texture on the lamp
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i);
        uv.setXY(i, (px - l.at[0]) / (2 * R) + 0.5, (py - l.at[1]) / (2 * R) + 0.5);
        pos.setXYZ(i, px, y, py);
      }
      pos.needsUpdate = true; uv.needsUpdate = true;
      geo.computeBoundingSphere();
      const tex = softTexture();
      const pool = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: l.color, transparent: true, opacity: 0.95 * k, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      pool.renderOrder = 2;
      lampGroup.add(pool);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: l.color, transparent: true, opacity: 0.9 * k, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.set(l.at[0], f.elevation + l.z, l.at[1]);
      glow.scale.setScalar(0.5 + 0.5 * l.level);
      glow.renderOrder = 3;
      lampGroup.add(glow);
    }
  }
  // the roof sits on the highest solid floor that has one; a floor above it (an attic) stays under it
  const roofFloor = () => [...house.floors].reverse().find((f) => f.roof && (vis.get(f.id) || "solid") === "solid") || null;

  // ── camera ──
  function resize() {
    if (fitted) { reset(); return; }
    fit(false);
    requestRender();
  }

  const azimuth = (q) => Math.PI / 4 + q * (Math.PI / 2);
  /** camera direction (from the target) for an azimuth; the top view looks straight down */
  function dirFor(az) {
    if (mode === "top") return new THREE.Vector3(0, 1, 0.0001);
    return new THREE.Vector3(Math.cos(ISO_TILT) * Math.sin(az), Math.sin(ISO_TILT), Math.cos(ISO_TILT) * Math.cos(az));
  }
  /** Frustum that fits the shown floors from every one of the four sides (so a turn never clips). */
  function fit(resetZoom) {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    const b = fitBox || { cx: 0, cy: 0, w: 10, h: 10, lo: 0, hi: 3, minX: -5, maxX: 5, minY: -5, maxY: 5 };
    let ex = 1, ey = 1;
    const corners = [];
    for (const x of [b.cx - b.w / 2, b.cx + b.w / 2]) for (const z of [b.cy - b.h / 2, b.cy + b.h / 2]) for (const y of [b.lo - SLAB, b.hi]) corners.push(new THREE.Vector3(x, y, z));
    const c = new THREE.Vector3(b.cx, (b.lo + b.hi) / 2, b.cy);
    for (const q of mode === "top" ? [0] : [0, 1, 2, 3]) {
      const d = dirFor(azimuth(q)).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(d).normalize();
      if (mode === "top") right.set(1, 0, 0);
      const up = d.clone().cross(right).normalize();
      for (const p of corners) { const v = p.clone().sub(c); ex = Math.max(ex, Math.abs(v.dot(right))); ey = Math.max(ey, Math.abs(v.dot(up))); }
    }
    const margin = w < 760 ? 1.12 : 1.18;
    const half = Math.max(ex, ey * (w / h)) * margin;
    ortho.left = -half; ortho.right = half; ortho.top = half * (h / w); ortho.bottom = -half * (h / w);
    if (resetZoom) ortho.zoom = 1;
    ortho.updateProjectionMatrix();
  }

  function placeCamera(target, az) {
    const d = dirFor(az).normalize().multiplyScalar(80);
    ortho.position.copy(target).add(d);
    ortho.up.set(0, 1, 0);
    ortho.lookAt(target);
  }

  /**
   * Start view (Dennis): zoomed in so the shown floor fills the free part of the screen (between the
   * button columns), seen from azimuth az. The frustum itself (fit) still covers every side at zoom 1.
   */
  function fillView(az, box = null, ring = FILL_RING) {
    const hb = box || fitBox?.fill || { cx: 0, cy: 0, w: 10, h: 10, lo: 0, hi: 3 }, b = hb;
    const w = Math.max(1, host.clientWidth), hgt = Math.max(1, host.clientHeight);
    const c = new THREE.Vector3(hb.cx, mode === "top" ? b.lo : (b.lo + b.hi) / 2, hb.cy);
    const d = dirFor(az).normalize();
    const right = mode === "top" ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(d).normalize();
    const up = d.clone().cross(right).normalize();
    // the house plus a little room for the names around it (they sit LABEL_MARGIN outside)
    const ys = mode === "top" ? [b.lo] : [b.lo - SLAB, b.hi];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [hb.cx - hb.w / 2 - ring, hb.cx + hb.w / 2 + ring]) for (const z of [hb.cy - hb.h / 2 - ring, hb.cy + hb.h / 2 + ring]) for (const y of ys) {
      const v = new THREE.Vector3(x, y, z).sub(c);
      const px = v.dot(right), py = v.dot(up);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    const ins = { left: 0, right: 0, top: 0, bottom: 0, ...(insets?.() || {}) };
    // padding for the name labels, which stick out of the ring by half their size
    const px = w < 760 ? 44 : 60, py = w < 760 ? 18 : 28;
    const fw = Math.max(40, w - ins.left - ins.right - 2 * px), fh = Math.max(40, hgt - ins.top - ins.bottom - 2 * py);
    // world units per px at zoom 1 are (right - left) / w
    const zx = fw / ((x1 - x0) * w / (ortho.right - ortho.left));
    const zy = fh / ((y1 - y0) * hgt / (ortho.top - ortho.bottom));
    const zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, Math.min(zx, zy)));
    // the box centre goes to the middle of the free area
    const perPx = (ortho.right - ortho.left) / w / zoom;
    const dx = (ins.left + px + fw / 2 - w / 2) * perPx, dy = (hgt / 2 - (ins.top + py + fh / 2)) * perPx;
    const target = c.clone().addScaledVector(right, (x0 + x1) / 2 - dx).addScaledVector(up, (y0 + y1) / 2 - dy);
    return { target, zoom };
  }

  /** Zoom into a room (its cluster button was tapped): the room fills the free area, animated. */
  function focusRoom(poly, floor) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const box = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY, lo: floor.elevation, hi: floor.elevation + Math.min(floor.wallHeight, 1.2) };
    const end = fillView(azimuth(quarter), box, 0.6);
    end.zoom = Math.max(end.zoom, ortho.zoom);           // never zoom out on a tap
    const t0 = performance.now(), z0 = ortho.zoom, s0 = controls.target.clone(), az = azimuth(quarter);
    fitted = false;
    cancelAnimationFrame(turnAnim);
    const step = (now) => {
      const k = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : Math.min(1, (now - t0) / TURN_MS), e = 1 - Math.pow(1 - k, 3);
      ortho.zoom = z0 + (end.zoom - z0) * e; ortho.updateProjectionMatrix();
      controls.target.copy(s0).lerp(end.target, e);
      placeCamera(controls.target, az);
      host.toggleAttribute("data-moving", k < 1);
      renderNow();
      if (k < 1) turnAnim = requestAnimationFrame(step); else { controls.update(); requestRender(); }
    };
    turnAnim = requestAnimationFrame(step);
  }

  /** Default camera for the current mode and what is shown. */
  function reset() {
    fit(true);
    const az = azimuth(quarter);
    const { target, zoom } = fillView(az);
    ortho.zoom = zoom;
    ortho.updateProjectionMatrix();
    placeCamera(target, az);
    controls.target.copy(target);
    controls.update();
    fitted = true;
    requestRender();
  }

  function setMode(m) {
    mode = m === "top" ? "top" : "3d";
    makeControls();
    build();          // the cutaway exists only in 3D
    reset();
  }

  /** Turn the iso view by 90° (dir +1 = clockwise seen from above), animated unless reduced motion. */
  function turn(dir) {
    if (mode === "top") return;
    const from = azimuth(quarter);
    quarter = (quarter + (dir > 0 ? 1 : 3)) % 4;
    const to = from + (dir > 0 ? 1 : -1) * (Math.PI / 2);
    cancelAnimationFrame(turnAnim);
    // pivot: the centre of the building (Dennis), not the point in the middle of the screen. A panned view
    // keeps its offset, turned with the house, so the building stays where it is on screen.
    const b = fitBox || { cx: 0, cy: 0 };
    const start = controls.target.clone();
    const pivot = new THREE.Vector3(b.cx, start.y, b.cy);
    const offset = start.clone().sub(pivot);
    const Y = new THREE.Vector3(0, 1, 0);
    const turned = (az) => pivot.clone().add(offset.clone().applyAxisAngle(Y, az - from));
    // the start view stays filled: the other side of the house may be wider, so zoom and centre follow
    const z0 = ortho.zoom, end = fitted ? fillView(to) : null;
    const fix = end ? end.target.clone().sub(turned(to)) : new THREE.Vector3();
    const targetAt = (az, e = 1) => turned(az).addScaledVector(fix, e);
    const zoomAt = (e) => { if (end) { ortho.zoom = z0 + (end.zoom - z0) * e; ortho.updateProjectionMatrix(); } };
    const finish = () => { zoomAt(1); controls.target.copy(targetAt(to)); placeCamera(controls.target, to); controls.update(); requestRender(); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { build(); finish(); return; }
    host.toggleAttribute("data-moving", true);
    const t0 = performance.now();
    let rebuilt = false;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / TURN_MS), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      if (k >= 0.5 && !rebuilt) { rebuilt = true; build(); }   // the cutaway follows the new front
      const az = from + (to - from) * e;
      zoomAt(e);
      controls.target.copy(targetAt(az, e));
      placeCamera(controls.target, az);
      renderNow();
      if (k < 1) turnAnim = requestAnimationFrame(step);
      else { host.toggleAttribute("data-moving", false); finish(); }
    };
    turnAnim = requestAnimationFrame(step);
  }


  /** Keyboard: left/right turn the iso view by 90° (3D), arrows pan (top view, or with Shift), +/- zoom. */
  function key(e) {
    const panPx = 40;
    const pan = mode === "top" || e.shiftKey;
    switch (e.key) {
      case "ArrowLeft": pan ? controls.pan(panPx, 0) : turn(-1); break;
      case "ArrowRight": pan ? controls.pan(-panPx, 0) : turn(1); break;
      case "ArrowUp": controls.pan(0, panPx); break;
      case "ArrowDown": controls.pan(0, -panPx); break;
      case "+": case "=": zoom(1.2); break;
      case "-": case "_": zoom(1 / 1.2); break;
      default: return false;
    }
    if (pan || e.key === "ArrowUp" || e.key === "ArrowDown") fitted = false;
    controls.update();
    requestRender();
    return true;
  }
  function zoom(f) { fitted = false; ortho.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, ortho.zoom * f)); ortho.updateProjectionMatrix(); controls.update(); requestRender(); }

  // ── occlusion: is a world point hidden behind a solid wall? ──
  const ray = new THREE.Raycaster();
  function occluded(world) {
    if (!solids.length) return false;
    const target = new THREE.Vector3(...world);
    // orthographic: rays are parallel to the view direction, so start far back along it
    const from = camera.isOrthographicCamera
      ? camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(-100).add(target)
      : camera.position.clone();
    const dir = target.clone().sub(from);
    const d = dir.length();
    ray.set(from, dir.normalize());
    ray.far = d - 0.15;                 // a point on the wall surface itself is not behind it
    return ray.intersectObjects(solids, false).length > 0;
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(host);

  makeControls();
  return {
    canvas,
    setHouse(h, visibility, { roof = false, keepCamera = false, focus: f = null } = {}) {
      house = h; vis = visibility; showRoof = roof; focus = f;
      build();
      if (!keepCamera) reset(); else requestRender();
    },
    setMode, reset, key, zoom, turn, occluded, requestRender, focusRoom,
    /** light mood: day | golden | blue | night (moods.js) */
    setMood(m) { if (!MOOD_LIGHT[m] || m === mood) return; mood = m; applyMood(); buildLamps(); requestRender(); },
    get mood() { return mood; },
    /** lamps that are on: [{ floor, at: [x, y], z, level 0–1, color 0xRRGGBB }] */
    setLamps(list) { lamps = list || []; buildLamps(); requestRender(); },
    get lampCount() { return lampGroup.children.length / 2; },
    /** pieces of furniture drawn (tests) */
    get furnitureCount() { let n = 0; houseGroup.traverse((o) => { n += o.userData.furnitureCount || 0; }); return n; },
    /** wall corners lowered by a sloped ceiling on a floor (tests) */
    sloped(id) { return houseGroup.getObjectByName(id)?.children.find((c) => c.userData.floor === id)?.userData.lowered ?? null; },
    /** the button columns changed size: the start view (if still untouched) fills the new free area */
    refill() { if (fitted && !host.hasAttribute("data-moving")) reset(); },
    get quarter() { return quarter; },
    /** screen position of the building centre at floor level (tests: the turn pivot stays put) */
    get centreOnScreen() { const b = fitBox || { cx: 0, cy: 0, lo: 0 }; ortho.updateMatrixWorld(); const v = new THREE.Vector3(b.cx, controls.target.y, b.cy).project(ortho); return [Math.round((v.x + 1) / 2 * host.clientWidth), Math.round((1 - v.y) / 2 * host.clientHeight)]; },
    /** room floors: lights on glow, temperature bands in the temperature view (recoloured in place) */
    shade(next, temp) {
      shades = next; tempMode = temp;
      paintRooms();
      requestRender();
    },
    recolor() { colors = palette(); build(); requestRender(); },
    get mode() { return mode; },
    get info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio() }; },
    loseContext() { renderer.getContext().getExtension("WEBGL_lose_context")?.loseContext(); },
    dispose() { ro.disconnect(); controls?.dispose(); disposeGroup(houseGroup); clearLamps(); poolTex?.dispose(); Object.values(patterns).forEach((p) => p.dispose()); renderer.dispose(); canvas.remove(); },
  };
}

function mergeGeos(geos) {
  const pos = [], nor = [];
  for (const g of geos) { pos.push(...g.getAttribute("position").array); nor.push(...g.getAttribute("normal").array); g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

// 3D view with three.js (vendor/three, MIT). Renders only on change (camera move, data, resize, theme),
// never in a loop (a 90° turn animates for a moment); pixel ratio capped so phones stay smooth.
// The 3D mode is an isometric 3/4 view (orthographic, fixed tilt) that turns in 90° steps to all four
// sides; drag pans, wheel/pinch zooms. Light walls, thick floor slabs and soft shadows (the look of
// Xiaomi Home 3D, Dennis 2026-12-10). Device buttons and room names are HTML
// overlays (view/overlay.js) placed with project(); this module only draws the house.
// World axes: plan x → x, plan y → z, height → y (see toWorld).

import * as THREE from "../../vendor/three/three.module.min.js";
import { OrbitControls } from "../../vendor/three/OrbitControls.min.js";
import { wallFrame, cutWall, bounds, project } from "../model/geometry.js";
import { wallHeightOf, openingsOf, houseBounds, wallLoop } from "../model/house.js";
import { palette, roomColor } from "./colors.js";

export const MAX_PIXEL_RATIO = 1.75;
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
 * createScene3D(host, { onFrame(view), onLost() }) → api or null (no WebGL).
 * view passed to onFrame: { mode, width, height, project(world) → { x, y, depth, visible } }.
 */
export function createScene3D(host, { onFrame, onLost } = {}) {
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
  const hemi = new THREE.HemisphereLight(0xffffff, 0xc9c4bd, 2.4);   // lint-ok light colours, not UI colours
  const sun = new THREE.DirectionalLight(0xfff6ea, 1.25);            // lint-ok
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(hemi, sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.13 }));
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
  let house = null, vis = new Map(), showRoof = false, colors = palette();
  let solids = [];          // meshes used for the "behind a wall" test
  let fitBox = null;        // bounds + height of what is shown, for reset()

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
    controls.addEventListener("start", () => host.toggleAttribute("data-moving", true));
    controls.addEventListener("end", () => { host.toggleAttribute("data-moving", false); requestRender(); });
  }

  // ── geometry ──
  function disposeGroup(g) {
    g.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    g.clear();
  }

  /** One merged, vertex-coloured mesh for all wall boxes of a floor (few draw calls). */
  function wallMesh(floor, ghost) {
    const pos = [], nor = [], col = [];
    // a shell floor (not lived in) is one neutral colour, without the dark cut on top
    const side = new THREE.Color(floor.shell ? colors.shell : colors.wall), top = new THREE.Color(floor.shell ? colors.shell : colors.wallTop);
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const bp = box.getAttribute("position"), bn = box.getAttribute("normal");
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    for (const wall of floor.walls) {
      const { length, dir, angle } = wallFrame(wall);
      const H = wallHeightOf(floor, wall), T = wall.thickness;
      for (const b of cutWall(length, H, openingsOf(floor, wall.id))) {
        // close corners: the end boxes reach half a thickness past the wall's end points
        const from = b.from <= 1e-6 ? -T / 2 : b.from, to = b.to >= length - 1e-6 ? length + T / 2 : b.to;
        const mid = (from + to) / 2;
        const cx = wall.a[0] + dir[0] * mid, cz = wall.a[1] + dir[1] * mid;
        s.set(to - from, b.top - b.bottom, T);
        p.set(cx, floor.elevation + (b.bottom + b.top) / 2, cz);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
        m.compose(p, q, s);
        nm.getNormalMatrix(m);
        for (let i = 0; i < bp.count; i++) {
          v.fromBufferAttribute(bp, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
          n.fromBufferAttribute(bn, i).applyMatrix3(nm).normalize(); nor.push(n.x, n.y, n.z);
          const c = n.y > 0.9 && b.top >= H - 1e-6 ? top : side;
          col.push(c.r, c.g, c.b);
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
    mesh.castShadow = !ghost;   // shadows fall on the ground only: inside, they would grey out the room colours
    return mesh;
  }

  function glassMesh(floor) {
    const geos = [];
    for (const o of floor.openings) {
      if (o.kind !== "window") continue;
      const wall = floor.walls.find((w) => w.id === o.wall);
      const { dir, angle } = wallFrame(wall);
      const g = new THREE.BoxGeometry(o.width, o.height, 0.03);
      g.rotateY(-angle);
      g.translate(wall.a[0] + dir[0] * o.offset, floor.elevation + o.sill + o.height / 2, wall.a[1] + dir[1] * o.offset);
      geos.push(g.toNonIndexed());
      g.dispose();
    }
    if (!geos.length) return null;
    const merged = mergeGeos(geos);
    return new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: colors.glass, transparent: true, opacity: 0.35, depthWrite: false }));
  }

  function floorMeshes(floor, ghost) {
    const out = [];
    const mat = (color) => new THREE.MeshLambertMaterial({ color, transparent: ghost, opacity: ghost ? 0.12 : 1, depthWrite: !ghost });
    // a thick slab: the room polygons (they tile the floor) or, without rooms, the outline of the walls
    const slab = (poly, color) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y))), { depth: SLAB, bevelEnabled: false });
      g.rotateX(Math.PI / 2);              // shape xy → world xz (plan y → +z), extruded downwards
      g.translate(0, floor.elevation + 0.002, 0);
      const m = new THREE.Mesh(g, mat(color));
      m.castShadow = !ghost;
      return m;
    };
    const rooms = floor.shell ? [] : floor.rooms;
    if (!rooms.length) {
      const loop = wallLoop(floor);
      const b = bounds([...floor.walls.flatMap((w) => [w.a, w.b])]);
      if (loop) out.push(slab(loop, floor.shell ? colors.shell : colors.floor));
      else if (b.w && b.h) out.push(slab([[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]], colors.floor));
    }
    for (const r of rooms) {
      const color = roomColor(colors, r, shades.get(`${floor.id}:${r.id}`), tempMode);
      const mesh = slab(r.polygon, color);
      mesh.userData.room = r.id;
      mesh.userData.key = `${floor.id}:${r.id}`;
      mesh.userData.r = r;
      out.push(mesh);
    }
    return out;
  }

  function roofMesh(floor) {
    const r = floor.roof;
    const b = bounds(floor.walls.flatMap((w) => [w.a, w.b]));
    const o = r.overhang, y0 = floor.elevation + floor.wallHeight, y1 = y0 + r.rise;
    let x0 = b.minX - o, x1 = b.maxX + o, z0 = b.minY - o, z1 = b.maxY + o;
    // ridge along x: eaves at z0/z1, ridge at the middle; along y: swap the roles
    const V = r.axis === "x"
      ? { e1a: [x0, y0, z0], e1b: [x1, y0, z0], ra: [x0, y1, (z0 + z1) / 2], rb: [x1, y1, (z0 + z1) / 2], e2a: [x0, y0, z1], e2b: [x1, y0, z1] }
      : { e1a: [x0, y0, z0], e1b: [x0, y0, z1], ra: [(x0 + x1) / 2, y1, z0], rb: [(x0 + x1) / 2, y1, z1], e2a: [x1, y0, z0], e2b: [x1, y0, z1] };
    const tri = [];
    const quad = (a, b2, c, d) => tri.push(...a, ...b2, ...c, ...a, ...c, ...d);
    quad(V.e1a, V.e1b, V.rb, V.ra);
    quad(V.e2a, V.ra, V.rb, V.e2b);
    // gable ends (inside the walls' line, no overhang)
    const g = r.axis === "x"
      ? [[[b.minX, y0, b.minY], [b.minX, y0, b.maxY], [b.minX, y1, (b.minY + b.maxY) / 2]], [[b.maxX, y0, b.minY], [b.maxX, y0, b.maxY], [b.maxX, y1, (b.minY + b.maxY) / 2]]]
      : [[[b.minX, y0, b.minY], [b.maxX, y0, b.minY], [(b.minX + b.maxX) / 2, y1, b.minY]], [[b.minX, y0, b.maxY], [b.maxX, y0, b.maxY], [(b.minX + b.maxX) / 2, y1, b.maxY]]];
    for (const t of g) tri.push(...t.flat());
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
    if (!house) return;
    const shown = [];
    for (const f of house.floors) {
      const how = vis.get(f.id) || "solid";
      if (how === "hidden") continue;
      const ghost = how === "ghost";
      const g = new THREE.Group();
      g.name = f.id;
      for (const m of floorMeshes(f, ghost)) g.add(m);
      const walls = wallMesh(f, ghost);
      g.add(walls);
      if (!ghost) { solids.push(walls); const glass = glassMesh(f); if (glass) g.add(glass); shown.push(f); }
      if (showRoof && f.roof && !ghost && f === topSolid()) g.add(roofMesh(f));
      houseGroup.add(g);
    }
    const ids = shown.map((f) => f.id);
    const hb = houseBounds(house, ids.length ? ids : null);
    const lo = shown.length ? Math.min(...shown.map((f) => f.elevation)) : 0;
    const hi = shown.length ? Math.max(...shown.map((f) => f.elevation + f.wallHeight)) : 3;
    fitBox = { ...hb, lo, hi };
    // ground shadow catcher and the sun's shadow box follow the house
    const size = Math.max(hb.w, hb.h, 4) * 3;
    ground.scale.set(size, size, 1);
    ground.position.set(hb.cx, Math.min(0, house.floors[0]?.elevation ?? 0) - SLAB - 0.01, hb.cy);
    const r = Math.max(hb.w, hb.h, hi - lo) * 0.9 + 2;
    sun.position.set(hb.cx - r * 0.6, hi + r * 1.4, hb.cy - r * 0.9);
    sun.target.position.set(hb.cx, lo, hb.cy);
    Object.assign(sun.shadow.camera, { left: -r * 1.3, right: r * 1.3, top: r * 1.3, bottom: -r * 1.3, near: 0.5, far: r * 5 });
    sun.shadow.camera.updateProjectionMatrix();
  }
  const topSolid = () => [...house.floors].reverse().find((f) => (vis.get(f.id) || "solid") === "solid") || null;

  // ── camera ──
  function resize() {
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

  /** Default camera for the current mode and what is shown. */
  function reset() {
    const b = fitBox || { cx: 0, cy: 0, lo: 0, hi: 3 };
    const target = new THREE.Vector3(b.cx, mode === "top" ? b.lo : (b.lo + b.hi) / 2, b.cy);
    fit(true);
    placeCamera(target, azimuth(quarter));
    controls.target.copy(target);
    controls.update();
    requestRender();
  }

  function setMode(m) {
    mode = m === "top" ? "top" : "3d";
    makeControls();
    reset();
  }

  /** Turn the iso view by 90° (dir +1 = clockwise seen from above), animated unless reduced motion. */
  function turn(dir) {
    if (mode === "top") return;
    const from = azimuth(quarter);
    quarter = (quarter + (dir > 0 ? 1 : 3)) % 4;
    const to = from + (dir > 0 ? 1 : -1) * (Math.PI / 2);
    cancelAnimationFrame(turnAnim);
    const target = controls.target.clone();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { placeCamera(target, to); controls.update(); requestRender(); return; }
    host.toggleAttribute("data-moving", true);
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / TURN_MS), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      placeCamera(target, from + (to - from) * e);
      renderNow();
      if (k < 1) turnAnim = requestAnimationFrame(step);
      else { host.toggleAttribute("data-moving", false); controls.update(); requestRender(); }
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
    controls.update();
    requestRender();
    return true;
  }
  function zoom(f) { ortho.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, ortho.zoom * f)); ortho.updateProjectionMatrix(); controls.update(); requestRender(); }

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
    setHouse(h, visibility, { roof = false, keepCamera = false } = {}) {
      house = h; vis = visibility; showRoof = roof;
      build();
      if (!keepCamera) reset(); else requestRender();
    },
    setMode, reset, key, zoom, turn, occluded, requestRender,
    get quarter() { return quarter; },
    /** room floors: lights on glow, temperature bands in the temperature view (recoloured in place) */
    shade(next, temp) {
      shades = next; tempMode = temp;
      houseGroup.traverse((o) => { if (o.userData.key) o.material.color.set(roomColor(colors, o.userData.r, shades.get(o.userData.key), tempMode)); });
      requestRender();
    },
    recolor() { colors = palette(); build(); requestRender(); },
    get mode() { return mode; },
    get info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio() }; },
    loseContext() { renderer.getContext().getExtension("WEBGL_lose_context")?.loseContext(); },
    dispose() { ro.disconnect(); controls?.dispose(); disposeGroup(houseGroup); renderer.dispose(); canvas.remove(); },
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

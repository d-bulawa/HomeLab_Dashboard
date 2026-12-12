// Furniture from code (0.10.0, after the "Andon" reference: walls, sofas and lamps are made in code there
// too). Each piece of floor.furniture becomes a few boxes: local x = width, local z =
// depth, y up, rotated by rot (degrees, clockwise seen from above) around its centre `at`. Colours come
// from the house file (color, accent) or the kind's default; these are material colours of real
// furniture, not UI colours. All boxes of a floor are merged into ONE vertex-coloured mesh (plus one for
// the glass), so a furnished floor costs two draw calls.

import * as THREE from "../../vendor/three/three.module.min.js";

// default colour and accent per kind (material colours)
const DEF = {
  box: ["#9a9a9a", "#6f6f6f"],          // lint-ok
  desk: ["#c9a06a", "#1d1d1f"],         // lint-ok oak top, black frame
  table: ["#c9a06a", "#1d1d1f"],        // lint-ok
  chair: ["#232325", "#2f2f33"],        // lint-ok
  sofa: ["#8a8f96", "#6f747b"],         // lint-ok
  bed: ["#e9e5de", "#9c8f80"],          // lint-ok linen, wooden frame
  shelf: ["#26262a", "#d8c29c"],        // lint-ok black boards, birch edges
  cabinet: ["#4a4b4f", "#4a4b4f"],      // lint-ok
  drawers: ["#4a4b4f", "#35363a"],      // lint-ok
  wardrobe: ["#e8e6e1", "#c9c4bb"],     // lint-ok
  monitor: ["#121214", "#2a2a2e"],      // lint-ok
  rug: ["#3b3d42", "#3b3d42"],          // lint-ok
  radiator: ["#f2f2f0", "#f2f2f0"],     // lint-ok
  plant: ["#4f7a45", "#b9a58c"],        // lint-ok leaves, pot
  printer: ["#2b2c30", "#111113"],      // lint-ok
  stairs: ["#e2e0da", "#cfccc4"],       // lint-ok painted treads, stringers
  railing: ["#f3f2ee", "#f3f2ee"],      // lint-ok white banister
  plaster: ["#dcc7a8", "#d49a84"],      // lint-ok old bare plaster: beige with pink patches
  floorlamp: ["#1c1c1e", "#b8935a"],    // lint-ok black, brass inside the shades
  panel: ["#1f1f22", "#1f1f22"],        // lint-ok flat wall cladding (tiles, mirror)
  toilet: ["#f4f4f2", "#e6e6e3"],       // lint-ok ceramic
  basin: ["#f4f4f2", "#c9cfd2"],        // lint-ok ceramic, chrome
  tree: ["#5f8a4a", "#6b5038"],         // lint-ok leaves, bark
  carport: ["#9a6a3c", "#9a6a3c"],      // lint-ok stained wood
  bin: ["#5a3d2b", "#2a2a2c"],          // lint-ok body, lid
  paving: ["#6e6a66", "#5d5955"],       // lint-ok concrete pavers
  lawn: ["#7f9e5a", "#64844a"],         // lint-ok grass
  archdoor: ["#14524a", "#ece6da"],     // lint-ok green door, light stone surround
  fence: ["#3f8a55", "#3f8a55"],        // lint-ok green bars
  loftbed: ["#f1f0ec", "#f7f7f5"],      // lint-ok white painted pine, mattress
  cubeshelf: ["#f3f3f1", "#1d1d20"],    // lint-ok white cube shelf, black bins
};
const GLASS = 0xbcd3dc;                 // lint-ok

// the wall closest to a point (a panel on a wall), within 0.4 m
function wallUnder(floor, [px, py]) {
  let best = null, bd = 0.4;
  for (const w of floor.walls) {
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - w.a[0]) * dx + (py - w.a[1]) * dy) / L2));
    const d = Math.hypot(px - w.a[0] - t * dx, py - w.a[1] - t * dy);
    if (d < bd) { bd = d; best = w; }
  }
  return best;
}

/** Group with every piece of furniture of a floor (y = 0 at the floor's surface; caller sets elevation). */
export function furnitureGroup(floor, { cut = null, cutH = 0.9 } = {}) {
  const g = new THREE.Group();
  const solid = { pos: [], nor: [], col: [] }, clear = { pos: [], nor: [], col: [] };
  const colors = new Map();
  const mat = (hex) => colors.get(hex) || colors.set(hex, new THREE.Color(hex)).get(hex);
  const glassCol = new THREE.Color(GLASS);
  const M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3();
  const add = (geo, color, into = solid) => {
    const ng = geo.index ? geo.toNonIndexed() : geo;
    ng.applyMatrix4(M);
    const p = ng.getAttribute("position"), n = ng.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      into.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      v.fromBufferAttribute(n, i).normalize(); into.nor.push(v.x, v.y, v.z);
      into.col.push(color.r, color.g, color.b);
    }
    if (ng !== geo) ng.dispose();
    geo.dispose();
  };
  let count = 0;
  for (const f of floor.furniture || []) {
    count++;
    const [c0, a0] = DEF[f.kind] || DEF.box;
    const col = mat(f.color || c0), acc = mat(f.accent || a0);
    const P = new THREE.Matrix4().compose(new THREE.Vector3(f.at[0], f.z || 0, f.at[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(f.rot || 0) * Math.PI / 180), new THREE.Vector3(1, 1, 1));
    // box(x, y, z = centre offsets in local metres; w, h, d sizes)
    const box = (x, y, z, w, h, d, c) => {
      if (w <= 0 || h <= 0 || d <= 0) return;
      M.multiplyMatrices(P, new THREE.Matrix4().makeTranslation(x, y, z));
      add(new THREE.BoxGeometry(w, h, d), c);
    };
    const { w, d, h } = f;
    switch (f.kind) {
      case "desk": case "table": {
        const t = 0.035;
        box(0, h - t / 2, 0, w, t, d, col);
        if (f.kind === "desk") {           // two T-legs
          for (const sx of [-1, 1]) { box(sx * (w / 2 - 0.12), (h - t) / 2, 0, 0.06, h - t, 0.06, acc); box(sx * (w / 2 - 0.12), 0.015, 0, 0.07, 0.03, d * 0.85, acc); }
          box(0, h - t - 0.05, -d / 2 + 0.08, w - 0.3, 0.06, 0.04, acc);
        } else for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (w / 2 - 0.05), (h - t) / 2, sz * (d / 2 - 0.05), 0.05, h - t, 0.05, acc);
        break;
      }
      case "chair": {
        const seat = Math.min(0.5, h * 0.42);
        box(0, seat, 0, w * 0.9, 0.08, d * 0.85, col);
        box(0, seat + (h - seat) / 2, d / 2 - 0.05, w * 0.85, h - seat, 0.06, col);
        box(0, seat / 2, 0, 0.06, seat, 0.06, acc);
        box(0, 0.04, 0, w, 0.04, d, acc);
        break;
      }
      case "sofa": {
        const seat = Math.min(0.45, h * 0.55);
        box(0, seat / 2, 0.04, w, seat, d - 0.08, col);
        box(0, (h + seat) / 2 - 0.02, d / 2 - 0.1, w, h - seat + 0.04, 0.2, acc);
        for (const sx of [-1, 1]) box(sx * (w / 2 - 0.09), seat * 0.75, 0.04, 0.18, seat * 1.5, d - 0.08, acc);
        break;
      }
      case "bed": {
        box(0, 0.15, 0, w, 0.3, d, acc);
        box(0, 0.38, 0.03, w - 0.08, 0.18, d - 0.1, col);
        box(0, Math.max(0.6, h) / 2, -d / 2 + 0.04, w, Math.max(0.6, h), 0.08, acc);   // headboard at the back (local −z)
        for (const sx of w > 1.2 ? [-1, 1] : [0]) box(sx * w / 4, 0.52, -d / 2 + 0.3, w > 1.2 ? w / 2 - 0.2 : w - 0.2, 0.1, 0.35, mat("#f6f4f0"));   // lint-ok pillows
        break;
      }
      case "shelf": {                      // open grid of boards, edges in the accent colour
        const t = 0.022, rows = Math.max(1, Math.round(h / 0.36)), cols = Math.max(1, Math.round(w / 0.4));
        box(0, h / 2, -d / 2 + 0.005, w, h, 0.01, col);                     // back
        for (let r = 0; r <= rows; r++) box(0, Math.min(h - t / 2, r * h / rows + t / 2), 0, w, t, d, col);
        for (let c = 0; c <= cols; c++) box(-w / 2 + Math.min(w - t / 2, c * w / cols + t / 2) , h / 2, d / 2 - 0.003, t, h, 0.006, acc);
        for (let c = 0; c <= cols; c++) box(-w / 2 + Math.min(w - t / 2, c * w / cols + t / 2), h / 2, 0, t, h, d - 0.01, col);
        break;
      }
      case "cabinet": {                    // closed body, optionally a glass case on top (glass = its height)
        const gh = Math.min(f.glass || 0, h - 0.05), body = h - gh;
        box(0, body / 2, 0, w, body, d, col);
        if (gh > 0) {
          const t = 0.025;
          box(0, h - t / 2, 0, w, t, d, col);
          box(0, body + gh / 2, -d / 2 + t / 2, w, gh, t, acc);
          for (const sx of [-1, 1]) box(sx * (w / 2 - t / 2), body + gh / 2, 0, t, gh, d, col);
          M.multiplyMatrices(P, new THREE.Matrix4().makeTranslation(0, body + (gh - t) / 2, d / 2 - 0.01));
          add(new THREE.BoxGeometry(w - 2 * t, gh - t, 0.01), glassCol, clear);
        }
        break;
      }
      case "drawers": {                    // block with drawer fronts
        box(0, h / 2, 0, w, h, d, col);
        const n = Math.max(1, Math.round(h / 0.14));
        for (let i = 1; i < n; i++) box(0, i * h / n, d / 2 + 0.002, w - 0.04, 0.012, 0.006, acc);
        break;
      }
      case "wardrobe": {
        box(0, h / 2, 0, w, h, d, col);
        const doors = Math.max(1, Math.round(w / 0.5));
        for (let i = 1; i < doors; i++) box(-w / 2 + i * w / doors, h / 2, d / 2 + 0.002, 0.012, h - 0.04, 0.006, acc);
        break;
      }
      case "monitor": {                    // screen on a stand; h = screen height, z puts it on the desk
        box(0, 0.11 + h / 2, 0, w, h, Math.max(0.02, d * 0.2), col);
        box(0, 0.06, 0, 0.05, 0.12, 0.05, acc);
        box(0, 0.008, 0, 0.25, 0.016, Math.max(0.12, d), acc);
        break;
      }
      case "rug": box(0, h / 2, 0, w, h, d, col); break;
      case "stairs": {                     // open treads rising from the front (local +z) to the back; d = run, h = rise
        const n = Math.max(2, Math.round(h / 0.19)), run = d / n, rise = h / n;
        for (let i = 0; i < n; i++) box(0, (i + 1) * rise - 0.025, d / 2 - (i + 0.5) * run, w - 0.08, 0.05, run + 0.02, col);
        const len = Math.hypot(d, h), ang = Math.atan2(h, d);
        for (const sx of [-1, 1]) {        // stringers along both sides
          M.multiplyMatrices(P, new THREE.Matrix4().compose(new THREE.Vector3(sx * (w / 2 - 0.03), h / 2 - 0.08, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang), new THREE.Vector3(1, 1, 1)));
          add(new THREE.BoxGeometry(0.05, 0.24, len), acc);
        }
        // handrail rising with the stair on its open side(s), white balusters on every tread
        const white = mat(DEF.railing[0]);
        for (const sx of f.rail === 2 ? [-1, 1] : f.rail ? [f.rail] : []) {
          const x = sx * (w / 2 - 0.03);
          M.multiplyMatrices(P, new THREE.Matrix4().compose(new THREE.Vector3(x, h / 2 + 0.9, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang), new THREE.Vector3(1, 1, 1)));
          add(new THREE.BoxGeometry(0.06, 0.06, len), white);
          // balusters end under the rail (rail centre at 0.9 + rise·(i + ½) above tread i's middle)
          const bh = 0.87 - rise / 2;
          for (let i = 0; i < n; i++) box(x, (i + 1) * rise + bh / 2, d / 2 - (i + 0.5) * run, 0.03, bh, 0.03, white);
          box(x, 0.47, d / 2 - 0.04, 0.08, 0.94, 0.08, white);           // newel post where the stair starts
          box(x, h + 0.47, -d / 2 + 0.04, 0.08, 0.94, 0.08, white);       // and at the top
        }
        break;
      }
      case "panel": case "plaster": {      // flat cladding / patchy bare plaster on a wall: w × h (local x/y), z = bottom edge
        // the cutaway lowers the wall it hangs on: the panel ends there too
        const hw = cut?.size ? wallUnder(floor, f.at) : null;
        const top = hw && cut.has(hw.id) ? Math.min(h, cutH - (f.z || 0)) : h;
        if (top <= 0.02) break;
        if (f.kind === "panel") { box(0, top / 2, 0, w, top, Math.max(0.005, d), col); break; }
        const cell = 0.06, nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(top / cell));
        const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7 + (f.at[0] + f.at[1]) * 17.3) * 43758.5453; return s - Math.floor(s); };
        const noise = (x, y) => {           // value noise, smooth between lattice points
          const i = Math.floor(x), j = Math.floor(y), u = x - i, v2 = y - j, s = (t) => t * t * (3 - 2 * t);
          const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), e = hash(i + 1, j + 1);
          return a + (b - a) * s(u) + (c - a) * s(v2) + (a - b - c + e) * s(u) * s(v2);
        };
        const pale = mat("#efe8dc"), tmp = new THREE.Color();      // lint-ok whitish lime spots
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
          const x = (i + 0.5) * cell, y = (j + 0.5) * cell;
          const n = noise(x * 2.2, y * 2.2) * 0.65 + noise(x * 7, y * 7) * 0.35;
          tmp.copy(col).lerp(acc, Math.max(0, Math.min(1, (n - 0.45) * 2.6)));
          if (noise(x * 5 + 40, y * 5) > 0.78) tmp.lerp(pale, 0.7);
          box(-w / 2 + x, y, 0, cell + 0.001, cell + 0.001, Math.max(0.005, d), mat("#" + tmp.getHexString()));
        }
        break;
      }
      case "floorlamp": {                  // arc lamp: pole and a cluster of shades (w = spread)
        box(0, 0.015, 0, 0.3, 0.03, 0.3, col);
        box(0, h * 0.35, 0, 0.03, h * 0.7, 0.03, col);
        const shades = [[-0.5, 0.78], [0.45, 0.85], [-0.15, 0.95], [0.25, 1.0], [-0.4, 0.9]];
        for (const [sx, sy] of shades) {
          box(sx * w / 2, h * sy - 0.1, 0, 0.02, 0.2, 0.02, col);
          box(sx * w / 2, h * sy, 0, 0.17, 0.13, 0.17, col);
          box(sx * w / 2, h * sy - 0.066, 0, 0.13, 0.004, 0.13, acc);
        }
        break;
      }
      case "toilet": {                     // cistern against the wall (local −z), bowl towards +z
        box(0, 0.6, -d / 2 + 0.09, w, 0.4, 0.18, col);
        box(0, 0.2, 0.05, w * 0.6, 0.4, d - 0.25, col);
        box(0, 0.41, 0.05, w * 0.85, 0.03, d - 0.22, acc);
        break;
      }
      case "basin": {                      // wall-hung basin; h = rim height, tap at the back
        box(0, h - 0.08, 0, w, 0.16, d, col);
        box(0, h + 0.06, -d / 2 + 0.06, 0.04, 0.12, 0.04, acc);
        box(0, (h - 0.16) / 2, -d / 2 + 0.06, 0.06, h - 0.16, 0.06, mat("#d8d8d6"));   // lint-ok waste pipe
        break;
      }
      case "railing": {                    // handrail on balusters; w = length, h = height
        const n = Math.max(2, Math.round(w / 0.13));
        box(0, h - 0.03, 0, w, 0.06, Math.max(0.07, d), col);
        box(0, 0.04, 0, w, 0.04, 0.05, col);
        for (let i = 0; i <= n; i++) box(-w / 2 + Math.min(w - 0.02, Math.max(0.02, i * w / n)), h / 2, 0, i === 0 || i === n ? 0.08 : 0.03, h, i === 0 || i === n ? 0.08 : 0.03, col);
        break;
      }
      case "tree": {                       // deciduous tree: trunk and a crown of leafy blocks; w = crown width, h = height
        const R = w / 2, cy = h - R * 0.95;
        box(0, cy / 2, 0, Math.max(0.12, w * 0.07), cy, Math.max(0.12, w * 0.07), acc);
        const light = mat("#" + col.clone().lerp(mat("#c9d98a"), 0.25).getHexString());   // lint-ok sunlit leaves
        box(0, cy, 0, R * 1.3, R * 1.2, R * 1.3, col);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4 + 0.3, r = R * (i % 2 ? 0.55 : 0.45), s = R * (i % 2 ? 0.8 : 0.95);
          box(Math.cos(a) * r, cy + (i % 3 - 1) * R * 0.3, Math.sin(a) * r, s, s * 0.9, s, i % 2 ? light : col);
        }
        box(0, cy + R * 0.55, 0, R * 0.9, R * 0.6, R * 0.9, light);
        break;
      }
      case "carport": {                    // pergola: four posts, two beams, rafters, a lattice side at local +x
        const t = 0.12;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (w / 2 - t / 2), h / 2, sz * (d / 2 - t / 2), t, h, t, col);
        for (const sx of [-1, 1]) box(sx * (w / 2 - t / 2), h - 0.1, 0, 0.08, 0.2, d + 0.3, acc);
        const n = Math.max(2, Math.round(d / 0.5));
        for (let i = 0; i <= n; i++) box(0, h + 0.06, -d / 2 + i * d / n, w + 0.3, 0.12, 0.05, acc);
        const lx = w / 2 - t / 2, top = h - 0.25, step = 0.18;
        for (let zz = -d / 2 + step; zz < d / 2 - 0.05; zz += step) box(lx, 0.1 + (top - 0.1) / 2, zz, 0.03, top - 0.1, 0.03, col);
        for (let yy = 0.1 + step; yy < top; yy += step) box(lx, yy, 0, 0.03, 0.03, d - t, col);
        break;
      }
      case "bin": {                        // wheelie bin: body, lid (accent), two wheels at the back (−z)
        box(0, (h - 0.05) / 2 + 0.03, 0, w, h - 0.08, d, col);
        box(0, h - 0.025, 0.01, w + 0.03, 0.05, d + 0.04, acc);
        for (const sx of [-1, 1]) box(sx * (w / 2 - 0.05), 0.1, -d / 2 + 0.06, 0.05, 0.2, 0.2, mat("#1c1c1e"));   // lint-ok rubber
        break;
      }
      case "paving": case "lawn": {        // ground cover: w × d of pavers (40 × 20 cm, running bond) or grass patches
        const paver = f.kind === "paving", cw = paver ? 0.4 : 0.5, cd = paver ? 0.2 : 0.5, th = Math.max(0.01, h);
        const hash = (i, j) => { const v = Math.sin(i * 91.7 + j * 47.3 + f.at[0] * 13.1 + f.at[1] * 7.7) * 43758.5453; return v - Math.floor(v); };
        const tmp = new THREE.Color();
        const nz = Math.max(1, Math.round(d / cd));
        for (let j = 0; j < nz; j++) {
          const off = paver && j % 2 ? cw / 2 : 0, z0 = -d / 2 + j * d / nz, dz = d / nz;
          for (let x0 = -w / 2 - off; x0 < w / 2 - 0.001; x0 += cw) {
            const a = Math.max(-w / 2, x0), b = Math.min(w / 2, x0 + cw);
            if (b - a < 0.01) continue;
            tmp.copy(col).lerp(acc, hash(Math.round(x0 * 10), j) * (paver ? 1 : 0.5));
            box((a + b) / 2, th / 2, z0 + dz / 2, b - a - (paver ? 0.012 : 0), th, dz - (paver ? 0.012 : 0), mat("#" + tmp.getHexString()));
          }
        }
        if (paver) box(0, th * 0.3, 0, w, th * 0.6, d, mat("#3e3b38"));            // lint-ok joints
        break;
      }
      case "archdoor": {                   // double door with a round arch, on a wall's outside face (front +z): w, h incl. arch
        const r = w / 2, sh = h - r, n = 16, dw = w / n;
        const strips = (rad, y0, z, dz, c, into) => {          // vertical strips that fill rectangle + arch
          for (let i = 0; i < n; i++) {
            const x = -w / 2 + (i + 0.5) * dw, xr = x * rad / r, top = sh + Math.sqrt(Math.max(0, rad * rad - xr * xr));
            M.multiplyMatrices(P, new THREE.Matrix4().makeTranslation(xr, (y0 + top) / 2, z));
            add(new THREE.BoxGeometry(dw * rad / r + 0.002, top - y0, dz), c, into);
          }
        };
        strips(r + 0.12, 0, -0.01, d, acc);                   // light stone surround
        strips(r, 0, 0.005, d, col);                          // the two leaves
        box(0, h / 2, d / 2 + 0.012, 0.025, h - 0.05, 0.01, mat("#0b3a34"));      // lint-ok meeting stile
        // glazed upper part with white bars, in each leaf
        const gy = sh - 0.25, white = mat("#f1efe9");         // lint-ok
        for (const sx of [-1, 1]) {
          const cx = sx * r / 2, gw = r - 0.2;
          for (let i = 0; i < 6; i++) {
            const x = cx - gw / 2 + (i + 0.5) * gw / 6, ax = Math.abs(x);
            const top = sh + Math.sqrt(Math.max(0, (r - 0.1) ** 2 - ax * ax)) - 0.06;
            if (top - gy < 0.05) continue;
            M.multiplyMatrices(P, new THREE.Matrix4().makeTranslation(x, (gy + top) / 2, d / 2 + 0.012));
            add(new THREE.BoxGeometry(gw / 6, top - gy, 0.01), glassCol);
          }
          box(cx, (gy + sh + r * 0.7) / 2, d / 2 + 0.02, 0.02, sh + r * 0.7 - gy, 0.012, white);
          for (const yy of [gy + 0.25, gy + 0.5]) box(cx, yy, d / 2 + 0.02, gw, 0.02, 0.012, white);
        }
        box(r * 0.12, 1.05, d / 2 + 0.04, 0.03, 0.16, 0.04, mat("#c9cdd0"));    // lint-ok handle
        box(-r / 2, 1.1, d / 2 + 0.02, 0.32, 0.05, 0.012, mat("#c9cdd0"));      // lint-ok letter slot
        break;
      }
      case "fence": {                      // garden fence: top and bottom rails, bars every 12 cm, posts every 2 m
        box(0, h - 0.03, 0, w, 0.05, 0.04, col);
        box(0, 0.12, 0, w, 0.04, 0.04, col);
        const n = Math.max(2, Math.round(w / 0.12));
        for (let i = 0; i <= n; i++) box(-w / 2 + i * w / n, h / 2, 0, 0.02, h, 0.02, col);
        const np = Math.max(1, Math.round(w / 2));
        for (let i = 0; i <= np; i++) box(-w / 2 + i * w / np, (h + 0.08) / 2, 0, 0.06, h + 0.08, 0.06, acc);
        break;
      }
      case "loftbed": {                    // loft bed: w = length (local x), d = width, h = top of the rails; ladder at −x on the front (+z)
        const t = 0.07, top = h - 0.36;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (w / 2 - t / 2), h / 2, sz * (d / 2 - t / 2), t, h, t, col);
        box(0, top - 0.06, 0, w - 0.02, 0.04, d - 0.02, col);                   // slatted base
        box(0, top + 0.04, 0, w - 2 * t, 0.16, d - 2 * t, acc);                // mattress
        for (const sz of [-1, 1]) {
          box(0, top - 0.03, sz * (d / 2 - 0.02), w, 0.14, 0.035, col);         // side boards
          box(sz > 0 ? 0.25 : 0, h - 0.05, sz * (d / 2 - 0.02), sz > 0 ? w - 0.5 : w, 0.08, 0.035, col);   // guard rail (gap at the ladder)
        }
        for (const sx of [-1, 1]) for (const y of [top + 0.15, h - 0.05]) box(sx * (w / 2 - 0.02), y, 0, 0.035, 0.08, d, col);
        box(0, 0.75, -d / 2 + 0.02, w - 2 * t, 0.1, 0.03, col);                 // back brace
        // ladder: two stringers from the platform's front edge down to the floor 45 cm out, rungs every 28 cm
        const lx = -w / 2 + 0.3, run = 0.45, len = Math.hypot(top, run), ang = Math.atan2(run, top);
        for (const sx of [-1, 1]) {
          M.multiplyMatrices(P, new THREE.Matrix4().compose(new THREE.Vector3(lx + sx * 0.2, top / 2, d / 2 + run / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang), new THREE.Vector3(1, 1, 1)));
          add(new THREE.BoxGeometry(0.05, len, 0.07), col);
        }
        for (let y = 0.28; y < top - 0.1; y += 0.28) box(lx, y, d / 2 + run * (1 - y / top), 0.4, 0.03, 0.09, col);
        break;
      }
      case "cubeshelf": {                  // cube shelf (33 cm cells, 1.5 cm boards) with bins (accent) in every cell
        const t = 0.016, cx = Math.max(1, Math.round(w / 0.375)), cy = Math.max(1, Math.round(h / 0.375));
        box(0, h / 2, -d / 2 + 0.004, w, h, 0.008, col);
        for (let r = 0; r <= cy; r++) box(0, Math.min(h - t / 2, Math.max(t / 2, r * h / cy)), 0, w, t, d, col);
        for (let c = 0; c <= cx; c++) box(-w / 2 + Math.min(w - t / 2, Math.max(t / 2, c * w / cx)), h / 2, 0, t, h, d, col);
        if (!(f.accent && f.accent === f.color)) for (let r = 0; r < cy; r++) for (let c = 0; c < cx; c++)
          box(-w / 2 + (c + 0.5) * w / cx, (r + 0.5) * h / cy, 0.02, w / cx - 0.05, h / cy - 0.05, d - 0.06, acc);
        break;
      }
      case "radiator": {
        const n = Math.max(2, Math.round(w / 0.065));
        for (let i = 0; i < n; i++) box(-w / 2 + (i + 0.5) * w / n, 0.1 + (h - 0.1) / 2, 0, w / n * 0.7, h - 0.1, d, col);
        break;
      }
      case "plant": {
        const pot = Math.min(0.35, h * 0.35);
        box(0, pot / 2, 0, w * 0.6, pot, d * 0.6, acc);
        M.multiplyMatrices(P, new THREE.Matrix4().compose(new THREE.Vector3(0, pot + (h - pot) / 2, 0), new THREE.Quaternion(), new THREE.Vector3(w, h - pot, d)));
        add(new THREE.SphereGeometry(0.5, 10, 8), col);
        break;
      }
      case "printer": {
        box(0, h / 2, 0, w, h, d, col);
        box(0, h * 0.55, d / 2 + 0.003, w * 0.7, h * 0.55, 0.006, acc);
        break;
      }
      default: box(0, h / 2, 0, w, h, d, col);
    }
  }
  const mesh = (a, material) => {
    if (!a.pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(a.pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(a.nor, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(a.col, 3));
    const m = new THREE.Mesh(geo, material);
    m.castShadow = material.opacity === 1;
    g.add(m);
  };
  mesh(solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh(clear, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.28, depthWrite: false }));
  g.userData.furnitureCount = count;
  return g;
}

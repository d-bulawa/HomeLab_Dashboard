// Stage 4: scoring (ring borders, gauge touching the higher ring, tenths), group centre, enclosing circle,
// extreme spread, correction hints, homography (rectification) and the target type files.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scoreHit, scoreAll, ringsOf, outerRadius, groupCenter, groupStats, enclosingCircle, extremeSpread, homography, applyH, invertH, photoToTarget, centerToTarget, hintKey } from "../js/model/target.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "targets");
const load = (id) => JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), "utf8"));
const P25 = load("issf-25m-precision");
const AR = load("issf-10m-air-rifle");
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test("target files: listed, complete, sources quoted, unverified ones marked", () => {
  const idx = JSON.parse(fs.readFileSync(path.join(DIR, "index.json"), "utf8"));
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)).sort();
  assert.deepEqual([...idx.types].sort(), files);
  for (const id of idx.types) {
    const t = load(id);
    assert.equal(t.id, id);
    assert.ok(t.name && t.source && typeof t.verified === "boolean", id);
    const ds = t.rings.map((r) => r.d);
    assert.deepEqual(ds, [...ds].sort((a, b) => a - b), `${id}: rings from the inside out`);
    const vs = t.rings.map((r) => r.value);
    if (t.tenths === false) assert.ok(vs.every((v, i) => i === 0 || v < vs[i - 1]), `${id}: values fall outwards`);
    else assert.deepEqual(vs, vs.map((_, i) => vs[0] - i), `${id}: values step by one`);
    if (!t.verified) assert.match(t.source, /NOT checked|not checked/, `${id}: unverified types say so`);
  }
  // spot checks against ISSF GTR 6.3.4.5 (25 m precision): 10 = 50 mm, 1 = 500 mm, inner ten 25 mm
  assert.deepEqual([P25.rings[0].d, P25.rings[9].d, P25.innerTen], [50, 500, 25]);
  assert.equal(outerRadius(P25), 250);
  assert.equal(ringsOf(P25)[0].value, 10);
  // spot checks against BDS Sporthandbuch Teil Z (27.06.2025): the black equals the outer edge of its lowest ring
  for (const [id, low, black] of [["bds-z1-100m", 5, 204], ["bds-z2-50m-scope", 5, 79], ["bds-z4-100m-scope", 5, 112], ["bds-z8-300m-scope", 5, 336],
    ["bds-25m-precision", 7, 200], ["bds-z18-pg", 5, 38.1], ["bds-z19-300m-pg", 6, 170], ["bds-z21-25m-precision-rifle", 7, 200]]) {
    const t = load(id);
    near(t.rings.find((r) => r.value === low).d, black, 1e-3);
    near(t.black.d, black, 1e-3);
  }
  const z20 = load("bds-z20-25m-interval");         // Z-20: ring 9 ends at 180 mm, the black (200 mm) reaches into ring 8
  assert.deepEqual([z20.rings[1].d, z20.black.d, z20.black.inner, z20.rings.at(-1).value], [180, 200, 100, 5]);
});

test("ring borders with the gauge: touching the line counts the higher ring", () => {
  const g = 9.65;                                     // ISSF Annex 1.4.1, 25 m centre fire
  // the 10 ring has radius 25 mm: a hole centre at 25 + 4.825 just touches it
  assert.equal(scoreHit(P25, { x: 25 + g / 2, y: 0 }, g).ring, 10);
  assert.equal(scoreHit(P25, { x: 25 + g / 2 + 0.01, y: 0 }, g).ring, 9);
  assert.equal(scoreHit(P25, { x: 0, y: -(50 + g / 2) }, g).ring, 9);           // direction does not matter
  assert.equal(scoreHit(P25, { x: 250 + g / 2, y: 0 }, g).ring, 1);
  assert.equal(scoreHit(P25, { x: 250 + g / 2 + 0.01, y: 0 }, g).ring, 0);      // miss
  // a smaller gauge (.22, 5.6 mm) at the same place scores lower
  assert.equal(scoreHit(P25, { x: 28, y: 0 }, 9.65).ring, 10);
  assert.equal(scoreHit(P25, { x: 28, y: 0 }, 5.6).ring, 9);
  // inner ten: 25 mm diameter
  assert.equal(scoreHit(P25, { x: 12.5 + g / 2, y: 0 }, g).inner, true);
  assert.equal(scoreHit(P25, { x: 12.6 + g / 2, y: 0 }, g).inner, false);
});

test("tenths: linear inside the ring band, 10.9 at most, misses 0.0", () => {
  const g = 9.65;
  near(scoreHit(P25, { x: 0, y: 0 }, g).decimal, 10.9);
  near(scoreHit(P25, { x: 25 + g / 2, y: 0 }, g).decimal, 10.0);              // on the 10 line
  near(scoreHit(P25, { x: 25 + g / 2 + 12.5, y: 0 }, g).decimal, 9.5);        // middle of the 9 band (25 mm wide)
  near(scoreHit(P25, { x: 25 + g / 2 + 25, y: 0 }, g).decimal, 9.0);          // on the 9 line
  near(scoreHit(P25, { x: 25 + g / 2 + 2.6, y: 0 }, g).decimal, 9.8);         // 9.896… rounds down
  near(scoreHit(P25, { x: 300, y: 0 }, g).decimal, 0);
  // the air rifle 10 is a 0.5 mm dot with 4.5 mm gauge: centre shot = 10.9 (cap), dot touched = 10.x
  near(scoreHit(AR, { x: 0, y: 0 }, 4.5).decimal, 10.9);
  assert.equal(scoreHit(AR, { x: 2.5, y: 0 }, 4.5).ring, 10);
  assert.equal(scoreHit(AR, { x: 2.51, y: 0 }, 4.5).ring, 9);
  const sum = scoreAll(P25, [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 300, y: 0 }], g);
  assert.equal(sum.rings, 10 + 9 + 0); assert.equal(sum.count, 3);
});

test("group: centre, extreme spread, enclosing circle, correction hint", () => {
  const hits = [{ x: -30, y: 10 }, { x: -20, y: 14 }, { x: -26, y: 22 }, { x: -24, y: 6 }];
  const c = groupCenter(hits);
  near(c.x, -25); near(c.y, 13);
  near(extremeSpread(hits), Math.hypot(-26 - -24, 22 - 6));
  const circ = enclosingCircle(hits);
  for (const h of hits) assert.ok(Math.hypot(h.x - circ.x, h.y - circ.y) <= circ.r + 1e-6);
  // minimal: two points on opposite ends lie on the circle
  const two = enclosingCircle([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
  near(two.r, 5); near(two.x, 5);
  const tri = enclosingCircle([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }]);
  near(Math.hypot(tri.x, tri.y), tri.r); near(Math.hypot(tri.x - 10, tri.y), tri.r); near(Math.hypot(tri.x - 5, tri.y - 8), tri.r);
  const st = groupStats(hits, 9.65);
  assert.equal(hintKey(st.hint), "high-left");
  near(st.diameter, st.spread + 9.65);
  assert.equal(hintKey(groupStats([{ x: 1, y: -1 }, { x: -1, y: 1 }], 9.65).hint), "centered");
  assert.equal(hintKey(groupStats([{ x: 2, y: -40 }, { x: -2, y: -44 }], 9.65).hint), "low");
  assert.equal(groupStats([], 9.65), null);
});

test("homography: four points map exactly, inverse returns, perspective is removed", () => {
  const src = [{ x: 120, y: 80 }, { x: 900, y: 140 }, { x: 860, y: 700 }, { x: 150, y: 650 }];
  const dst = [{ x: -250, y: 250 }, { x: 250, y: 250 }, { x: 250, y: -250 }, { x: -250, y: -250 }];
  const H = homography(src, dst);
  src.forEach((p, i) => { const q = applyH(H, p); near(q.x, dst[i].x, 1e-6); near(q.y, dst[i].y, 1e-6); });
  const Hi = invertH(H);
  const p = applyH(Hi, applyH(H, { x: 500, y: 400 }));
  near(p.x, 500, 1e-6); near(p.y, 400, 1e-6);
  // a known target point seen in perspective is recovered after rectification
  const T = homography(dst, src);                      // target mm → photo px (the "camera")
  const photoHit = applyH(T, { x: 37, y: -12 });
  const back = applyH(photoToTarget(src, { mode: "corners", sheet: { w: 500, h: 500, cx: 250, cy: 250 } }), photoHit);
  near(back.x, 37, 1e-6); near(back.y, -12, 1e-6);
  // ring mode: top, right, bottom, left of a ring with radius 100
  const ringPts = [{ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 0, y: -100 }, { x: -100, y: 0 }].map((q) => applyH(T, q));
  const R = photoToTarget(ringPts, { mode: "ring", radius: 100 });
  const r2 = applyH(R, applyH(T, { x: -60, y: 45 }));
  near(r2.x, -60, 1e-6); near(r2.y, 45, 1e-6);
  assert.throws(() => homography([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], dst));
  // centre + edge (frontal photo): photo y down → target y up
  const C = centerToTarget({ x: 500, y: 500 }, { x: 700, y: 500 }, 100);
  const q = applyH(C, { x: 550, y: 400 });
  near(q.x, 25); near(q.y, 50);
});

test("gauge per caliber: rule gauge where the type names one, else the bullet diameter marked as such", async () => {
  const { defaultGauge, seriesSums, heatGrid } = await import("../js/model/target.js");
  assert.deepEqual(defaultGauge(P25, "9 mm Luger"), { mm: 9.65, from: "rule", key: "centrefire" });
  assert.deepEqual(defaultGauge(P25, ".22 lr"), { mm: 5.6, from: "rule", key: "rimfire" });
  assert.equal(defaultGauge(P25, ".223 Remington").key, "centrefire");     // .223 is not rimfire
  const R50 = load("issf-50m-rifle");
  assert.deepEqual(defaultGauge(R50, ".223 Remington"), { mm: 5.7, from: "bullet", key: "" });
  assert.equal(defaultGauge(AR, "4.5 mm (.177)").mm, 4.5);
  const sums = seriesSums(P25, [{ x: 0, y: 0, s: 0 }, { x: 0, y: 60, s: 0 }, { x: 0, y: 0, s: 1 }], 9.65);
  assert.deepEqual(sums.map((x) => [x.s, x.count, x.rings]), [[0, 2, 18], [1, 1, 10]]);
  const heat = heatGrid([{ x: 1, y: 1 }, { x: 2, y: 3 }, { x: -1, y: 1 }], 5);
  assert.equal(heat.max, 2);
  assert.equal(heat.cells.length, 2);
});

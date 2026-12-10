// Stage 4: hit detection measured against synthetic targets with known hits (tests/synth.mjs):
// frontal and perspective photos, shadow, noise, holes in the black and on ring lines, overlapping holes,
// a reference photo of the empty target, and a bad photo that has to be flagged as unsure.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectHits } from "../js/model/detect.js";
import { renderTarget, photograph, rectify, match } from "./synth.mjs";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "targets");
const load = (id) => JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), "utf8"));
const P25 = load("issf-25m-precision");
const AR = load("issf-10m-air-rifle");
const G = 9.65;
// 10 hits: inner ten, in the black, on the black edge (100 mm), on a ring line (r 125), on white paper
// (not on the axes: the printed ring numbers sit there and are masked)
const HITS = [{ x: 3, y: -4 }, { x: -30, y: 22 }, { x: 55, y: -10 }, { x: 70.7, y: 70.7 }, { x: -88, y: -60 }, { x: 88.4, y: -88.4 },
  { x: 140, y: 120 }, { x: -170, y: 40 }, { x: 20, y: -190 }, { x: -60, y: -140 }];
const report = (name, m, res) => console.log(`# ${name}: recall ${m.recall.toFixed(2)} precision ${m.precision.toFixed(2)} error ${m.meanErr.toFixed(2)} mm, unsure ${res.unsure} ${res.reasons.join(",")}`);

test("frontal photo with noise: every hit found, also in the black, on the black edge and on a ring line", () => {
  const { img, fr } = renderTarget(P25, HITS, G, { half: 260, size: 800, noise: 0.02 });
  const res = detectHits(img, fr, P25, G, { expected: HITS.length });
  const m = match(res.hits, HITS, G);
  report("frontal", m, res);
  assert.ok(m.recall >= 0.9 && m.precision >= 0.9, JSON.stringify(m));
  assert.ok(m.meanErr < G / 4);
});

test("oblique photo with a shadow: rectified with the four corners, hits found within a quarter gauge", () => {
  const src = renderTarget(P25, HITS, G, { half: 260, size: 1040, noise: 0.015, shadow: 0.4, seed: 3 });
  const corners = [{ x: 160, y: 90 }, { x: 1010, y: 40 }, { x: 1060, y: 900 }, { x: 110, y: 820 }];
  const { photo, H } = photograph(src.img, src.fr, corners, 1200, 960);
  const { img, fr } = rectify(photo, 1200, 960, H, 260, 800);
  const res = detectHits(img, fr, P25, G, { expected: HITS.length });
  const m = match(res.hits, HITS, G);
  report("oblique+shadow", m, res);
  assert.ok(m.recall >= 0.9 && m.precision >= 0.9, JSON.stringify(m));
  assert.ok(m.meanErr < G / 4);
});

test("two overlapping holes are split into two hits", () => {
  const pair = [{ x: -150, y: 30 }, { x: -150 + 0.6 * G, y: 30 }, { x: 40, y: 40 }];
  const { img, fr } = renderTarget(P25, pair, G, { half: 260, size: 800, noise: 0.015, seed: 5 });
  const res = detectHits(img, fr, P25, G);
  const m = match(res.hits, pair, G * 0.6);
  report("overlap", m, res);
  assert.equal(res.hits.length, 3);
  assert.ok(m.recall === 1, JSON.stringify(m));
});

test("air rifle target (small, 4.5 mm gauge) with a reference photo of the empty target", () => {
  const hits = [{ x: 0.5, y: 0.3 }, { x: -6, y: 4 }, { x: 9, y: -11 }, { x: -17, y: -12 }, { x: 19, y: 10 }];
  const shot = renderTarget(AR, hits, 4.5, { half: 26, size: 520, noise: 0.02, shadow: 0.3, seed: 11 });
  const empty = renderTarget(AR, [], 4.5, { half: 26, size: 520, noise: 0.02, shadow: 0.3, seed: 12 });
  const plain = detectHits(shot.img, shot.fr, AR, 4.5, { expected: 5 });
  const withRef = detectHits(shot.img, shot.fr, AR, 4.5, { reference: empty.img, expected: 5 });
  const m1 = match(plain.hits, hits, 4.5 / 2), m2 = match(withRef.hits, hits, 4.5 / 2);
  report("air rifle", m1, plain); report("air rifle + reference", m2, withRef);
  assert.ok(m1.recall >= 0.8 && m2.recall >= 0.8, JSON.stringify([m1, m2]));
  assert.ok(m2.precision >= 0.8);
});

test("a bad photo (holes barely visible, heavy noise) is flagged as unsure instead of guessed", () => {
  const { img, fr } = renderTarget(P25, HITS, G, { half: 260, size: 800, noise: 0.09, holeWhite: 0.8, holeBlack: 0.16, seed: 9 });
  const res = detectHits(img, fr, P25, G, { expected: HITS.length });
  report("bad photo", match(res.hits, HITS, G), res);
  assert.equal(res.unsure, true);
});

test("the shot count is compared: fewer holes than shots fired → unsure with reason count", () => {
  const { img, fr } = renderTarget(P25, HITS.slice(0, 5), G, { half: 260, size: 800, noise: 0.015 });
  const res = detectHits(img, fr, P25, G, { expected: 10 });
  assert.ok(res.reasons.includes("count"));
});

test("printed ring numbers are not suggested, white holes on paper (white backing) are found", () => {
  const { img, fr } = renderTarget(P25, HITS, G, { half: 260, size: 800, noise: 0.015, digits: true, holeWhite: 0.98, seed: 4 });
  const res = detectHits(img, fr, P25, G);
  const m = match(res.hits, HITS, G);
  report("digits + white backing", m, res);
  assert.ok(m.recall >= 0.9 && m.precision >= 0.9, JSON.stringify(m));
});

test("BDS target with a black ring and paper inside: holes in both paper zones and in the black", async () => {
  const BDS = JSON.parse(fs.readFileSync(path.join(DIR, "bds-25m-precision.json"), "utf8"));
  const hits = [{ x: 2, y: 3 }, { x: -20, y: -30 }, { x: 60, y: 20 }, { x: -70, y: 50 }, { x: 130, y: -40 }, { x: -45, y: 15 }];
  const { img, fr } = renderTarget(BDS, hits, 11.5, { half: 260, size: 800, noise: 0.015, digits: true, holeWhite: 0.98, holeBlack: 0.98, seed: 8 });
  const res = detectHits(img, fr, BDS, 11.5);
  const m = match(res.hits, hits, 11.5);
  report("bds black ring", m, res);
  assert.ok(m.recall >= 0.9 && m.precision >= 0.9, JSON.stringify(m));
});

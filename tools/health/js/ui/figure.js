// Exercise figures: a male line-art character (short hair, T-shirt, shorts, shoes) drawn from a pose.
// Pose = joint angles (forward kinematics) or a target for hand/foot (two-bone inverse kinematics), so a
// new exercise is a few numbers in coach/exercises.js. Side view faces right; front view mirrors the limbs.
// Angles in degrees: 0 = straight down, 90 = forward (right), 180 = up, -90 = back (left).
// One pose panel is 120 × 150 units, floor at y = 145. Colors come from hl.css (tokens only).
import { svgEl } from "./dom.js";
import { limb, f } from "./geom.js";

const LEN = { torso: 34, upper: 20, fore: 18, thigh: 26, shin: 25, foot: 10, head: 15 };
export const FLOOR = 145;

const dir = (a) => [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
const add = (p, a, l) => { const [dx, dy] = dir(a); return [p[0] + dx * l, p[1] + dy * l]; };
const angleOf = (from, to) => (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI;

/** Two-bone IK: joint between `root` and `target`; bend +1 puts it on the right of root→target, -1 on the left. */
export function solve(root, target, l1, l2, bend = 1) {
  const dx = target[0] - root[0], dy = target[1] - root[1];
  const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / (Math.hypot(dx, dy) || 1), uy = dy / (Math.hypot(dx, dy) || 1);
  const mid = [root[0] + ux * a, root[1] + uy * a];
  const joint = [mid[0] - uy * hgt * bend, mid[1] + ux * hgt * bend];
  const end = [root[0] + ux * d, root[1] + uy * d];
  return [joint, end];
}

/** Joint positions of an arm/leg from angles [a1, a2(, foot)] or { to: [x, y], bend, foot }. */
function chain(root, spec, l1, l2, mirror) {
  const m = (a) => (mirror ? -a : a);
  if (Array.isArray(spec)) {
    const j = add(root, m(spec[0]), l1);
    const e = add(j, m(spec[1]), l2);
    return { j, e, foot: spec[2] != null ? m(spec[2]) : null };
  }
  const [j, e] = solve(root, spec.to, l1, l2, spec.bend ?? 1);
  return { j, e, foot: spec.foot != null ? m(spec.foot) : null };
}

/** Skeleton of a pose: { view, hip, torso, head, arm, arm2, leg, leg2 }. */
export function skeleton(pose) {
  const front = pose.view === "front";
  const hip = pose.hip;
  const torso = pose.torso ?? 180;
  const shoulderC = add(hip, torso, LEN.torso);
  const headC = add(shoulderC, pose.head ?? torso, LEN.head);
  const sh = front ? [[shoulderC[0] + 14, shoulderC[1]], [shoulderC[0] - 14, shoulderC[1]]] : [shoulderC, shoulderC];
  const hp = front ? [[hip[0] + 7, hip[1]], [hip[0] - 7, hip[1]]] : [hip, hip];
  const legSpec = pose.leg ?? [0, 0, front ? 20 : 90];
  const armSpec = pose.arm ?? [2, 2];
  // Front view: the second side is a mirror image (targets mirrored at the body's centre line).
  const mirrorSpec = (spec, cx) => (Array.isArray(spec) ? spec : { ...spec, to: [2 * cx - spec.to[0], spec.to[1]], bend: -(spec.bend ?? 1), foot: spec.foot != null ? -spec.foot : null });
  const arms = [chain(sh[0], armSpec, LEN.upper, LEN.fore, false), chain(sh[1], front ? mirrorSpec(pose.arm2 ?? armSpec, shoulderC[0]) : (pose.arm2 ?? armSpec), LEN.upper, LEN.fore, front && Array.isArray(pose.arm2 ?? armSpec))];
  const legs = [chain(hp[0], legSpec, LEN.thigh, LEN.shin, false), chain(hp[1], front ? mirrorSpec(pose.leg2 ?? legSpec, hip[0]) : (pose.leg2 ?? legSpec), LEN.thigh, LEN.shin, front && Array.isArray(pose.leg2 ?? legSpec))];
  for (const l of legs) l.toe = add(l.e, l.foot ?? (front ? 0 : 90), front ? 6 : LEN.foot);
  return { front, hip, hp, torso, shoulderC, sh, headC, arms, legs };
}

const path = (d, cls) => svgEl("path", { d, class: cls });
const circle = (c, r, cls) => svgEl("circle", { cx: f(c[0]), cy: f(c[1]), r, class: cls });

function drawLeg(g, hipP, l, far) {
  const k = far ? " hl-fx-far" : "";
  g.append(path(limb(...hipP, 15, ...l.j, 11), `hl-fx-skin${k}`));
  g.append(path(limb(...l.j, 11, ...l.e, 7.5, 1.18), `hl-fx-skin${k}`));
  g.append(path(limb(...l.e, 8, ...l.toe, 6.5, 1), `hl-fx-shoe${k}`));
}
function drawShorts(g, hipP, l, far) {
  const a = angleOf(hipP, l.j);
  g.append(path(limb(...hipP, 17, ...add(hipP, a, 13), 15.5, 1), `hl-fx-cloth${far ? " hl-fx-far" : ""}`));
}
function drawArm(g, shP, a, far) {
  const k = far ? " hl-fx-far" : "";
  const ua = angleOf(shP, a.j);
  g.append(path(limb(...shP, 10.5, ...a.j, 8.5), `hl-fx-skin${k}`));
  g.append(path(limb(...a.j, 8.5, ...a.e, 6.5), `hl-fx-skin${k}`));
  g.append(circle(a.e, 4, `hl-fx-skin${k}`));
  g.append(path(limb(...shP, 12, ...add(shP, ua, 8), 11, 1), `hl-fx-cloth${k}`));   // sleeve
}
function drawTorso(g, s) {
  if (s.front) g.append(path(limb(...s.hip, 24, ...s.shoulderC, 34, 1.04), "hl-fx-cloth"));
  else g.append(path(limb(...s.hip, 19, ...s.shoulderC, 24, 1.08), "hl-fx-cloth"));
}
function drawHead(g, s) {
  const neckEnd = add(s.shoulderC, s.torso, 8);
  g.append(path(limb(...s.shoulderC, 8, ...neckEnd, 7.5, 1), "hl-fx-skin"));
  const up = angleOf(s.shoulderC, s.headC);
  // Short hair: a dark circle, the face circle shifted towards the chin (and forward in side view) on top.
  const fwd = s.front ? [0, 0] : dir(up - 90);
  const down = dir(up + 180);
  g.append(circle([s.headC[0] - fwd[0] * 0.8, s.headC[1] - fwd[1] * 0.8 - (s.front ? 0.6 : 0)], 9.4, "hl-fx-hair"));
  g.append(circle([s.headC[0] + down[0] * 2.2 + fwd[0] * 1.8, s.headC[1] + down[1] * 2.2 + fwd[1] * 1.8], 8.4, "hl-fx-skin"));
}

/** One pose as an <g>, translated by dx. */
export function drawPose(pose, dx = 0) {
  const s = skeleton(pose);
  const g = svgEl("g", { transform: `translate(${dx} 0)` });
  if (s.front) {
    drawLeg(g, s.hp[0], s.legs[0]); drawLeg(g, s.hp[1], s.legs[1]);
    drawShorts(g, s.hp[0], s.legs[0]); drawShorts(g, s.hp[1], s.legs[1]);
    drawArm(g, s.sh[0], s.arms[0]); drawArm(g, s.sh[1], s.arms[1]);
    drawTorso(g, s);
    drawHead(g, s);
  } else {
    drawArm(g, s.sh[1], s.arms[1], true);
    drawLeg(g, s.hp[1], s.legs[1], true);
    drawShorts(g, s.hp[1], s.legs[1], true);
    drawLeg(g, s.hp[0], s.legs[0]);
    drawTorso(g, s);
    drawShorts(g, s.hp[0], s.legs[0]);
    drawHead(g, s);
    drawArm(g, s.sh[0], s.arms[0]);
  }
  return { g, s };
}

// ── props ──────────────────────────────────────────────────────────────────
const rect = (x, y, w, hgt, rx, cls) => svgEl("rect", { x: f(x), y: f(y), width: f(w), height: f(hgt), rx, class: cls });
export const PROPS = {
  dumbbell(g, [x, y], vertical) {
    const d = svgEl("g", { transform: `translate(${f(x)} ${f(y)})${vertical ? " rotate(90)" : ""}` });
    d.append(rect(-7, -1.4, 14, 2.8, 1, "hl-fx-metal"), rect(-9.5, -5, 4, 10, 1.5, "hl-fx-metal"), rect(5.5, -5, 4, 10, 1.5, "hl-fx-metal"));
    g.append(d);
  },
  plate(g, [x, y]) { g.append(circle([x, y], 10, "hl-fx-metal"), circle([x, y], 2.5, "hl-fx-hole")); },   // barbell seen end-on
  barbellFront(g, [x1, y], [x2]) {
    g.append(rect(Math.min(x1, x2) - 16, y - 1.5, Math.abs(x2 - x1) + 32, 3, 1.5, "hl-fx-metal"),
      rect(Math.min(x1, x2) - 20, y - 9, 5, 18, 1.5, "hl-fx-metal"), rect(Math.max(x1, x2) + 15, y - 9, 5, 18, 1.5, "hl-fx-metal"));
  },
  bar(g, y) { g.append(rect(18, y - 2, 84, 4, 2, "hl-fx-metal")); },
  bench(g, x, y, w) { g.append(rect(x, y, w, 6, 3, "hl-fx-pad"), rect(x + 6, y + 6, 3, FLOOR - y - 6, 1, "hl-fx-metal"), rect(x + w - 9, y + 6, 3, FLOOR - y - 6, 1, "hl-fx-metal")); },
  incline(g) { g.append(path(limb(48, 124, 7, 12, 88, 7, 1), "hl-fx-pad"), rect(30, 122, 40, 6, 3, "hl-fx-pad"), rect(46, 128, 3, FLOOR - 128, 1, "hl-fx-metal")); },
  seat(g) { g.append(rect(40, 124, 32, 6, 3, "hl-fx-pad"), rect(54, 130, 3, FLOOR - 130, 1, "hl-fx-metal"), rect(76, 98, 14, 7, 3.5, "hl-fx-pad")); },
  cable(g, from, to) {
    g.append(svgEl("line", { x1: f(from[0]), y1: f(from[1]), x2: f(to[0]), y2: f(to[1]), class: "hl-fx-cable" }), circle(to, 3.5, "hl-fx-metal"));
  },
  handle(g, [x, y]) { g.append(rect(x - 7, y - 1.5, 14, 3, 1.5, "hl-fx-metal")); },
  post(g, x) { g.append(rect(x - 2, 10, 4, FLOOR - 10, 1.5, "hl-fx-metal")); },
  step(g) { g.append(rect(50, FLOOR - 5, 34, 5, 1.5, "hl-fx-pad")); },
};

/**
 * Start and end pose side by side (or one pose for holds) with their props.
 * ex: { poses: [pose, pose?], props(g, skeleton, i) }.
 */
export function exerciseFigure(ex, label) {
  const n = ex.poses.length;
  // Always two panels wide, so a single pose (a hold) keeps the same size and sits in the middle.
  const svg = svgEl("svg", { viewBox: `0 0 240 150`, class: "hl-fx", role: "img", "aria-label": label });
  ex.poses.forEach((pose, i) => {
    const panel = svgEl("g", { transform: `translate(${n === 1 ? 60 : i * 120} 0)` });
    if (!ex.noFloor) panel.append(svgEl("line", { x1: 4, y1: FLOOR + 0.5, x2: 116, y2: FLOOR + 0.5, class: "hl-fx-floor" }));
    const under = svgEl("g"), over = svgEl("g");
    const { g, s } = drawPose(pose);
    ex.props?.(under, s, i, over);
    panel.append(under, g, over);
    svg.append(panel);
  });
  return svg;
}

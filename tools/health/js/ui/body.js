// Body silhouette (front and back) drawn from tapered limbs and muscle plates; each muscle zone is filled by its heat level
// (data-level 0..4, colors in hl.css: neutral surface → accent orange; never red, red is for alerts only).
import { h, svgEl } from "./dom.js";
import { t } from "../i18n.js";
import { ZONE_LABEL } from "../data/muscles.js";

export const LEVEL_LABEL = ["Not Trained", "Light", "Moderate", "High", "Very High"];

// One figure is 160 × 400 units, centred at x = 80, drawn from the left half and mirrored. Proportions are
// deliberately neutral (moderate shoulders and hips, flat chest plates, no face or hair).
// Shapes: [path d, zone | null, extra class]. Base parts (zone null) form the silhouette, zones lie on top.
const f = (n) => Math.round(n * 10) / 10;

/** Tapered limb from (x1,y1) width w1 to (x2,y2) width w2 with slightly convex sides and round ends. */
function limb(x1, y1, w1, x2, y2, w2, bulge = 1.12) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const a1 = [x1 + nx * w1 / 2, y1 + ny * w1 / 2], b1 = [x1 - nx * w1 / 2, y1 - ny * w1 / 2];
  const a2 = [x2 + nx * w2 / 2, y2 + ny * w2 / 2], b2 = [x2 - nx * w2 / 2, y2 - ny * w2 / 2];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, mw = ((w1 + w2) / 4) * bulge;
  return `M${f(a1[0])} ${f(a1[1])}Q${f(mx + nx * mw)} ${f(my + ny * mw)} ${f(a2[0])} ${f(a2[1])}`
    + `A${f(w2 / 2)} ${f(w2 / 2)} 0 0 0 ${f(b2[0])} ${f(b2[1])}`
    + `Q${f(mx - nx * mw)} ${f(my - ny * mw)} ${f(b1[0])} ${f(b1[1])}`
    + `A${f(w1 / 2)} ${f(w1 / 2)} 0 0 0 ${f(a1[0])} ${f(a1[1])}Z`;
}
const oval = (cx, cy, rx, ry) => `M${f(cx - rx)} ${cy}A${rx} ${ry} 0 1 0 ${f(cx + rx)} ${cy}A${rx} ${ry} 0 1 0 ${f(cx - rx)} ${cy}Z`;
/** Mirror an absolute path (M/L/Q/C/A/Z) at x = 80. Arcs: flip the sweep flag. */
function mirrorPath(d) {
  return d.replace(/([MLQCA])([^MLQCAZ]*)/g, (_, cmd, args) => {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (cmd === "A") { for (let i = 0; i < n.length; i += 7) { n[i + 4] = 1 - n[i + 4]; n[i + 5] = f(160 - n[i + 5]); } }
    else for (let i = 0; i < n.length; i += 2) n[i] = f(160 - n[i]);
    return cmd + n.join(" ");
  });
}
const both = (d, zone, cls) => [[d, zone, cls], [mirrorPath(d), zone, cls]];

const HEAD = "M80 8C91 8 97 17 97 29C97 41 90 49 80 49C70 49 63 41 63 29C63 17 69 8 80 8Z";
const TORSO_L = "M80 57C70 57 59 59 51 65C45 70 46 82 51 92C55 106 59 128 61 148C61 162 57 174 56 188C58 196 68 200 80 200Z";
const BASE = [
  [HEAD, null], [limb(80, 44, 17, 80, 62, 20, 1), null],
  ...both(TORSO_L, null),
  ...both(limb(49, 70, 20, 39, 138, 14), null),        // upper arm
  ...both(limb(39, 138, 14, 29, 198, 9), null),        // forearm
  ...both(limb(28, 200, 10, 25, 220, 9, 1.3), null),   // hand
  ...both(limb(67, 186, 28, 70, 294, 17), null),       // thigh
  ...both(limb(70, 294, 17, 71, 376, 10), null),       // lower leg
  ...both(limb(70, 378, 11, 64, 390, 10, 1), null),    // foot
];
const DELTOID = limb(54, 67, 19, 45, 94, 13, 1.25);
const FOREARM = limb(38, 142, 13, 31, 188, 8, 1.2);
const FRONT = [
  ...BASE,
  ...both(DELTOID, "shoulders"),
  ...both("M79 70C71 67 61 68 56 74C53 82 55 94 62 99C69 103 75 102 79 99Z", "chest"),
  ["M67 106Q80 102 93 106L92 128Q93 148 90 168Q80 175 70 168Q67 148 68 128Z", "core"],
  ...both("M62 110Q65 112 66 116L67 160Q64 166 61 162Q61 136 60 118Z", "core"),   // obliques
  ...both(limb(45, 97, 14, 39, 134, 11, 1.3), "biceps"),
  ...both(FOREARM, "forearms"),
  ...both(limb(67, 196, 22, 71, 280, 14, 1.25), "quads"),
  ...both(limb(70, 304, 12, 71, 362, 8, 1.2), "calves"),
];
const BACK = [
  ...BASE,
  ...both(DELTOID, "shoulders"),
  ...both("M80 60C72 60 63 62 57 68C56 80 58 96 62 110C67 122 73 130 79 133Z", "upperBack"),
  ["M68 136Q80 141 92 136L91 170Q80 177 69 170Z", "lowerBack"],
  ...both(limb(45, 97, 14, 39, 134, 11, 1.3), "triceps"),
  ...both(FOREARM, "forearms"),
  ...both(oval(68, 202, 13, 16), "glutes"),
  ...both(limb(67, 222, 20, 70, 284, 14, 1.2), "hamstrings"),
  ...both(limb(70, 300, 17, 71, 362, 9, 1.3), "calves"),
];
// Fine lines that read as anatomy (not interactive).
const FRONT_LINES = ["M70 125H90M70 145H90M80 106V168", "M73 288Q71 292 73 296M87 288Q89 292 87 296"];
const BACK_LINES = ["M80 62V172", "M80 188V214"];

function figure(shapes, lines, heat, dx, onZone) {
  const g = svgEl("g", { transform: `translate(${dx} 0)` });
  // The silhouette twice: a stroked layer for the outline, then the fill on top, so the parts merge without seams.
  const base = shapes.filter(([, zone]) => !zone);
  for (const cls of ["hl-bodyoutline", "hl-bodybase"]) for (const [d] of base) g.append(svgEl("path", { d, class: cls }));
  for (const [d, zone] of shapes) {
    if (!zone) continue;
    const n = svgEl("path", { d });
    const level = heat.zones[zone]?.level ?? 0;
    n.setAttribute("class", "hl-zone");
    n.setAttribute("data-zone", zone);
    n.setAttribute("data-level", String(level));
    const title = svgEl("title");
    title.textContent = `${t(ZONE_LABEL[zone])}: ${t(LEVEL_LABEL[level])}`;
    n.append(title);
    n.addEventListener("pointerenter", () => onZone(zone));
    n.addEventListener("pointerleave", () => onZone(null));
    g.append(n);
  }
  for (const d of lines) g.append(svgEl("path", { d, class: "hl-bodyline" }));
  return g;
}

/** The two figures; onZone(zone|null) highlights the zone in the list next to it. */
export function bodyMap(heat, { onZone = () => {} } = {}) {
  const svg = svgEl("svg", { viewBox: "0 0 360 400", class: "hl-body", role: "img", "aria-label": t("Trained muscle zones, front and back") });
  svg.append(figure(FRONT, FRONT_LINES, heat, 0, onZone), figure(BACK, BACK_LINES, heat, 200, onZone));
  return h("figure", { class: "hl-bodyfig" }, svg,
    h("figcaption", { class: "hl-bodycap" }, h("span", { text: t("Front View") }), h("span", { text: t("Back View") })));
}

export function legend() {
  return h("ul", { class: "hl-legend", "aria-label": t("Legend") },
    LEVEL_LABEL.map((l, i) => h("li", {}, h("i", { dataset: { level: String(i) } }), t(l))));
}

// Body silhouette (front and back) drawn from tapered limbs and muscle plates; each muscle zone is filled by its heat level
// (data-level 0..4, colors in hl.css: neutral surface → accent orange; never red, red is for alerts only).
import { h, svgEl } from "./dom.js";
import { t } from "../i18n.js";
import { ZONE_LABEL } from "../data/muscles.js";
import { limb, oval, mirrorPath } from "./geom.js";

export const LEVEL_LABEL = ["Not Trained", "Light", "Moderate", "High", "Very High"];

// One figure is 160 × 400 units, centred at x = 80, drawn from the left half and mirrored. Proportions are
// deliberately neutral (moderate shoulders and hips, flat chest plates, no face or hair).
// Shapes: [path d, zone | null, extra class]. Base parts (zone null) form the silhouette, zones lie on top.
const both = (d, zone, cls) => [[d, zone, cls], [mirrorPath(d), zone, cls]];

const HEAD = "M80 8C91 8 97 17 97 29C97 41 90 49 80 49C70 49 63 41 63 29C63 17 69 8 80 8Z";
const TORSO_L = "M80 56C69 56 56 58 47 64C40 70 41 84 46 94C50 108 54 128 56 148C56 162 52 174 51 188C53 197 66 201 80 201Z";
const BASE = [
  [HEAD, null], [limb(80, 44, 20, 80, 62, 24, 1), null],
  ...both(TORSO_L, null),
  ...both(limb(45, 70, 24, 34, 138, 18), null),        // upper arm
  ...both(limb(34, 138, 18, 24, 198, 12), null),        // forearm
  ...both(limb(23, 200, 13, 20, 220, 11, 1.3), null),   // hand
  ...both(limb(64, 186, 34, 68, 294, 21), null),       // thigh
  ...both(limb(68, 294, 21, 69, 376, 12), null),       // lower leg
  ...both(limb(68, 378, 13, 62, 390, 12, 1), null),    // foot
];
const DELTOID = limb(51, 67, 23, 41, 94, 16, 1.25);
const FOREARM = limb(33, 142, 16, 26, 188, 10, 1.2);
const FRONT = [
  ...BASE,
  ...both(DELTOID, "shoulders"),
  ...both("M79 70C70 67 58 68 52 74C49 83 52 95 60 100C68 104 75 103 79 100Z", "chest"),
  ["M66 107Q80 103 94 107L93 128Q94 148 91 168Q80 176 69 168Q66 148 67 128Z", "core"],
  ...both("M59 110Q62 112 63 116L64 160Q61 166 58 162Q58 136 57 118Z", "core"),   // obliques
  ...both(limb(41, 98, 17, 34, 134, 13, 1.3), "biceps"),
  ...both(FOREARM, "forearms"),
  ...both(limb(64, 196, 27, 69, 280, 17, 1.25), "quads"),
  ...both(limb(68, 304, 15, 69, 362, 9, 1.2), "calves"),
];
const BACK = [
  ...BASE,
  ...both(DELTOID, "shoulders"),
  ...both("M80 60C71 60 60 62 53 68C52 80 54 96 58 110C64 122 72 130 79 133Z", "upperBack"),
  ["M65 136Q80 141 95 136L93 170Q80 177 67 170Z", "lowerBack"],
  ...both(limb(41, 98, 17, 34, 134, 13, 1.3), "triceps"),
  ...both(FOREARM, "forearms"),
  ...both(oval(66, 202, 15, 17), "glutes"),
  ...both(limb(64, 222, 25, 68, 284, 17, 1.2), "hamstrings"),
  ...both(limb(68, 300, 21, 69, 362, 11, 1.3), "calves"),
];
// Fine lines that read as anatomy (not interactive).
const FRONT_LINES = ["M70 125H90M70 145H90M80 106V168"];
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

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
// Left half of the trunk: trapezius slope, rounded deltoid cap (the widest point), armpit, ribcage, waist, hip.
const TORSO_L = "M80 55C74 55 66 56 58 59C47 60 37 65 32.5 76C30 84 30 92 32 100L46 102C48 112 52 132 55 150C55 163 51 177 50 190C52 198 66 202 80 202Z";
const BASE = [
  [HEAD, null], [limb(80, 44, 20, 80, 62, 24, 1), null],
  ...both(TORSO_L, null),
  ...both(limb(40, 98, 19, 33, 140, 16), null),        // upper arm (starts under the deltoid)
  ...both(limb(33, 140, 16, 24, 198, 11), null),        // forearm
  ...both(limb(23.5, 200, 12, 20, 220, 10.5, 1.3), null), // hand
  ...both(limb(64, 186, 34, 68, 294, 21), null),       // thigh
  ...both(limb(68, 294, 21, 69, 376, 12), null),       // lower leg
  ...both(limb(68, 378, 13, 62, 390, 12, 1), null),    // foot
];
// Deltoid: from the collarbone over the shoulder cap to a point on the outside of the upper arm; inside the outline.
const DELTOID = "M57 62C46.5 63 39 67 35.5 76C33 83 33 92 34 100C34.5 106 36 111 38 113C42 110 45 102 47 92C48.5 80 51.5 69 57 62Z";
const FOREARM = limb(32.5, 144, 14.5, 26, 188, 9, 1.2);
const FRONT = [
  ...BASE,
  ...both("M79 68C70 65.5 61 66.5 55 70.5C50.5 76 49.5 86 52 94C58 100.5 70 103 79 100Z", "chest"),
  ["M66 107Q80 103 94 107L93 128Q94 148 91 168Q80 176 69 168Q66 148 67 128Z", "core"],
  ...both("M57 110Q61 112 62.5 116L63.5 160Q61 166 58.5 162Q58 136 56 118Z", "core"),   // obliques
  ...both(limb(41, 104, 15, 35, 136, 11.5, 1.3), "biceps"),
  ...both(FOREARM, "forearms"),
  ...both(DELTOID, "shoulders"),
  ...both(limb(64, 196, 27, 69, 280, 17, 1.25), "quads"),
  ...both(limb(67, 306, 13, 68.5, 360, 8, 1.2), "calves"),
];
const BACK = [
  ...BASE,
  // trapezius and latissimus as one plate: from the neck over the shoulder blade, wide under the armpit, to mid back
  ...both("M80 58C74 58 66 59 59.5 62C54 66 50.5 74 49.5 86C49 100 50.5 114 54.5 126C61 136 70 142 79 146Z", "upperBack"),
  ["M65.5 150Q80 154 94.5 150L93 178Q80 184 67 178Z", "lowerBack"],
  ...both(limb(40.5, 104, 16, 35, 137, 12, 1.3), "triceps"),
  ...both(FOREARM, "forearms"),
  ...both(DELTOID, "shoulders"),
  ...both(oval(66, 204, 14.5, 18), "glutes"),
  ...both(limb(64, 226, 24, 68, 286, 16, 1.2), "hamstrings"),
  ...both(limb(68, 300, 21, 69, 362, 11, 1.3), "calves"),
];
// Fine lines that read as anatomy (not interactive).
const FRONT_LINES = ["M70 125H90M70 145H90M80 106V168"];
// spine, shoulder blades, gluteal cleft
const SCAPULA = "M58 76Q66 90 63 108";
const BACK_LINES = ["M80 60V180", "M80 190V218", SCAPULA, mirrorPath(SCAPULA)];

function figure(shapes, lines, heat, dx, onZone, onPick) {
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
    n.addEventListener("click", () => onPick(zone));
    g.append(n);
  }
  for (const d of lines) g.append(svgEl("path", { d, class: "hl-bodyline" }));
  return g;
}

/**
 * The two figures; onZone(zone|null) highlights the zone in the list next to it on hover, onPick(zone) fires on a
 * click (keyboard users pick through the zone list). The returned figure has select(zone|null) to mark a zone.
 */
export function bodyMap(heat, { onZone = () => {}, onPick = () => {}, selected = null } = {}) {
  const svg = svgEl("svg", { viewBox: "0 0 360 400", class: "hl-body", role: "img", "aria-label": t("Trained muscle zones, front and back") });
  svg.append(figure(FRONT, FRONT_LINES, heat, 0, onZone, onPick), figure(BACK, BACK_LINES, heat, 200, onZone, onPick));
  const fig = h("figure", { class: "hl-bodyfig" }, svg,
    h("figcaption", { class: "hl-bodycap" }, h("span", { text: t("Front View") }), h("span", { text: t("Back View") })));
  fig.select = (zone) => {
    svg.toggleAttribute("data-picked", !!zone);
    for (const n of svg.querySelectorAll(".hl-zone")) n.toggleAttribute("data-sel", n.getAttribute("data-zone") === zone);
  };
  fig.select(selected);
  return fig;
}

export function legend() {
  return h("ul", { class: "hl-legend", "aria-label": t("Legend") },
    LEVEL_LABEL.map((l, i) => h("li", {}, h("i", { dataset: { level: String(i) } }), t(l))));
}

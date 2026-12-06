// Body silhouette (front and back) built from rounded shapes; each muscle zone is filled by its heat level
// (data-level 0..4, colors in hl.css: neutral surface → accent orange; never red, red is for alerts only).
import { h, svgEl } from "./dom.js";
import { t } from "../i18n.js";
import { ZONE_LABEL } from "../data/muscles.js";

export const LEVEL_LABEL = ["Not Trained", "Light", "Moderate", "High", "Very High"];

// [shape, attrs, zone | null]. One figure is 160 × 400 units, centred at x = 80.
const r = (x, y, w, hgt, rx) => ["rect", { x, y, width: w, height: hgt, rx }];
const e = (cx, cy, rx, ry) => ["ellipse", { cx, cy, rx, ry }];
const mirror = ([tag, a]) => [tag, tag === "rect" ? { ...a, x: 160 - a.x - a.width } : { ...a, cx: 160 - a.cx }];
const pair = (shape, zone) => [[...shape, zone], [...mirror(shape), zone]];

const SHARED = [
  [...e(80, 30, 19, 22), null],                       // head
  [...r(72, 48, 16, 14, 6), null],                    // neck
  ...pair([...e(22, 214, 7, 9)], null),               // hands
  ...pair([...e(57, 390, 12, 6)], null),              // feet
];
const FRONT = [
  ...SHARED,
  ...pair(e(40, 76, 15, 13), "shoulders"),
  ...pair(r(52, 64, 27, 42, 10), "chest"),
  [...r(54, 110, 52, 68, 12), "core"],
  ...pair(r(20, 90, 18, 56, 9), "biceps"),
  ...pair(r(14, 150, 17, 56, 8), "forearms"),
  [...r(54, 182, 52, 24, 10), null],                  // hips
  ...pair(r(52, 210, 26, 92, 12), "quads"),
  ...pair(r(55, 308, 21, 76, 10), "calves"),
];
const BACK = [
  ...SHARED,
  ...pair(e(40, 76, 15, 13), "shoulders"),
  ["path", { d: "M52 66 Q80 58 108 66 L106 124 Q80 132 54 124 Z" }, "upperBack"],
  [...r(58, 130, 44, 48, 12), "lowerBack"],
  ...pair(r(20, 90, 18, 56, 9), "triceps"),
  ...pair(r(14, 150, 17, 56, 8), "forearms"),
  ...pair(r(53, 182, 26, 40, 13), "glutes"),
  ...pair(r(52, 226, 26, 76, 12), "hamstrings"),
  ...pair(r(55, 308, 21, 76, 10), "calves"),
];

function figure(shapes, heat, dx, onZone) {
  const g = svgEl("g", { transform: `translate(${dx} 0)` });
  for (const [tag, attrs, zone] of shapes) {
    const n = svgEl(tag, attrs);
    if (!zone) { n.setAttribute("class", "hl-bodybase"); g.append(n); continue; }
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
  return g;
}

/** The two figures; onZone(zone|null) highlights the zone in the list next to it. */
export function bodyMap(heat, { onZone = () => {} } = {}) {
  const svg = svgEl("svg", { viewBox: "0 0 360 400", class: "hl-body", role: "img", "aria-label": t("Trained muscle zones, front and back") });
  svg.append(figure(FRONT, heat, 0, onZone), figure(BACK, heat, 200, onZone));
  return h("figure", { class: "hl-bodyfig" }, svg,
    h("figcaption", { class: "hl-bodycap" }, h("span", { text: t("Front View") }), h("span", { text: t("Back View") })));
}

export function legend() {
  return h("ul", { class: "hl-legend", "aria-label": t("Legend") },
    LEVEL_LABEL.map((l, i) => h("li", {}, h("i", { dataset: { level: String(i) } }), t(l))));
}

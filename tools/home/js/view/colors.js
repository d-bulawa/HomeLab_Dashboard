// Colours for the 3D and 2D plan, read from the design tokens at runtime (tools/design/tokens.css), so the
// model follows light/dark mode and a token change. Room tints are the chart colours mixed into the floor.

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** "#rgb", "#rrggbb" or "#rrggbbaa" → [r, g, b] (0–255); alpha is ignored. */
export function parseHex(s) {
  const m = String(s).trim().match(/^#([0-9a-f]{3,8})$/i);
  if (!m) return [128, 128, 128];
  let h = m[1];
  if (h.length <= 4) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
export const toHex = (rgb) => "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => toHex(parseHex(a).map((v, i) => v + (parseHex(b)[i] - v) * t));

export function palette() {
  const floor = css("--plan-floor") || "#f4f4f7"; // lint-ok fallback only when tokens.css is missing
  const dark = document.documentElement.dataset.theme === "dark";
  return {
    ground: css("--plan-ground"),
    floor,
    wall: css("--plan-wall"),
    wallCut: css("--plan-wall-cut"),
    roof: css("--plan-roof"),
    shell: mix(css("--plan-wall"), css("--plan-ground"), dark ? 0.35 : 0.45),
    glass: css("--chart-7"),
    accent: css("--accent"),
    tints: [1, 2, 3, 4, 5, 6, 7].map((i) => mix(floor, css(`--chart-${i}`), dark ? 0.32 : 0.26)),
  };
}

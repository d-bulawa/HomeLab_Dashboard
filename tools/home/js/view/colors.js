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
    // the 3D view shows light wall tops (iso look); the dark cut stays for the 2D plan and the editor
    wallTop: mix(css("--plan-wall"), css("--plan-wall-cut"), dark ? 0.22 : 0.1),
    roof: css("--plan-roof"),
    shell: mix(css("--plan-wall"), css("--plan-ground"), dark ? 0.35 : 0.45),
    glass: css("--chart-7"),
    accent: css("--accent"),
    tints: [1, 2, 3, 4, 5, 6, 7].map((i) => mix(floor, css(`--chart-${i}`), dark ? 0.32 : 0.26)),
    // temperature areas: blue tones for cold, the accent for warm (red stays for alarms)
    temp: {
      cold: mix(floor, css("--chart-3"), dark ? 0.55 : 0.45), cool: mix(floor, css("--chart-7"), dark ? 0.4 : 0.32), ok: floor,
      warm: mix(floor, css("--accent-from"), dark ? 0.4 : 0.38), hot: mix(floor, css("--accent-deep"), dark ? 0.55 : 0.5),
    },
    glow: css("--accent-from"),
    // floor coverings (rooms with a "floor"): the material colour, the room tint only as a hint in it
    floorings: { wood: css("--plan-wood"), boards: css("--plan-wood"), tile: css("--plan-tile"), stone: css("--plan-stone") },
  };
}

/** Floor colour of a room: its tint, or its temperature band in the temperature view (neutral without a
 * value); rooms with a light on glow. */
export function roomColor(c, room, shade, tempMode) {
  const plain = room.tint ? c.tints[room.tint - 1] : c.floor;
  // a measured floor colour (house file) wins over the covering's token colour and the tint
  const base = room.floorColor || (room.floor && c.floorings?.[room.floor] ? (room.tint ? mix(c.floorings[room.floor], plain, 0.25) : c.floorings[room.floor]) : plain);
  let col = tempMode ? (shade?.level ? c.temp[shade.level] : c.floor) : base;
  if (shade?.glow) col = mix(col, c.glow, 0.3);
  return col;
}

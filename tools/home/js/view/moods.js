// Light moods of the 3D view (0.9.0, Dennis after the "Andon" reference: warm light, glowing lamps, time
// of day). Four moods: day, golden hour, blue hour, night. "auto" follows the sun: Home Assistant's
// sun.sun (elevation, rising) when it is there, otherwise the sun computed from the clock for central
// Germany. Pure functions and numbers only (unit tested); scene3d.js applies them.

export const MOODS = ["day", "golden", "blue", "night"];
export const MOOD_NAMES = { auto: "Auto", day: "Day", golden: "Golden Hour", blue: "Blue Hour", night: "Night" };

/** Mood for a sun elevation in degrees. */
export function moodForElevation(elev) {
  if (!Number.isFinite(elev)) return "day";
  if (elev > 8) return "day";
  if (elev > 0) return "golden";
  if (elev > -6) return "blue";            // civil twilight
  return "night";
}

/** Approximate sun elevation (degrees) for a date at lat/lon (NOAA low-precision formula, ±1°). */
export function sunElevation(date = new Date(), lat = 51, lon = 10) {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = (date.getTime() - start) / 86400000;             // fractional day of the year (UTC)
  const g = 2 * Math.PI / 365 * (day - 0.5);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const ha = ((minutes + eqt + 4 * lon) / 4 - 180) * rad;     // hour angle
  const cosZ = Math.sin(lat * rad) * Math.sin(decl) + Math.cos(lat * rad) * Math.cos(decl) * Math.cos(ha);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / rad;
}

/** The mood shown: a fixed choice, or for "auto" the sun from HA (sun.sun) or the clock. */
export function currentMood(choice, sunEntity = null, now = new Date()) {
  if (MOODS.includes(choice)) return choice;
  const elev = Number(sunEntity?.attributes?.elevation);
  return moodForElevation(Number.isFinite(elev) ? elev : sunElevation(now));
}

// Scene light per mood. Colours are light colours, not UI colours (the tokens only cover the page).
// sky/ground/hemi: hemisphere light; amb: ambient; sun: directional light (colour, intensity, elevation in
// degrees; the moon at night); shadow: opacity of the ground shadow; lamp: strength of the lamp pools;
// glass: windows glow warm from inside (0 = plain glass).
export const MOOD_LIGHT = {
  day:    { sky: 0xfffaf3, ground: 0xe2d8cc, hemi: 2.5,  amb: [0xfff4e6, 0.45], sun: [0xfff6ea, 1.25, 52], shadow: 0.13, lamp: 0.35, glass: 0 },   // lint-ok
  golden: { sky: 0xffe2c2, ground: 0xc9a993, hemi: 1.8,  amb: [0xffd9b3, 0.35], sun: [0xffa060, 1.7, 24],  shadow: 0.16, lamp: 0.6,  glass: 0.25 }, // lint-ok
  blue:   { sky: 0x9aabdc, ground: 0x6b6070, hemi: 1.45, amb: [0x8494c8, 0.35], sun: [0xffb184, 0.35, 10], shadow: 0.1,  lamp: 0.9,  glass: 0.6 },  // lint-ok
  night:  { sky: 0x6273a8, ground: 0x2c2a38, hemi: 1.15, amb: [0x4a5788, 0.3],  sun: [0xa9bcff, 0.35, 40], shadow: 0.08, lamp: 1.15, glass: 0.85 }, // lint-ok
};

/** Colour of a lamp from its HA attributes (rgb, hs, colour temperature), as 0xRRGGBB; warm white default. */
export function lampColor(attrs = {}) {
  const rgb = attrs.rgb_color;
  if (Array.isArray(rgb) && rgb.length >= 3) return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  const hs = attrs.hs_color;
  if (Array.isArray(hs) && hs.length >= 2) {
    const [r, g, b] = hsv(hs[0], hs[1] / 100);
    return (r << 16) | (g << 8) | b;
  }
  const k = Number(attrs.color_temp_kelvin);
  if (Number.isFinite(k) && k > 0) return kelvin(k);
  return 0xffc98a;                                                // lint-ok warm white (about 2700 K)
}
function hsv(h, s) {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
/** Colour temperature → RGB (Tanner Helland's approximation). */
export function kelvin(k) {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = (v) => Math.round(Math.max(0, Math.min(255, v)));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

/** Brightness 0..1 of a light entity that is on (HA brightness 0–255; on without brightness = 1). */
export function lampLevel(entity) {
  if (entity?.state !== "on") return 0;
  const b = Number(entity.attributes?.brightness);
  return Number.isFinite(b) && b > 0 ? Math.max(0.2, b / 255) : 1;
}

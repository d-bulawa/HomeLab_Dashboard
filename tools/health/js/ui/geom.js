// Geometry shared by the body heatmap and the exercise figures: tapered limbs, ovals, mirroring.
export const f = (n) => Math.round(n * 10) / 10;
/** Tapered limb from (x1,y1) width w1 to (x2,y2) width w2 with slightly convex sides and round ends. */
export function limb(x1, y1, w1, x2, y2, w2, bulge = 1.12) {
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
export const oval = (cx, cy, rx, ry) => `M${f(cx - rx)} ${cy}A${rx} ${ry} 0 1 0 ${f(cx + rx)} ${cy}A${rx} ${ry} 0 1 0 ${f(cx - rx)} ${cy}Z`;
/** Mirror an absolute path (M/L/Q/C/A/Z) at x = 80. Arcs: flip the sweep flag. */
export function mirrorPath(d) {
  return d.replace(/([MLQCA])([^MLQCAZ]*)/g, (_, cmd, args) => {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (cmd === "A") { for (let i = 0; i < n.length; i += 7) { n[i + 4] = 1 - n[i + 4]; n[i + 5] = f(160 - n[i + 5]); } }
    else for (let i = 0; i < n.length; i += 2) n[i] = f(160 - n[i]);
    return cmd + n.join(" ");
  });
}

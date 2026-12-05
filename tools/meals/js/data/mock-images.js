// Generated stand-in food photos for the mock mode: a plate on a warm table, different per
// seed. Nothing is loaded from anywhere.

function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const TABLES = [["#8a6a4f", "#3d2c20"], ["#6f7a6a", "#2d332a"], ["#7d6f66", "#332c28"], ["#5f6f78", "#262e33"], ["#8a7258", "#3a2f22"]];
const FOODS = [["#e8a33d", "#b4561c"], ["#d9c27a", "#8b6a2b"], ["#9cb86a", "#4d6e2a"], ["#c9824f", "#6e3a1d"], ["#e6d3a3", "#a88a52"], ["#d98c5f", "#8f4520"]];

export async function mockFood(seed, { w = 960, h = 640, type = "image/jpeg" } = {}) {
  const n = hash(seed);
  const [a, b] = TABLES[n % TABLES.length];
  const [fa, fb] = FOODS[(n >>> 4) % FOODS.length];
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = canvas.getContext("2d");
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, a); grad.addColorStop(1, b);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // wood grain
  g.strokeStyle = "rgba(255,255,255,0.05)"; g.lineWidth = 3;
  for (let y = 20 + (n % 30); y < h; y += 46) { g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 10, w * 0.6, y - 12, w, y + 6); g.stroke(); }
  const cx = w * (0.42 + ((n >>> 8) % 16) / 100), cy = h * 0.55, r = Math.min(w, h) * 0.38;
  // shadow, plate, rim, food
  g.fillStyle = "rgba(0,0,0,0.28)"; g.beginPath(); g.ellipse(cx + 14, cy + 18, r, r * 0.96, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#f4f1ea"; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#e4dfd4"; g.beginPath(); g.arc(cx, cy, r * 0.78, 0, Math.PI * 2); g.fill();
  const fg = g.createRadialGradient(cx - r * 0.2, cy - r * 0.2, 10, cx, cy, r * 0.7);
  fg.addColorStop(0, fa); fg.addColorStop(1, fb);
  g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, r * 0.64, 0, Math.PI * 2); g.fill();
  // garnish dots
  for (let i = 0; i < 9; i++) {
    const ang = ((n >>> i) % 360) * Math.PI / 180 + i, d = r * (0.15 + ((n >>> (i + 2)) % 40) / 100);
    g.fillStyle = i % 3 ? "rgba(90,130,60,0.85)" : "rgba(255,245,220,0.8)";
    g.beginPath(); g.arc(cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, r * 0.05, 0, Math.PI * 2); g.fill();
  }
  // soft light
  const lg = g.createRadialGradient(w * 0.2, h * 0.1, 10, w * 0.2, h * 0.1, w);
  lg.addColorStop(0, "rgba(255,240,210,0.25)"); lg.addColorStop(1, "rgba(255,240,210,0)");
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: 0.85 });
  return new Promise((res) => canvas.toBlob(res, type, 0.85));
}

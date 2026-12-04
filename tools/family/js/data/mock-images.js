// Generated stand-in pictures for the mock mode: a soft portrait silhouette on a
// muted background, different per seed. Nothing is loaded from anywhere.

function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const TONES = [["#6b7b83", "#2b363c"], ["#8a7a66", "#3d342a"], ["#5f7268", "#25302b"], ["#7c7488", "#2f2b37"], ["#7f8a73", "#323a2b"], ["#8b6f64", "#3b2c27"]];

export async function mockImage(seed, { w = 480, h = 480, people = 1, type = "image/jpeg" } = {}) {
  const n = hash(seed);
  const [a, b] = TONES[n % TONES.length];
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = canvas.getContext("2d");
  const grad = g.createLinearGradient(0, 0, w * 0.4, h);
  grad.addColorStop(0, a); grad.addColorStop(1, b);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // soft light spot
  const rg = g.createRadialGradient(w * 0.2, h * 0.15, 10, w * 0.2, h * 0.15, w * 0.9);
  rg.addColorStop(0, "rgba(255,255,255,0.22)"); rg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(255,255,255,0.26)";
  for (let i = 0; i < people; i++) {
    const cx = w * ((i + 0.5) / people) + ((n >> (i * 3)) % 20) - 10;
    const s = Math.min(w / people, h) * (0.9 + ((n >> (i + 5)) % 10) / 50);
    g.beginPath(); g.arc(cx, h * 0.38, s * 0.17, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(cx, h * 0.98, s * 0.34, s * 0.36, 0, Math.PI, 0); g.fill();
  }
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: 0.85 });
  return new Promise((r) => canvas.toBlob(r, type, 0.85));
}

/** A tiny but valid one-page PDF with a title line. */
export function mockPdf(title) {
  const text = String(title).replace(/[()\\]/g, "");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 22 Tf 72 760 Td (${text}) Tj ET BT /F1 11 Tf 72 730 Td (Sample document for the Mace Family demo.) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: "application/pdf" });
}

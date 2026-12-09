// Shared chart pieces. areaPath(): the filled area under a line, always as a vertical gradient
// (opaque at the top, transparent at the bottom; bundle.css .m-area / .m-area-grad, colour --m-area).
const NS = "http://www.w3.org/2000/svg";
let seq = 0;

const el = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
};

/** Returns the area <path> for path data d and adds its gradient to svg's <defs>. Append the path yourself. */
export function areaPath(svg, d, cls = "") {
  const id = `m-area-${++seq}`;
  let defs = svg.querySelector(":scope > defs");
  if (!defs) { defs = el("defs"); svg.prepend(defs); }
  const grad = el("linearGradient", { id, class: "m-area-grad", x1: 0, y1: 0, x2: 0, y2: 1 });
  grad.append(el("stop", { offset: 0 }), el("stop", { offset: 1 }));
  defs.append(grad);
  return el("path", { d, class: ("m-area " + cls).trim(), fill: `url(#${id})` });
}

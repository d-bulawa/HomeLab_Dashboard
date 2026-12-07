// Text for pdf-lib's standard fonts (pure). They only know WinAnsi (Western European: umlauts,
// ß, €, typographic quotes), so other characters are replaced; wrap/paginate use a width function
// so tests can run without a font.

// Characters WinAnsi has beyond Latin-1 (0x80-0x9F range).
const WIN_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

export function isWinAnsi(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_EXTRA.has(ch);
}

/** → { text, replaced } with unsupported characters as "?" (tabs become 4 spaces). */
export function sanitize(text) {
  let replaced = 0;
  let out = "";
  for (const ch of String(text ?? "").replace(/\t/g, "    ").replace(/\r\n?/g, "\n")) {
    if (ch === "\n" || isWinAnsi(ch)) out += ch;
    else if (/\p{M}/u.test(ch)) continue;        // combining marks: drop silently
    else { out += "?"; replaced++; }
  }
  return { text: out, replaced };
}

/** Wraps one paragraph to maxWidth; very long words are broken. */
export function wrapLine(line, maxWidth, width) {
  if (!line) return [""];
  const words = line.split(/( +)/);
  const out = [];
  let cur = "";
  const pushWord = (w) => {
    while (width(w) > maxWidth && w.length > 1) {
      let n = w.length - 1;
      while (n > 1 && width(w.slice(0, n)) > maxWidth) n--;
      if (cur) { out.push(cur); cur = ""; }
      out.push(w.slice(0, n));
      w = w.slice(n);
    }
    return w;
  };
  for (const w of words) {
    if (!w) continue;
    if (width(cur + w) <= maxWidth) { cur += w; continue; }
    if (/^ +$/.test(w)) { out.push(cur); cur = ""; continue; }
    if (cur) out.push(cur.replace(/ +$/, ""));
    cur = pushWord(w);
  }
  out.push(cur);
  return out;
}

/** Text → pages of lines: wrap every line, then cut into linesPerPage. */
export function paginate(text, { maxWidth, linesPerPage, width }) {
  const lines = String(text).split("\n").flatMap((l) => wrapLine(l, maxWidth, width));
  while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const pages = [];
  for (let i = 0; i < lines.length; i += linesPerPage) pages.push(lines.slice(i, i + linesPerPage));
  return pages.length ? pages : [[""]];
}

/** Page size in points: A4 / Letter, orientation portrait|landscape. */
export const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
export function paperSize(size, orientation) {
  const [w, h] = PAPER[size] || PAPER.a4;
  return orientation === "landscape" ? [h, w] : [w, h];
}

/**
 * Page and placement for an image of iw × ih pixels.
 * settings: { size: "a4"|"letter"|"fit", orientation: "auto"|"portrait"|"landscape", margin: "none"|"small" }
 * "fit": the page takes the image's proportions, long side as long as A4's.
 */
export function imageLayout(iw, ih, settings) {
  const landscapeImg = iw > ih;
  const margin = settings.margin === "small" ? 28 : 0;
  if (settings.size === "fit") {
    const long = PAPER.a4[1];
    const s = long / Math.max(iw, ih);
    const w = iw * s + 2 * margin, h = ih * s + 2 * margin;
    return { page: [w, h], x: margin, y: margin, w: iw * s, h: ih * s };
  }
  const orient = settings.orientation === "auto" || !settings.orientation ? (landscapeImg ? "landscape" : "portrait") : settings.orientation;
  const [pw, ph] = paperSize(settings.size, orient);
  const s = Math.min((pw - 2 * margin) / iw, (ph - 2 * margin) / ih);
  const w = iw * s, h = ih * s;
  return { page: [pw, ph], x: (pw - w) / 2, y: (ph - h) / 2, w, h };
}

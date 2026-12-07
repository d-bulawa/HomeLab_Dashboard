// What kind of file is this (pure): by content first (magic bytes), then by extension.
// pdf, image (jpeg/png/webp/gif/bmp), text, office (needs the backend), or null.

const EXT = {
  pdf: ["pdf"],
  text: ["txt", "text", "md", "csv", "log", "json", "xml", "yaml", "yml", "ini"],
  office: ["doc", "docx", "docm", "dot", "dotx", "odt", "ott", "rtf", "xls", "xlsx", "xlsm", "ods", "ots", "csv-office", "ppt", "pptx", "pps", "ppsx", "odp", "otp", "odg", "vsd", "vsdx", "pages", "numbers", "key", "wpd", "epub-office"],
  image: ["jpg", "jpeg", "png", "webp", "gif", "bmp"],
};
export const OFFICE_EXT = EXT.office.filter((e) => !e.includes("-"));

export const extOf = (name) => (String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";

/** Image subtype from the first bytes, or null. */
export function imageType(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
  if (b[0] === 0x42 && b[1] === 0x4d) return "bmp";
  return null;
}

/** "%PDF-" within the first 1024 bytes (some files have junk before the header). */
export function isPdf(b) {
  const n = Math.min(b?.length || 0, 1024);
  for (let i = 0; i + 4 < n; i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46 && b[i + 4] === 0x2d) return true;
  return false;
}

/** Plain text: valid UTF-8 without NUL bytes in the first 4 KB. */
export function looksLikeText(b) {
  const head = b.subarray(0, 4096);
  if (head.includes(0)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(head.length < b.length ? trimUtf8(head) : head); return true; } catch { return false; }
}
// Do not cut a multi-byte character at the 4 KB boundary.
function trimUtf8(b) {
  let end = b.length;
  for (let i = 1; i <= 3 && end - i >= 0; i++) {
    const c = b[end - i];
    if ((c & 0xc0) === 0x80) continue;
    if (c >= 0xc0) end -= i;
    break;
  }
  return b.subarray(0, end);
}

/** → { kind: "pdf"|"image"|"text"|"office"|null, sub } */
export function classify(name, bytes) {
  if (isPdf(bytes)) return { kind: "pdf" };
  const img = imageType(bytes);
  if (img) return { kind: "image", sub: img };
  const ext = extOf(name);
  // Office files are ZIP (PK) or OLE containers; trust the extension for those.
  if (EXT.office.includes(ext)) return { kind: "office", sub: ext };
  if (EXT.text.includes(ext) || (!ext && looksLikeText(bytes))) return looksLikeText(bytes) ? { kind: "text" } : { kind: null };
  return { kind: null };
}

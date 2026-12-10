// Photos: the type is taken from the bytes (never from the name or header), and every metadata block is cut
// out before the file is stored: EXIF (GPS, camera, time), XMP, IPTC, ICC profiles and comments. The
// browser already re-encodes photos to a small JPEG (which drops EXIF); this is the second, server-side line.
// Only JPEG and PNG are accepted.

export function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return null;
}
export const MIME = { jpeg: "image/jpeg", png: "image/png" };

/** JPEG without APP1–APP15 (EXIF, XMP, ICC, IPTC …) and COM segments. Returns { buf, width, height }. */
export function stripJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2, width = 0, height = 0;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error("Broken JPEG");
    let marker = buf[i + 1];
    if (marker === 0xff) { i += 1; continue; }                     // fill byte
    if (marker === 0xd9) { out.push(buf.subarray(i, i + 2)); break; }
    if (marker >= 0xd0 && marker <= 0xd7) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > buf.length) throw new Error("Broken JPEG");
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) throw new Error("Broken JPEG");
    const seg = buf.subarray(i, i + 2 + len);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { height = buf.readUInt16BE(i + 5); width = buf.readUInt16BE(i + 7); }
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) out.push(seg);
    i += 2 + len;
    if (marker === 0xda) {                                           // start of scan: the rest is image data
      out.push(buf.subarray(i));
      break;
    }
  }
  if (!width || !height) throw new Error("Broken JPEG");
  return { buf: Buffer.concat(out), width, height };
}

const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP"]);
/** PNG without text, EXIF, time and ICC chunks. Returns { buf, width, height }. */
export function stripPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8, width = 0, height = 0, end = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    if (i + 12 + len > buf.length) throw new Error("Broken PNG");
    if (type === "IHDR") { width = buf.readUInt32BE(i + 8); height = buf.readUInt32BE(i + 12); }
    if (!PNG_DROP.has(type)) out.push(buf.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === "IEND") { end = true; break; }
  }
  if (!end || !width || !height) throw new Error("Broken PNG");
  return { buf: Buffer.concat(out), width, height };
}

export const MAX_SIDE = 4096;
/** → { type, buf } cleaned, or throws. */
export function cleanImage(buf) {
  const type = sniff(buf);
  if (!type) throw new Error("Only JPEG and PNG photos are accepted");
  const r = type === "jpeg" ? stripJpeg(buf) : stripPng(buf);
  if (r.width > MAX_SIDE || r.height > MAX_SIDE) throw new Error(`The photo is larger than ${MAX_SIDE} px; it should be shrunk in the browser first`);
  return { type, buf: r.buf };
}

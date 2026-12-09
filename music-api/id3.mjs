// ID3v2.3 / v2.4 for the frames Mace Music edits, without dependencies. Every frame it does
// not edit is kept byte for byte (also frames it cannot read, e.g. compressed ones), so
// other taggers' data survives. The tag is written in the version it had (v2.3 when the
// file had none, which Windows Explorer and most players read). ID3v2.2 is refused.
//
// Edited frames: TIT2 title, TRCK/TPOS number (a "/total" part is kept), TCON genres,
// TBPM tempo, USLT plain lyrics, SYLT synced lyrics (ms timestamps, content type lyrics,
// what Music Assistant reads), APIC pictures (front cover first: Windows and many players
// take the first picture). Read only: TPE1, TALB, TPE2, TYER/TDRC.

const MANAGED = { title: ["TIT2"], trackNumber: ["TRCK"], discNumber: ["TPOS"], genres: ["TCON"], bpm: ["TBPM"], lyrics: ["USLT"], lrc: ["SYLT"], images: ["APIC"] };
export const PIC_FRONT = 3, PIC_OTHER = 0;

const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
function toSyncsafe(n) { return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]); }
function deunsync(b) {
  const out = Buffer.alloc(b.length);
  let j = 0;
  for (let i = 0; i < b.length; i++) { out[j++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0x00) i++; }
  return out.subarray(0, j);
}

/** Parse the ID3v2 tag at the start of buf → { major, frames:[{ id, flags, raw }], end } (end = start of the audio). */
export function parseTag(buf) {
  if (buf.length < 10 || buf.toString("latin1", 0, 3) !== "ID3") return { major: 3, frames: [], end: 0 };
  const major = buf[3], flags = buf[5];
  if (major !== 3 && major !== 4) throw Object.assign(new Error(`ID3v2.${major} is not supported`), { code: "id3-version" });
  const size = syncsafe(buf, 6);
  const end = Math.min(buf.length, 10 + size + (major === 4 && flags & 0x10 ? 10 : 0));
  let body = buf.subarray(10, Math.min(buf.length, 10 + size));
  if (major === 3 && flags & 0x80) body = deunsync(body);
  let pos = 0;
  if (flags & 0x40) pos = major === 3 ? 4 + body.readUInt32BE(0) : syncsafe(body, 0);
  const frames = [];
  while (pos + 10 <= body.length) {
    const id = body.toString("latin1", pos, pos + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;             // padding
    let fsize = body.readUInt32BE(pos + 4);
    if (major === 4) {
      // v2.4 sizes are syncsafe, but some writers (old iTunes) wrote plain ones: take the one that lands on a frame
      const lands = (n) => { const q = pos + 10 + n; return q === body.length || (q < body.length && (body[q] === 0 || /^[A-Z0-9]{4}$/.test(body.toString("latin1", q, q + 4)))); };
      const ss = syncsafe(body, pos + 4);
      fsize = lands(ss) || !lands(fsize) ? ss : fsize;
    }
    if (pos + 10 + fsize > body.length) break;
    frames.push({ id, flags: Buffer.from(body.subarray(pos + 8, pos + 10)), raw: Buffer.from(body.subarray(pos + 10, pos + 10 + fsize)) });
    pos += 10 + fsize;
  }
  return { major, frames, end };
}

/** Frame content ready to read, or null when it is compressed/encrypted. */
function content(f, major) {
  const fl = f.flags[1];
  if (major === 3) return fl & 0xc0 ? null : f.raw;
  if (fl & 0x0c) return null;
  let d = f.raw;
  if (fl & 0x01) d = d.subarray(4);          // data length indicator
  if (fl & 0x02) d = deunsync(d);
  return d;
}

// ── text ──
function decodeText(enc, b) {
  if (enc === 0) return b.toString("latin1");
  if (enc === 3) return b.toString("utf8");
  if (enc === 1 || enc === 2) {
    let le = enc === 1, o = 0;
    if (b[0] === 0xff && b[1] === 0xfe) { le = true; o = 2; } else if (b[0] === 0xfe && b[1] === 0xff) { le = false; o = 2; }
    const s = Buffer.from(b.subarray(o, o + ((b.length - o) & ~1)));
    if (!le) s.swap16();
    return s.toString("utf16le");
  }
  return b.toString("latin1");
}
const termLen = (enc) => (enc === 1 || enc === 2 ? 2 : 1);
/** Read a terminated string at o → { text, next }. */
function readTerm(b, o, enc) {
  const n = termLen(enc);
  let i = o;
  if (n === 1) { while (i < b.length && b[i] !== 0) i++; }
  else { while (i + 1 < b.length && !(b[i] === 0 && b[i + 1] === 0)) i += 2; }
  return { text: decodeText(enc, b.subarray(o, Math.min(i, b.length))), next: Math.min(b.length, i + n) };
}
const latin1Ok = (s) => /^[\u0000-ÿ]*$/.test(s);
function encFor(major, ...strings) { return major === 4 ? 3 : strings.every(latin1Ok) ? 0 : 1; }
function encodeStr(enc, s, term = false) {
  let b;
  if (enc === 0) b = Buffer.from(s, "latin1");
  else if (enc === 3) b = Buffer.from(s, "utf8");
  else b = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, "utf16le")]);
  return term ? Buffer.concat([b, Buffer.alloc(termLen(enc))]) : b;
}
function textValues(f, major) {
  const d = content(f, major);
  if (!d || !d.length) return [];
  const s = decodeText(d[0], d.subarray(1)).replace(/\0+$/, "");
  return s.split("\0").map((v) => v.trim()).filter(Boolean);
}
function textFrame(id, major, values) {
  const s = values.join(major === 4 ? "\0" : "; ");
  const enc = encFor(major, s);
  return { id, flags: Buffer.alloc(2), raw: Buffer.concat([Buffer.from([enc]), encodeStr(enc, s)]) };
}

// ── lyrics and pictures ──
function readUslt(f, major) {
  const d = content(f, major);
  if (!d || d.length < 5) return null;
  const enc = d[0], lang = d.toString("latin1", 1, 4);
  const desc = readTerm(d, 4, enc);
  return { lang, desc: desc.text, text: decodeText(enc, d.subarray(desc.next)).replace(/\0+$/, "") };
}
function readSylt(f, major) {
  const d = content(f, major);
  if (!d || d.length < 7) return null;
  const enc = d[0], lang = d.toString("latin1", 1, 4), format = d[4], type = d[5];
  let o = readTerm(d, 6, enc).next;
  const entries = [];
  while (o < d.length) {
    const t = readTerm(d, o, enc);
    if (t.next + 4 > d.length) break;
    entries.push({ text: t.text.replace(/^\n/, ""), ms: d.readUInt32BE(t.next) });
    o = t.next + 4;
  }
  return { lang, format, type, entries };
}
function readApic(f, major) {
  const d = content(f, major);
  if (!d || d.length < 4) return null;
  const enc = d[0];
  let o = 1;
  while (o < d.length && d[o] !== 0) o++;
  const mime = d.toString("latin1", 1, o) || "image/jpeg";
  const type = d[o + 1];
  const desc = readTerm(d, o + 2, enc);
  return { mime: mime.includes("/") ? mime : `image/${mime.toLowerCase().replace("jpg", "jpeg")}`, type, desc: desc.text, data: d.subarray(desc.next) };
}
function usltFrame(major, lang, text) {
  const enc = encFor(major, text);
  return { id: "USLT", flags: Buffer.alloc(2), raw: Buffer.concat([Buffer.from([enc]), Buffer.from(lang.padEnd(3, "X").slice(0, 3), "latin1"), encodeStr(enc, "", true), encodeStr(enc, text)]) };
}
function syltFrame(major, lang, entries) {
  const enc = encFor(major, ...entries.map((e) => e.text));
  const parts = [Buffer.from([enc]), Buffer.from(lang.padEnd(3, "X").slice(0, 3), "latin1"), Buffer.from([2, 1]), encodeStr(enc, "", true)];
  for (const e of entries) {
    const ts = Buffer.alloc(4);
    ts.writeUInt32BE(Math.max(0, Math.min(0xffffffff, Math.round(e.ms))));
    parts.push(encodeStr(enc, e.text, true), ts);
  }
  return { id: "SYLT", flags: Buffer.alloc(2), raw: Buffer.concat(parts) };
}
function apicFrame(major, img) {
  const desc = img.desc || "";
  const enc = encFor(major, desc) === 1 ? 1 : major === 4 && desc ? 3 : 0;
  return { id: "APIC", flags: Buffer.alloc(2), raw: Buffer.concat([Buffer.from([enc]), Buffer.from(img.mime || "image/jpeg", "latin1"), Buffer.from([0, img.type ?? PIC_OTHER]), encodeStr(enc, desc, true), img.data]) };
}

const num = (v) => { const n = parseInt(String(v || "").split("/")[0], 10); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Everything the editor shows, read from the tag of buf. */
export function readInfo(buf) {
  const { major, frames } = parseTag(buf);
  const first = (id) => frames.find((f) => f.id === id);
  const text = (id) => (first(id) ? textValues(first(id), major) : []);
  const uslt = frames.filter((f) => f.id === "USLT").map((f) => readUslt(f, major)).find((u) => u && u.text.trim());
  const sylt = frames.filter((f) => f.id === "SYLT").map((f) => readSylt(f, major)).find((s) => s && s.type === 1 && s.format === 2 && s.entries.length);
  const images = frames.filter((f) => f.id === "APIC").map((f) => readApic(f, major)).filter(Boolean);
  return {
    version: `2.${major}`,
    title: text("TIT2").join(" ") , artist: text("TPE1").join(", "), album: text("TALB").join(" "), albumArtist: text("TPE2").join(", "),
    year: (text("TDRC")[0] || text("TYER")[0] || "").slice(0, 4),
    trackNumber: num(text("TRCK")[0]), discNumber: num(text("TPOS")[0]),
    genres: text("TCON").flatMap((g) => g.split(/\s*[;/]\s*/)).map(genreName).filter(Boolean),
    bpm: Math.round(parseFloat(text("TBPM")[0]) || 0),
    lyrics: uslt?.text || "", lyricsLang: uslt?.lang || sylt?.lang || "",
    synced: sylt ? sylt.entries : null,
    images: images.map((i) => ({ mime: i.mime, type: i.type, desc: i.desc, size: i.data.length })),
  };
}

/** The pictures (with data) in tag order. */
export function readImages(buf) {
  const { major, frames } = parseTag(buf);
  return frames.filter((f) => f.id === "APIC").map((f) => readApic(f, major)).filter(Boolean);
}

// "(17)" / "17" / "(17)Rock" → name (ID3v1 genre numbers, the common ones).
const V1 = ["Blues", "Classic Rock", "Country", "Dance", "Disco", "Funk", "Grunge", "Hip-Hop", "Jazz", "Metal", "New Age", "Oldies", "Other", "Pop", "R&B", "Rap", "Reggae", "Rock", "Techno", "Industrial", "Alternative", "Ska", "Death Metal", "Pranks", "Soundtrack", "Euro-Techno", "Ambient", "Trip-Hop", "Vocal", "Jazz+Funk", "Fusion", "Trance", "Classical", "Instrumental", "Acid", "House", "Game", "Sound Clip", "Gospel", "Noise", "AlternRock", "Bass", "Soul", "Punk", "Space", "Meditative", "Instrumental Pop", "Instrumental Rock", "Ethnic", "Gothic", "Darkwave", "Techno-Industrial", "Electronic", "Pop-Folk", "Eurodance", "Dream", "Southern Rock", "Comedy", "Cult", "Gangsta", "Top 40", "Christian Rap", "Pop/Funk", "Jungle", "Native American", "Cabaret", "New Wave", "Psychedelic", "Rave", "Showtunes", "Trailer", "Lo-Fi", "Tribal", "Acid Punk", "Acid Jazz", "Polka", "Retro", "Musical", "Rock & Roll", "Hard Rock"];
function genreName(g) {
  const m = /^\(?(\d{1,3})\)?(.*)$/.exec(g.trim());
  if (!m) return g.trim();
  return m[2].trim() || V1[Number(m[1])] || g.trim();
}

/**
 * Rewrite the tag of buf with the edit applied → new file content (Buffer).
 * edit: { title, trackNumber, discNumber, genres:[], bpm, lyrics, synced:[{ text, ms }]|null,
 *         images:[{ mime, type, desc, data }] }   (only given keys change; "" / 0 / [] / null removes)
 */
export function writeTags(buf, edit) {
  const { major, frames, end } = parseTag(buf);
  const drop = new Set();
  for (const [k, ids] of Object.entries(MANAGED)) if (k in edit || (k === "lrc" && "synced" in edit)) ids.forEach((id) => drop.add(id));
  const old = (id) => frames.find((f) => f.id === id);
  const lang = readInfo(buf).lyricsLang || "eng";
  const out = frames.filter((f) => !drop.has(f.id));
  const withTotal = (id, n) => {
    const prev = old(id) ? textValues(old(id), major)[0] || "" : "";
    const total = prev.includes("/") ? prev.split("/")[1] : "";
    return `${n}${total ? `/${total}` : ""}`;
  };
  if (edit.title) out.push(textFrame("TIT2", major, [String(edit.title)]));
  if (edit.trackNumber > 0) out.push(textFrame("TRCK", major, [withTotal("TRCK", edit.trackNumber)]));
  if (edit.discNumber > 0) out.push(textFrame("TPOS", major, [withTotal("TPOS", edit.discNumber)]));
  if (edit.genres?.length) out.push(textFrame("TCON", major, edit.genres.map(String)));
  if (edit.bpm > 0) out.push(textFrame("TBPM", major, [String(Math.round(edit.bpm))]));
  if (edit.lyrics) out.push(usltFrame(major, lang, String(edit.lyrics)));
  if (edit.synced?.length) out.push(syltFrame(major, lang, edit.synced));
  if (edit.images?.length) {
    const imgs = edit.images.map((im, i) => ({ ...im, type: i === 0 ? PIC_FRONT : im.type === PIC_FRONT ? PIC_OTHER : im.type ?? PIC_OTHER }));
    for (const im of imgs) out.push(apicFrame(major, im));
  }
  const parts = [];
  for (const f of out) {
    const head = Buffer.alloc(10);
    head.write(f.id, 0, "latin1");
    (major === 4 ? toSyncsafe(f.raw.length) : (() => { const b = Buffer.alloc(4); b.writeUInt32BE(f.raw.length); return b; })()).copy(head, 4);
    f.flags.copy(head, 8);
    parts.push(head, f.raw);
  }
  const frameBytes = Buffer.concat(parts);
  const padding = Buffer.alloc(2048);
  const size = frameBytes.length + padding.length;
  const header = Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.from([major, 0, 0]), toSyncsafe(size)]);
  return Buffer.concat([header, frameBytes, padding, buf.subarray(end)]);
}

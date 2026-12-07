// CSV reader: delimiter detected (; , tab), quotes with "" escapes, line breaks inside quotes,
// BOM dropped. Returns rows of strings. Bank exports often have a preamble above the header row;
// callers look for their header row themselves.

export function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 30).join("\n");
  let best = ";", n = -1;
  for (const d of [";", "\t", ","]) {
    const c = sample.split(d).length;
    if (c > n) { n = c; best = d; }
  }
  return best;
}

export function parseCsv(text, delimiter) {
  const src = String(text).replace(/^﻿/, "");
  const d = delimiter || detectDelimiter(src);
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** Decode bytes as UTF-8, or Windows-1252 when they are not valid UTF-8 (older bank exports). */
export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); } catch { return new TextDecoder("windows-1252").decode(u8); }
}

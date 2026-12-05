// Export and import: one JSON file with every recipe and its photos (base64), readable
// without this tool. { format: "mace-meals", version: 1, exported, book, photos: { id: dataUrl } }
// Import merges by recipe id: new recipes are added, recipes with the same id and different
// content are reported so the user picks per recipe. A Körbchen export (model/koerbchen.js)
// is read the same way.

import { validateBook } from "../model/recipe.js";
import { bookFromKoerbchen, KOERBCHEN_FORMAT } from "../model/koerbchen.js";

export const FORMAT = "mace-meals";

const toDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

export async function exportArchive(book, fileBlob, onProgress) {
  const photos = {};
  const ids = Object.keys(book.files || {});
  let i = 0;
  for (const id of ids) {
    try { photos[id] = await toDataUrl(await fileBlob(id)); } catch { /* missing photo: recipe still exported */ }
    onProgress?.(++i, ids.length);
  }
  const data = { format: FORMAT, version: 1, exported: new Date().toISOString(), book, photos };
  return new Blob([JSON.stringify(data)], { type: "application/json" });
}

/** Reads an archive file → { book, photos: Map(id → Blob) }. Throws on anything else. */
export async function readArchive(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error("The file is not valid JSON."); }
  let book, urls;
  if (data?.format === KOERBCHEN_FORMAT) ({ book, photos: urls } = bookFromKoerbchen(data));
  else if (data?.format === FORMAT && data.book) { book = validateBook(data.book); urls = Object.entries(data.photos || {}); }
  else throw new Error("Neither a Mace Meals archive nor a Körbchen export.");
  const photos = new Map();
  for (const [id, url] of urls) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(url));
    if (!m || !book.files[id]) continue;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    photos.set(id, new Blob([bytes], { type: m[1] }));
  }
  return { book, photos };
}

/** Compare an archive with the current book: { added: [r], same: [r], changed: [{ mine, theirs }] }. */
export function compareBooks(current, incoming) {
  const added = [], same = [], changed = [];
  for (const r of Object.values(incoming.recipes)) {
    const mine = current.recipes[r.id];
    if (!mine) added.push(r);
    else if (JSON.stringify(mine) === JSON.stringify(r)) same.push(r);
    else changed.push({ mine, theirs: r });
  }
  return { added, same, changed };
}

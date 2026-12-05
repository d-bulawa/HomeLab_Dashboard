// Recipes from the Körbchen app. Körbchen has no export without a paid account, so
// import/koerbchen-export.js (run in the browser console on the signed-in Körbchen web
// app) reads the user's own recipe documents and saves them as one JSON file:
//   { format: "koerbchen-dump", version: 1, exported, recipes: [doc], photos: { docId: dataUrl } }
// A doc is Körbchen's Firestore recipe as stored, timestamps as ISO strings:
//   { id, lang, title, source, dishes, dishesTitle, totalTime, categories: [string],
//     ingredientLists: [{ title, ingredients: [{ id, amount, unit: { id, name }, product: { id, name } }] }],
//     instructions: [{ id, title, text }], nutrition: { calories, fat, carbohydrate, protein },
//     images: [{ url, ... }], createdAt }
// This module turns such a file into a normal book; the archive import (data/archive.js)
// then compares it with the current book like a Mace Meals archive. Ids are derived from
// Körbchen's ids, so importing the same file again finds the recipes unchanged. Pure module.

import { emptyBook, normalizeRecipe } from "./recipe.js";
import { unitFromWord } from "./units.js";
import { detectLang, parseYield, categoryOf } from "./importer.js";

export const KOERBCHEN_FORMAT = "koerbchen-dump";

const str = (v) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const arr = (v) => (Array.isArray(v) ? v : []);
const pos = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);
const safeId = (v) => str(v).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);

/** Unit object ({ id, name }) or text → Mace unit code; unknown units stay as text, with
 *  Körbchen's "Zehe(n)" style written out for the amount ("Stange" / "Stangen"). */
export function unitOf(u, amount = 1) {
  const name = str(u && typeof u === "object" ? u.name : u);
  const id = str(u && typeof u === "object" ? u.id : "");
  if (!name && !id) return "";
  const m = /^(.+?)\((\w{1,3})\)$/.exec(name); // "Zehe(n)" → "Zehe" + "n"
  const one = m ? m[1].trim() : name, many = m ? one + m[2] : name;
  return unitFromWord(name) || unitFromWord(one) || unitFromWord(many) || unitFromWord(id) || (amount > 1 ? many : one) || id;
}

// Words Körbchen keeps as a unit that are really about the amount
const AMOUNT_WORDS = /^(etwas|n\. ?b\.|nach belieben|nach geschmack|some|to taste)$/i;
const OPTIONAL_WORDS = /^(evtl\.?|eventuell|optional|wahlweise)$/i;
// List headings that only say "ingredients" are no group
const PLAIN_LIST = /^(zutaten|ingredients|zutatenliste|(für )?\d+ (personen|portionen|stück))$/i;

/** "Zwiebel, fein gewürfelt" → { name: "Zwiebel", note: "fein gewürfelt" }. */
export function nameNote(product, amount = 1) {
  // Körbchen writes plural endings in brackets: "Karotte(n)", "Ei(er)", "Zwiebel(n), rot"
  const text = str(product && typeof product === "object" ? product.name : product)
    .replace(/([a-zäöüß])\((n|en|e|er|s|nen)\)/gi, (_, c, end) => (amount > 1 ? c + end : c));
  const m = /^([^,(]+?)\s*(?:,\s*(.+)|\((.+)\))$/.exec(text);
  return m ? { name: m[1].trim(), note: (m[2] || m[3] || "").trim() } : { name: text, note: "" };
}

// Körbchen keeps the total time in minutes; very large values are taken as seconds.
const minutes = (v) => { const n = pos(v); return n == null ? null : Math.round(n > 4320 ? n / 60 : n); };

const iso = (v) => { const s = str(v); return s && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : ""; };

/** One Körbchen recipe document → normalized Mace recipe (photo: fileId or null). */
export function fromKoerbchen(doc, { photo = null } = {}) {
  const kid = safeId(doc?.id) || "x";
  const lists = arr(doc?.ingredientLists);
  const ingredients = [];
  lists.forEach((l, li) => {
    const title = str(l?.title).replace(/\s*:$/, "");
    const group = PLAIN_LIST.test(title) ? "" : title;
    arr(l?.ingredients).forEach((i, ii) => {
      const n = pos(i?.amount);
      const { name, note } = nameNote(i?.product, n || 1);
      if (!name) return;
      const word = str(i?.unit && typeof i.unit === "object" ? i.unit.name : i?.unit);
      const ing = { id: `i_kb_${safeId(i?.id) || `${li}_${ii}`}`, group, amount: n == null ? null : { min: n }, unit: unitOf(i?.unit, n || 1), name, note, optional: false };
      if (AMOUNT_WORDS.test(word)) { ing.unit = ""; if (n == null) ing.amount = { text: word }; }
      else if (OPTIONAL_WORDS.test(word)) { ing.unit = ""; ing.optional = true; }
      ingredients.push(ing);
    });
  });
  const steps = arr(doc?.instructions).map((s, si) => ({ id: `s_kb_${safeId(s?.id) || si}`, title: str(s?.title), text: str(s?.text) }))
    .filter((s) => s.text || s.title);
  const title = str(doc?.title);
  const cats = arr(doc?.categories).map(str).filter(Boolean);
  const lang = /^de/i.test(str(doc?.lang)) ? "de" : /^en/i.test(str(doc?.lang)) ? "en"
    : detectLang([title, ...ingredients.map((i) => i.name), ...steps.map((s) => s.text)].join(" "));
  const n = doc?.nutrition && typeof doc.nutrition === "object" ? doc.nutrition : null;
  const nutrition = n ? { kcal: pos(n.calories), protein: pos(n.protein), carbs: pos(n.carbohydrate), fat: pos(n.fat) } : null;
  const dishes = pos(doc?.dishes);
  const created = iso(doc?.createdAt);
  const category = categoryOf(cats, title);
  return normalizeRecipe({
    id: `r_kb_${kid}`, lang, title, source: str(doc?.source),
    category,
    // Körbchen's own categories that are words (not ids) and not the category become tags
    tags: cats.filter((c) => c.length < 30 && /[a-zäöüß]/i.test(c) && !/^[0-9a-f-]{16,}$/i.test(c) && !(category && categoryOf(c) === category)).map((c) => c.toLowerCase()),
    time: { prep: null, cook: null, total: minutes(doc?.totalTime) },
    yield: dishes ? (parseYield(`${dishes} ${str(doc?.dishesTitle)}`) || { amount: dishes, unit: "servings" }) : { amount: 4, unit: "servings" },
    ingredients, steps, photo,
    nutrition: nutrition && Object.values(nutrition).some((v) => v != null) ? nutrition : null,
    created: created || undefined, updated: created || undefined,
  });
}

/** A Körbchen dump → { book, photos: Map(fileId → data URL) } (photos still as data URLs). */
export function bookFromKoerbchen(data) {
  if (data?.format !== KOERBCHEN_FORMAT || !Array.isArray(data.recipes)) throw new Error("Neither a Mace Meals archive nor a Körbchen export.");
  const book = emptyBook();
  const photos = new Map();
  for (const doc of data.recipes) {
    if (!doc || typeof doc !== "object") continue;
    const kid = safeId(doc.id);
    const url = kid && typeof data.photos?.[doc.id] === "string" ? data.photos[doc.id] : "";
    const m = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(url);
    let photo = null;
    if (m) {
      photo = `f_kb_${kid}`;
      book.files[photo] = { id: photo, name: `${kid}.${m[1].split("/")[1].replace("jpeg", "jpg")}`, type: m[1], size: Math.round((url.length - m[0].length) * 0.75) };
      photos.set(photo, url);
    }
    const r = fromKoerbchen(doc, { photo });
    if (r.title || r.ingredients.length || r.steps.length) book.recipes[r.id] = r;
    else if (photo) { delete book.files[photo]; photos.delete(photo); }
  }
  return { book, photos };
}

// The recipe book and its recipes: shape, defaults, groups for the overview, gradients for
// placeholders, durations. Recipes are user data in any language; the words here are UI
// keys (English, translated through the dictionary). Pure module.
//
// book   { schema: 1, recipes: { id: Recipe }, files: { id: { id, name, type, size } },
//          shopping: { id: ShoppingItem } (model/shopping.js), plan: { id: PlanEntry } (model/plan.js) }
// Recipe { id, lang, title, description, category, cuisine, mainIngredient, tags: [],
//          photo: fileId | null, source, time: { prep, cook, total } (minutes or null),
//          level: easy|medium|hard|"", rating: 0-5, favorite, yield: { amount, unit },
//          ingredients: [Ingredient], steps: [Step], notes, nutrition: null | { kcal, protein, carbs, fat },
//          created, updated }
// Ingredient { id, group, amount: { min, max? } | { text } | null, unit, name, aliases: [],
//              note, optional, whole }
// Step { id, title, text (with [word](ing:id) links), minutes, noLink: [] }

import { normalizeItem } from "./shopping.js";
import { normalizeEntry } from "./plan.js";

export const emptyBook = () => ({ schema: 1, recipes: {}, files: {}, shopping: {}, plan: {} });

export const CATEGORIES = ["breakfast", "starters", "soups", "salads", "mains", "sides", "desserts", "baking", "drinks", "basics"];
export const CATEGORY_LABELS = {
  breakfast: "Breakfast", starters: "Starters", soups: "Soups", salads: "Salads", mains: "Mains",
  sides: "Sides", desserts: "Desserts", baking: "Baking", drinks: "Drinks", basics: "Basics",
};
export const LEVELS = { easy: "Easy", medium: "Medium", hard: "Hard" };
export const YIELD_UNITS = {
  servings: ["Serving", "Servings"], pieces: ["Piece", "Pieces"], loaf: ["Loaf", "Loaves"], cake: ["Cake", "Cakes"],
  tray: ["Tray", "Trays"], jar: ["Jar", "Jars"], glass: ["Glass", "Glasses"],
};
export const GROUP_BY = { category: "Category", cuisine: "Cuisine", main: "Main Ingredient", time: "Cooking Time" };
export const TIME_BUCKETS = [["quick", "Under 30 Min"], ["medium", "30 to 60 Min"], ["long", "1 to 2 Hours"], ["extra", "Over 2 Hours"], ["none", "No Time Given"]];

// Calm gradients for photo placeholders (150°, no red): one per category, others by name.
export const PALETTE = {
  honey: ["#F2C14E", "#A86B12"], roast: ["#C08552", "#5E3A1E"], herb: ["#9DBF6B", "#3F6B22"], plum: ["#C48BB4", "#6B2A5C"],
  wheat: ["#E3B878", "#8A5A1C"], sea: ["#6FB3C8", "#1F5E73"], slate: ["#8C9AA6", "#3B4752"], saffron: ["#F4A259", "#7C3A12"],
};
const CATEGORY_GRADIENT = { breakfast: "honey", starters: "herb", soups: "saffron", salads: "herb", mains: "roast", sides: "herb", desserts: "plum", baking: "wheat", drinks: "sea", basics: "slate" };
const ORDER = Object.keys(PALETTE);
export function gradientFor(groupBy, key) {
  if (groupBy === "category" && CATEGORY_GRADIENT[key]) return PALETTE[CATEGORY_GRADIENT[key]];
  let h = 0;
  for (const c of String(key || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[ORDER[h % ORDER.length]];
}

let n = 0;
export const newId = (p) => `${p}_${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newIngredient(over = {}) {
  return { id: newId("i"), group: "", amount: null, unit: "", name: "", aliases: [], note: "", optional: false, whole: false, ...over };
}
export function newStep(over = {}) {
  return { id: newId("s"), title: "", text: "", minutes: null, noLink: [], ...over };
}
export function newRecipe(over = {}) {
  const now = new Date().toISOString();
  return normalizeRecipe({ id: newId("r"), created: now, updated: now, ...over });
}

const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);
const amountOk = (a) => (a && typeof a === "object" ? (typeof a.text === "string" ? { text: a.text } : num(a.min) != null ? (num(a.max) != null && a.max !== a.min ? { min: a.min, max: a.max } : { min: a.min }) : null) : null);

/** Fills in missing fields so old, imported or hand-made data has the full shape. */
export function normalizeRecipe(r) {
  const out = {
    id: str(r.id) || newId("r"),
    lang: r.lang === "en" ? "en" : "de",
    title: str(r.title), description: str(r.description),
    category: str(r.category), cuisine: str(r.cuisine), mainIngredient: str(r.mainIngredient),
    tags: Array.isArray(r.tags) ? r.tags.map(str).filter(Boolean) : [],
    photo: r.photo ? str(r.photo) : null,
    photoCrop: r.photoCrop && typeof r.photoCrop === "object" ? r.photoCrop : null,
    source: str(r.source),
    time: { prep: num(r.time?.prep), cook: num(r.time?.cook), total: num(r.time?.total) },
    level: LEVELS[r.level] ? r.level : "",
    rating: Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0))),
    favorite: !!r.favorite,
    yield: { amount: num(r.yield?.amount) || 4, unit: str(r.yield?.unit) || "servings" },
    ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).map((i) => ({
      id: str(i.id) || newId("i"), group: str(i.group), amount: amountOk(i.amount), unit: str(i.unit), name: str(i.name),
      aliases: Array.isArray(i.aliases) ? i.aliases.map(str).filter(Boolean) : [], note: str(i.note),
      optional: !!i.optional, whole: !!i.whole,
    })),
    steps: (Array.isArray(r.steps) ? r.steps : []).map((s) => ({
      id: str(s.id) || newId("s"), title: str(s.title), text: str(s.text), minutes: num(s.minutes),
      noLink: Array.isArray(s.noLink) ? s.noLink.map(str) : [],
    })),
    notes: str(r.notes),
    nutrition: r.nutrition && typeof r.nutrition === "object" ? { kcal: num(r.nutrition.kcal), protein: num(r.nutrition.protein), carbs: num(r.nutrition.carbs), fat: num(r.nutrition.fat) } : null,
    created: str(r.created) || new Date().toISOString(),
    updated: str(r.updated) || str(r.created) || new Date().toISOString(),
  };
  return out;
}

/** Checks a book from an archive or the server; returns a normalized copy or throws. */
export function validateBook(b) {
  if (!b || typeof b !== "object" || b.schema !== 1 || typeof b.recipes !== "object" || typeof b.files !== "object") throw new Error("Not a recipe book");
  const out = emptyBook();
  for (const [id, r] of Object.entries(b.recipes)) { const n2 = normalizeRecipe({ ...r, id }); out.recipes[n2.id] = n2; }
  for (const [id, f] of Object.entries(b.files)) if (f && typeof f === "object") out.files[id] = { id, name: str(f.name), type: str(f.type), size: num(f.size) || 0 };
  // shopping list and week plan came with version 0.2; older books have neither
  for (const [id, x] of Object.entries(obj(b.shopping))) if (x && typeof x === "object") out.shopping[id] = normalizeItem(x, id);
  for (const [id, e] of Object.entries(obj(b.plan))) if (e && typeof e === "object") out.plan[id] = normalizeEntry(e, id);
  return out;
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export const totalMinutes = (r) => r.time?.total || ((r.time?.prep || 0) + (r.time?.cook || 0)) || null;

export function timeBucket(min) {
  if (!min) return "none";
  if (min < 30) return "quick";
  if (min <= 60) return "medium";
  if (min <= 120) return "long";
  return "extra";
}

/** "45 min", "2 h", "2 h 30" (German: "45 Min.", "2 Std.", "2 Std. 30"). */
export function formatMinutes(m, lang = "en") {
  if (!m && m !== 0) return "";
  const de = lang === "de";
  if (m < 60) return `${m} ${de ? "Min." : "min"}`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} ${de ? "Std." : "h"} ${r}` : `${h} ${de ? "Std." : "h"}`;
}

/** "45", "45 min", "1:30", "1 h 30", "1,5 h", "90 Min." → minutes (null when empty or unreadable). */
export function parseMinutes(s) {
  const t = String(s ?? "").trim().toLowerCase().replace(",", ".");
  if (!t) return null;
  let m = /^(\d+):(\d{1,2})$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+(?:\.\d+)?)\s*(?:h|std\.?|stunden?|hours?|hrs?)\s*(?:(\d+)\s*(?:m|min\.?|minuten?|minutes?)?)?$/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60) + (m[2] ? Number(m[2]) : 0);
  m = /^(\d+)\s*(?:m|min\.?|minuten?|minutes?)?$/.exec(t);
  if (m) return Number(m[1]);
  return null;
}

/** Ingredients in their groups, in list order: [{ name, items }]. */
export function ingredientGroups(r) {
  const out = [];
  for (const i of r.ingredients) {
    let g = out[out.length - 1];
    if (!g || g.name !== i.group) { g = out.find((x) => x.name === i.group) || null; if (!g) { g = { name: i.group, items: [] }; out.push(g); } }
    g.items.push(i);
  }
  return out;
}

/** A copy with new ids (links in the steps follow their ingredients). */
export function duplicateRecipe(r, title) {
  const map = {};
  const ingredients = r.ingredients.map((i) => { const id = newId("i"); map[i.id] = id; return { ...structuredClone(i), id }; });
  const steps = r.steps.map((s) => ({ ...structuredClone(s), id: newId("s"), text: s.text.replace(/\]\(ing:([\w-]+)\)/g, (m, id) => `](ing:${map[id] || id})`) }));
  const now = new Date().toISOString();
  return { ...structuredClone(r), id: newId("r"), title, ingredients, steps, favorite: false, created: now, updated: now };
}

/** Group key(s) of a recipe for a grouping. */
export function groupKey(r, by) {
  if (by === "cuisine") return r.cuisine.trim();
  if (by === "main") return r.mainIngredient.trim();
  if (by === "time") return timeBucket(totalMinutes(r));
  return r.category;
}

/**
 * Recipes in groups for the overview: [{ key, items }] in a fixed order (categories as
 * listed, time buckets short to long, names A to Z, “none” last), recipes A to Z inside.
 */
export function groupRecipes(recipes, by, collator = new Intl.Collator("de")) {
  const map = new Map();
  for (const r of recipes) {
    const k = groupKey(r, by);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  const rank = (k) => {
    if (by === "category") { const i = CATEGORIES.indexOf(k); return i >= 0 ? i : k ? 100 : 1000; }
    if (by === "time") return TIME_BUCKETS.findIndex(([b]) => b === k);
    return k ? 0 : 1000;
  };
  return [...map.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || collator.compare(a, b))
    .map(([key, items]) => ({ key, items: items.sort((x, y) => collator.compare(x.title, y.title)) }));
}

/** Every tag and cuisine in the book, for the filter lists. */
export function vocabulary(recipes) {
  const tags = new Map(), cuisines = new Map();
  for (const r of recipes) {
    for (const t of r.tags) tags.set(t, (tags.get(t) || 0) + 1);
    if (r.cuisine) cuisines.set(r.cuisine, (cuisines.get(r.cuisine) || 0) + 1);
  }
  const sort = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  return { tags: sort(tags), cuisines: sort(cuisines) };
}

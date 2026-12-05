// Search and filters for the overview. Search covers title, description, tags, cuisine,
// main ingredient and every ingredient name and alias, in any word form. "With These
// Ingredients" counts how many of the entered ingredients a recipe uses (part of a word
// counts too, so “Käse” finds “Bergkäse”). Pure module.

import { fold, stem } from "./match.js";
import { totalMinutes } from "./recipe.js";

const WORDS = /[\p{L}\p{N}]+/gu;
const wordsOf = (s) => fold(s).match(WORDS) || [];

export function recipeWords(r, extra = []) {
  const parts = [r.title, r.description, r.cuisine, r.mainIngredient, ...r.tags, ...extra];
  for (const i of r.ingredients) parts.push(i.name, ...(i.aliases || []));
  return wordsOf(parts.join(" "));
}

/** Every query word must start a word of the recipe (or share its stem). */
export function matchesQuery(r, query, extra = []) {
  const q = wordsOf(query);
  if (!q.length) return true;
  const ws = recipeWords(r, extra);
  const stems = new Set(ws.map((w) => stem(w, r.lang)));
  return q.every((x) => ws.some((w) => w.startsWith(x)) || stems.has(stem(x, r.lang)));
}

/** How many of the wanted ingredients the recipe uses. */
export function ingredientHits(r, wanted) {
  const names = r.ingredients.map((i) => [i.name, ...(i.aliases || [])].map(fold).join(" | "));
  const stems = new Set(r.ingredients.flatMap((i) => [i.name, ...(i.aliases || [])].flatMap((n) => wordsOf(n).map((w) => stem(w, r.lang)))));
  let n = 0;
  for (const w of wanted) {
    const f = fold(w).trim();
    if (!f) continue;
    if (names.some((x) => x.includes(f)) || wordsOf(f).every((x) => stems.has(stem(x, r.lang)))) n++;
  }
  return n;
}

/**
 * filters: { query, favorites, maxTime, cuisines: [], tags: [], have: [], haveMode: "all"|"any" }
 * Returns [{ recipe, uses }] (uses = ingredients of “have” found, or null).
 */
export function filterRecipes(recipes, f = {}, extraWords = () => []) {
  const have = (f.have || []).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const r of recipes) {
    if (f.favorites && !r.favorite) continue;
    if (f.maxTime) { const m = totalMinutes(r); if (!m || m > f.maxTime) continue; }
    if (f.cuisines?.length && !f.cuisines.includes(r.cuisine)) continue;
    if (f.tags?.length && !f.tags.every((t) => r.tags.includes(t))) continue;
    if (f.query && !matchesQuery(r, f.query, extraWords(r))) continue;
    let uses = null;
    if (have.length) {
      uses = ingredientHits(r, have);
      if (f.haveMode === "any" ? uses === 0 : uses < have.length) continue;
    }
    out.push({ recipe: r, uses });
  }
  if (have.length && f.haveMode === "any") out.sort((a, b) => b.uses - a.uses);
  return out;
}

export const activeFilterCount = (f) => [f.favorites, f.maxTime, f.cuisines?.length, f.tags?.length, f.have?.filter(Boolean).length].filter(Boolean).length;

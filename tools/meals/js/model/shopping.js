// Shopping list: items shared by everyone who uses the book (book.shopping). A recipe adds
// its ingredients for the chosen servings; the same ingredient in a compatible unit is added
// up with an open item already on the list (200 g + 150 g flour = 350 g; 2 Tbsp + 100 ml
// oil = 130 ml; cups only with cups, pieces only with pieces). Items are sorted into shop
// sections by keywords in German and English. Pure module, tested with node --test.
//
// ShoppingItem { id, name, amount: { min, max? } | { text } | null, unit, note, whole,
//                section ("" = by keywords), done, recipes: [recipeId], added, by }

import { UNITS } from "./units.js";
import { fold, stem } from "./match.js";

export const SECTIONS = [
  ["produce", "Fruit and Vegetables"], ["bakery", "Bread and Baked Goods"], ["dairy", "Dairy and Eggs"],
  ["meat", "Meat and Fish"], ["pantry", "Pantry"], ["spices", "Spices"], ["frozen", "Frozen"],
  ["drinks", "Drinks"], ["other", "Other"],
];
export const SECTION_LABELS = Object.fromEntries(SECTIONS);

// First match wins, so the exceptions come first (coconut milk is not dairy, tomato paste is
// not produce, paprika powder is a spice). Keywords are folded (lower case, umlauts as a/o/u,
// ß as ss) and match anywhere in a word, which finds German compounds (Rindfleisch → fleisch).
const KEYWORDS = [
  ["produce", "bell pepper paprikaschote spitzpaprika chilischote zitronensaft limettensaft lemon juice lime juice"],
  ["pantry", "olivenol olive oil kokosmilch coconut tomatenmark passata tomaten aus der dose dosentomaten tomato paste canned tomato bruhe fond broth stock bouillon essig vinegar sojasosse soy sauce senf mustard ketchup honig honey"],
  ["spices", "paprikapulver paprika powder salz salt pfeffer pepper kreuzkummel kummel cumin zimt cinnamon muskat nutmeg oregano curry kurkuma turmeric chili flakes chiliflocken lorbeer bay leaf vanille vanilla backpulver baking powder natron baking soda hefe yeast gewurz spice nelke clove ingwerpulver"],
  ["frozen", "tiefkuhl gefroren frozen tk-"],
  ["drinks", "wein wine bier beer saft juice mineralwasser sprudel soda"],
  ["dairy", "milch milk sahne cream butter kase cheese parmesan mozzarella feta joghurt yogurt yoghurt quark schmand creme fraiche mascarpone ricotta ei eier egg buttermilch"],
  ["meat", "fleisch meat rind beef schwein pork hahnchen huhn chicken pute turkey hack mince speck bacon schinken ham wurst sausage lachs salmon fisch fish thunfisch tuna garnele shrimp prawn lamm lamb"],
  ["bakery", "brot bread brotchen roll toast baguette tortilla wrap pita"],
  ["produce", "zwiebel onion knoblauch garlic tomate tomato kartoffel potato karotte mohre carrot paprika pepper zucchini aubergine eggplant gurke cucumber salat lettuce spinat spinach kurbis pumpkin squash lauch leek sellerie celery pilz champignon mushroom brokkoli broccoli blumenkohl cauliflower kohl cabbage apfel apple banane banana zitrone lemon limette lime orange beere berry erdbeere strawberry petersilie parsley basilikum basil koriander cilantro coriander schnittlauch chives minze mint thymian thyme rosmarin rosemary ingwer ginger avocado chili frisch fresh kichererbse chickpea bohne bean erbse pea mais corn"],
  ["pantry", "mehl flour zucker sugar nudel pasta spaghetti reis rice ol oil haferflocken oats griess linse lentil nuss nut mandel almond schokolade chocolate kakao cocoa sesam tahini puderzucker starke starch"],
];
const KEYWORD_LIST = KEYWORDS.flatMap(([sec, words]) => splitKeywords(words).map((w) => [w, sec]));
function splitKeywords(s) {
  // multi-word phrases are written with spaces between single words; keep known pairs together
  const pairs = ["bell pepper", "lemon juice", "lime juice", "olive oil", "tomaten aus der dose", "tomato paste", "canned tomato", "soy sauce", "paprika powder", "chili flakes", "bay leaf", "baking powder", "baking soda", "creme fraiche"];
  let rest = ` ${s} `;
  const out = [];
  for (const p of pairs) if (rest.includes(` ${p} `)) { out.push(p); rest = rest.replace(` ${p} `, " "); }
  return [...out, ...rest.trim().split(/\s+/).filter(Boolean)];
}

/** The shop section of an ingredient name (by keywords), "other" when none fits. */
export function sectionOf(name) {
  const f = ` ${fold(name).replace(/[^a-z0-9-]+/g, " ")} `;
  for (const [w, sec] of KEYWORD_LIST) {
    if (w.length <= 3 ? f.includes(` ${w} `) || f.includes(` ${w}s `) || f.includes(` ${w}n `) : f.includes(w)) return sec;
  }
  return "other";
}

// Ingredients that are never bought.
const SKIP = new Set(["wasser", "water", "leitungswasser", "tap water", "warmes wasser", "warm water", "kaltes wasser", "cold water", "eiswasser", "ice water"]);

/** Comparison key of a name: folded words, plural endings off. */
const IRREGULAR = { eier: "ei", eggs: "egg", tomatoes: "tomato", potatoes: "potato", leaves: "leaf", knives: "knife" };
export function itemKey(name) {
  return fold(name).match(/[a-z0-9]+/g)?.map((w) => stem(IRREGULAR[w] || w, "de")).join(" ") || "";
}

const rangeOf = (a) => ({ min: a.min, max: a.max ?? a.min });
const sum = (a, b, k = 1) => {
  const x = rangeOf(a), y = rangeOf(b);
  const min = x.min + y.min * k, max = x.max + y.max * k;
  return max !== min ? { min, max } : { min };
};
const isNum = (a) => a && typeof a.min === "number";

/** Can amounts in unit b be added to an item in unit a? Returns the factor b → a, or null. */
export function unitFactor(a, b) {
  if (a === b) return 1;
  const ua = UNITS[a], ub = UNITS[b];
  if (!ua || !ub || ua.kind === "count" || ub.kind === "count") return null;
  if (a === "cup" || b === "cup") return null; // cups are never converted
  if (ua.kind !== ub.kind) return null;
  return ub.f / ua.f;
}

/**
 * Items for one recipe at a number of servings: optional ingredients and water are left
 * out, amounts are scaled (fixed units such as a pinch are not), whole items round up.
 */
export function itemsFromRecipe(recipe, servings) {
  const factor = servings && recipe.yield?.amount ? servings / recipe.yield.amount : 1;
  const out = [];
  for (const i of recipe.ingredients) {
    if (i.optional || !i.name.trim() || SKIP.has(fold(i.name.trim()))) continue;
    let amount = i.amount ? structuredClone(i.amount) : null;
    if (isNum(amount) && !UNITS[i.unit]?.fixed && factor !== 1) {
      amount = { min: amount.min * factor, ...(amount.max != null ? { max: amount.max * factor } : {}) };
    }
    if (isNum(amount) && (i.whole || UNITS[i.unit]?.whole)) {
      amount = { min: Math.ceil(amount.min - 1e-9), ...(amount.max != null ? { max: Math.ceil(amount.max - 1e-9) } : {}) };
      if (amount.max === amount.min) delete amount.max;
    }
    out.push({ name: i.name.trim(), amount, unit: i.unit || "", note: "", whole: !!i.whole, recipeId: recipe.id });
  }
  return out;
}

/**
 * Adds items to the list (a draft of book.shopping, changed in place). An item merges into an
 * open item with the same name key and a compatible unit; otherwise it becomes a new item.
 * Returns { added, merged } (counts).
 */
export function addItems(shopping, items, { newId, now = new Date().toISOString(), by = "" }) {
  let added = 0, merged = 0;
  for (const it of items) {
    const key = itemKey(it.name);
    const target = key && Object.values(shopping).find((x) => !x.done && itemKey(x.name) === key && canMerge(x, it));
    if (target) {
      mergeInto(target, it);
      if (it.recipeId && !target.recipes.includes(it.recipeId)) target.recipes.push(it.recipeId);
      merged++;
      continue;
    }
    const id = newId("sh");
    shopping[id] = {
      id, name: it.name, amount: it.amount ?? null, unit: it.unit || "", note: it.note || "", whole: !!it.whole,
      section: it.section || "", done: false, recipes: it.recipeId ? [it.recipeId] : [], added: now, by,
    };
    added++;
  }
  return { added, merged };
}

function canMerge(x, it) {
  if (!isNum(x.amount) || !isNum(it.amount)) return true; // "to taste" or no amount: one line is enough
  return unitFactor(x.unit, it.unit) != null;
}
function mergeInto(x, it) {
  if (!isNum(it.amount)) return;
  if (!isNum(x.amount)) { x.amount = structuredClone(it.amount); x.unit = it.unit; return; }
  x.amount = sum(x.amount, it.amount, unitFactor(x.unit, it.unit));
}

/** Items grouped by section in shop order, open before done, A to Z inside. */
export function groupItems(shopping, collator = new Intl.Collator("de")) {
  const groups = new Map(SECTIONS.map(([k]) => [k, []]));
  for (const it of Object.values(shopping)) groups.get(SECTION_LABELS[it.section] ? it.section : sectionOf(it.name)).push(it);
  return [...groups.entries()].filter(([, items]) => items.length).map(([key, items]) => ({
    key, items: items.sort((a, b) => Number(a.done) - Number(b.done) || collator.compare(a.name, b.name)),
  }));
}

export const openCount = (shopping) => Object.values(shopping || {}).filter((x) => !x.done).length;

/** The list as plain text (for copying or sharing): one line per open item, by section. */
export function listText(groups, { label, amountText, nameOf = (it) => it.name }) {
  const lines = [];
  for (const g of groups) {
    const open = g.items.filter((x) => !x.done);
    if (!open.length) continue;
    lines.push(`${label(g.key)}:`);
    for (const it of open) { const a = amountText(it); lines.push(`- ${a ? `${a} ` : ""}${nameOf(it)}${it.note ? `, ${it.note}` : ""}`); }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/** Normalizes one item from storage. */
export function normalizeItem(x, id) {
  const str = (v) => (typeof v === "string" ? v : "");
  let amount = null;
  if (x?.amount && typeof x.amount === "object") {
    if (typeof x.amount.text === "string") amount = { text: x.amount.text };
    else if (typeof x.amount.min === "number" && isFinite(x.amount.min)) amount = typeof x.amount.max === "number" && x.amount.max !== x.amount.min ? { min: x.amount.min, max: x.amount.max } : { min: x.amount.min };
  }
  return {
    id, name: str(x?.name), amount, unit: str(x?.unit), note: str(x?.note), whole: !!x?.whole,
    section: SECTION_LABELS[x?.section] ? x.section : "", done: !!x?.done,
    recipes: Array.isArray(x?.recipes) ? x.recipes.map(String) : [], added: str(x?.added), by: str(x?.by),
  };
}

// Unit catalog. Recipes store a unit code ("g", "tbsp", "bunch") or free text; the label is
// shown in the interface language (Tbsp / EL), so units never depend on the recipe language.
// kind: mass | volume | count. f: grams or millilitres per unit. fixed: never scales.
// Pure module (no DOM), used by the browser and by the unit tests.

export const UNITS = {
  mg: { kind: "mass", f: 0.001, en: "mg", de: "mg" },
  g: { kind: "mass", f: 1, en: "g", de: "g" },
  kg: { kind: "mass", f: 1000, en: "kg", de: "kg" },
  oz: { kind: "mass", f: 28.3495, us: true, en: "oz", de: "oz" },
  lb: { kind: "mass", f: 453.592, us: true, en: "lb", de: "lb" },
  ml: { kind: "volume", f: 1, en: "ml", de: "ml" },
  cl: { kind: "volume", f: 10, en: "cl", de: "cl" },
  dl: { kind: "volume", f: 100, en: "dl", de: "dl" },
  l: { kind: "volume", f: 1000, en: "l", de: "l" },
  tsp: { kind: "volume", f: 4.92892, spoon: true, en: "tsp", de: "TL" },
  tbsp: { kind: "volume", f: 14.7868, spoon: true, en: "Tbsp", de: "EL" },
  floz: { kind: "volume", f: 29.5735, us: true, en: "fl oz", de: "fl oz" },
  cup: { kind: "volume", f: 236.588, us: true, en: ["cup", "cups"], de: ["Tasse", "Tassen"] },
  pinch: { kind: "count", fixed: true, en: ["pinch", "pinches"], de: ["Prise", "Prisen"] },
  dash: { kind: "count", fixed: true, en: ["dash", "dashes"], de: ["Spritzer", "Spritzer"] },
  piece: { kind: "count", en: ["piece", "pieces"], de: ["Stück", "Stück"] },
  bunch: { kind: "count", en: ["bunch", "bunches"], de: ["Bund", "Bund"] },
  clove: { kind: "count", en: ["clove", "cloves"], de: ["Zehe", "Zehen"] },
  can: { kind: "count", whole: true, en: ["can", "cans"], de: ["Dose", "Dosen"] },
  pack: { kind: "count", whole: true, en: ["pack", "packs"], de: ["Päckchen", "Päckchen"] },
  slice: { kind: "count", en: ["slice", "slices"], de: ["Scheibe", "Scheiben"] },
  sprig: { kind: "count", en: ["sprig", "sprigs"], de: ["Zweig", "Zweige"] },
  handful: { kind: "count", en: ["handful", "handfuls"], de: ["Handvoll", "Handvoll"] },
};

/** Codes in the order the editor offers them ("" = no unit). */
export const UNIT_CODES = ["", "g", "kg", "ml", "l", "tsp", "tbsp", "cup", "piece", "pinch", "bunch", "clove", "can", "pack", "slice", "sprig", "handful", "dash", "oz", "lb", "floz", "cl", "dl", "mg"];

// Words that mean a unit, in German and English (lower case).
const ALIASES = {
  mg: ["mg", "milligramm", "milligram", "milligrams"],
  g: ["g", "gr", "gramm", "gram", "grams", "gramme"],
  kg: ["kg", "kilo", "kilogramm", "kilogram", "kilograms"],
  oz: ["oz", "ounce", "ounces", "unze", "unzen"],
  lb: ["lb", "lbs", "pound", "pounds", "pfund"],
  ml: ["ml", "milliliter", "millilitre", "milliliters", "millilitres"],
  cl: ["cl", "zentiliter", "centiliter"],
  dl: ["dl", "deziliter", "deciliter"],
  l: ["l", "liter", "litre", "liters", "litres"],
  tsp: ["tsp", "tl", "teelöffel", "teaspoon", "teaspoons", "tsps"],
  tbsp: ["tbsp", "tbs", "tbsps", "el", "esslöffel", "tablespoon", "tablespoons"],
  floz: ["fl oz", "floz", "fl. oz", "fluid ounce", "fluid ounces"],
  cup: ["cup", "cups", "tasse", "tassen"],
  pinch: ["pinch", "pinches", "prise", "prisen", "msp", "messerspitze", "messerspitzen"],
  dash: ["dash", "dashes", "spritzer", "schuss"],
  piece: ["stück", "stk", "stck", "piece", "pieces", "pc", "pcs"],
  bunch: ["bund", "bunch", "bunches", "bd"],
  clove: ["zehe", "zehen", "clove", "cloves"],
  can: ["dose", "dosen", "can", "cans", "tin", "tins"],
  pack: ["päckchen", "pck", "pck.", "packung", "packungen", "pack", "packs", "packet", "packets"],
  slice: ["scheibe", "scheiben", "slice", "slices"],
  sprig: ["zweig", "zweige", "sprig", "sprigs"],
  handful: ["handvoll", "handful", "handfuls"],
};
const BY_WORD = new Map();
for (const [code, words] of Object.entries(ALIASES)) for (const w of words) BY_WORD.set(w, code);

/** "EL" → "tbsp", "Tassen" → "cup"; unknown words → null. */
export function unitFromWord(word) {
  return BY_WORD.get(String(word || "").trim().toLowerCase().replace(/\.$/, "")) || null;
}

/** Label of a unit code (or free unit text) for an amount in a language. */
export function unitLabel(code, lang = "en", amount = 1) {
  if (!code) return "";
  const u = UNITS[code];
  if (!u) return code;
  const v = u[lang === "de" ? "de" : "en"];
  if (!Array.isArray(v)) return v;
  return amount > 1 ? v[1] : v[0];
}

export const isKnownUnit = (code) => !!UNITS[code];

// Amounts: parsing what people type ("1½", "1/2", "2-3", "1,5", "nach Geschmack"), scaling
// to another number of servings, converting between metric and US units, rounding per unit
// and formatting (fractions for spoons, cups, ounces and pieces; decimals with the interface
// language's separator for grams and millilitres). Pure module, tested with node --test.

import { UNITS, unitLabel, unitFromWord } from "./units.js";

const VULGAR = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875, "⅕": 0.2, "⅖": 0.4, "⅗": 0.6, "⅘": 0.8, "⅙": 1 / 6, "⅚": 5 / 6 };
const VULGAR_RE = /[¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]/;

/** One number: "2", "2.5", "2,5", "½", "1½", "1 ½", "1/2", "1 1/2", "1⁄2". null when it is not one. */
export function parseNumber(str) {
  let s = String(str ?? "").trim().replace(/⁄/g, "/");
  if (!s) return null;
  let m = /^(\d+)?\s*([¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚])$/.exec(s);
  if (m) return (m[1] ? Number(m[1]) : 0) + VULGAR[m[2]];
  m = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (m) { const d = Number(m[3]); if (!d) return null; return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / d; }
  m = /^(\d+(?:[.,]\d+)?|[.,]\d+)$/.exec(s);
  if (m) return Number(m[1].replace(",", "."));
  return null;
}

const APPROX = /^(?:ca\.?|circa|etwa|ungefähr|approx\.?|about|around|~)\s*/i;

/**
 * What the amount field holds:
 *   "" → null; "2" → { min: 2 }; "2-3", "2 bis 3", "2 to 3" → { min: 2, max: 3 };
 *   anything else ("nach Geschmack", "a pinch", "etwas") → { text } (never scales).
 */
export function parseAmount(str) {
  const s = String(str ?? "").trim().replace(APPROX, "");
  if (!s) return null;
  const single = parseNumber(s);
  if (single != null) return { min: single };
  const m = /^(.+?)\s*(?:-|–|—|bis|to|or|oder)\s*(.+)$/i.exec(s);
  if (m) {
    const a = parseNumber(m[1]), b = parseNumber(m[2]);
    if (a != null && b != null) return a === b ? { min: a } : { min: Math.min(a, b), max: Math.max(a, b) };
  }
  return { text: String(str).trim() };
}

/** The amount as the editor shows it again ("1.5" / "1,5", "2-3"; text unchanged). */
export function amountInput(amount, lang = "en") {
  if (!amount) return "";
  if (amount.text) return amount.text;
  const n = (v) => decimal(v, lang, 3);
  return amount.max != null ? `${n(amount.min)}-${n(amount.max)}` : n(amount.min);
}

// ── formatting ──

const FRACTIONS = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];

/** Rounds to the nearest fraction in steps (eighths only when allowed), returns { value, text }. */
export function toFraction(x, { eighths = false } = {}) {
  const set = FRACTIONS.filter(([v]) => eighths || v !== 1 / 8);
  let whole = Math.floor(x + 1e-9), rest = x - whole, best = set[0];
  for (const c of set) if (Math.abs(c[0] - rest) < Math.abs(best[0] - rest) - 1e-9) best = c;
  if (best[0] === 1) { whole += 1; best = set[0]; }
  const value = whole + best[0];
  const text = whole && best[1] ? `${whole}${best[1]}` : best[1] || String(whole);
  return { value, text };
}

/** Plain decimal in the interface language: 1.5 / 1,5; at most `digits` decimals, no trailing zeros. */
export function decimal(x, lang = "en", digits = 2) {
  const f = 10 ** digits;
  const v = Math.round(x * f) / f;
  return String(v).replace(".", lang === "de" ? "," : ".");
}

// ── rounding ──

/** Grams and millilitres: <1 → 0.1, <10 → 1 (0.5 under 5), <100 → 5, <1000 → 10, else 25. */
export function roundMetric(v) {
  if (v <= 0) return 0;
  if (v < 1) return Math.round(v * 10) / 10 || 0.1;
  if (v < 5) return Math.round(v * 2) / 2;
  const step = v < 10 ? 1 : v < 100 ? 5 : v < 1000 ? 10 : 25;
  return Math.round(v / step) * step;
}

// ── conversion ──

/**
 * Picks the unit and value to show. system: "metric" | "us".
 * Metric shows grams and millilitres (spoons stay spoons); US shows ounces, pounds, cups and
 * spoons. With a density (g per ml) weights may become cups in US and cups grams in metric.
 */
export function convert(value, unit, system, density = null) {
  const u = UNITS[unit];
  if (!u || u.kind === "count") return { value, unit };
  const base = value * u.f; // g or ml
  if (system === "us") {
    if (u.spoon || unit === "cup" || unit === "floz") return spoonsUp(base, unit === "floz" ? "cup" : unit);
    if (u.kind === "mass") {
      if (density) return volumeUs(base / density);
      const oz = base / UNITS.oz.f;
      return oz >= 15.75 ? { value: oz / 16, unit: "lb" } : { value: oz, unit: "oz" };
    }
    return volumeUs(base);
  }
  // metric
  if (u.spoon) return spoonsUp(base, unit, false);
  if (u.kind === "volume" && u.us) return density ? metric(base * density, "g") : metric(base, "ml");
  return metric(base, u.kind === "mass" ? "g" : "ml");
}
function metric(base, unit) {
  return { value: base, unit };
}
function volumeUs(ml) {
  if (ml < 14.7868 * 0.875) return { value: ml / UNITS.tsp.f, unit: "tsp" };
  if (ml < 59) return { value: ml / UNITS.tbsp.f, unit: "tbsp" };
  return { value: ml / UNITS.cup.f, unit: "cup" };
}
/** tsp → Tbsp from 3 tsp; Tbsp → cup from 4 Tbsp (US only). */
function spoonsUp(ml, unit, us = true) {
  if (unit === "tsp" && ml >= UNITS.tbsp.f - 0.01) unit = "tbsp";
  if (us && unit === "tbsp" && ml >= UNITS.cup.f / 4 - 0.01) unit = "cup";
  if (us && unit === "cup" && ml < UNITS.cup.f / 4 - 0.01) unit = ml < UNITS.tbsp.f - 0.01 ? "tsp" : "tbsp";
  return { value: ml / UNITS[unit].f, unit };
}

/** Rounds and writes one value in a unit (not grams or millilitres, see formatValues). */
export function formatValue(value, unit, { lang = "en", whole = false } = {}) {
  const u = UNITS[unit];
  if (unit === "mg") return { value: Math.round(value), text: String(Math.round(value)) };
  if (unit === "cl" || unit === "dl") return { value, text: decimal(value, lang, 1) };
  if (unit === "oz") return value >= 4 ? toFraction(Math.round(value * 2) / 2) : toFraction(value);
  if (unit === "lb") return toFraction(value);
  if (whole || u?.whole) { const r = Math.max(1, Math.round(value)); return { value: r, text: String(r) }; }
  if (!u || u.kind === "count") {
    // pieces: halves (quarters below one), never zero
    const r = value < 1 ? toFraction(value) : toFraction(Math.round(value * 2) / 2);
    return r.value ? r : toFraction(0.25);
  }
  return toFraction(value, { eighths: unit === "tsp" });
}

/** Several values in one unit (a range): grams and millilitres switch to kg and l together. */
export function formatValues(values, unit, opts = {}) {
  const lang = opts.lang || "en";
  if (unit === "kg" || unit === "l") { values = values.map((v) => v * 1000); unit = unit === "kg" ? "g" : "ml"; }
  if (unit === "g" || unit === "ml") {
    const r = values.map(roundMetric);
    if (Math.max(...r) >= 1000) return { unit: unit === "g" ? "kg" : "l", parts: r.map((v) => ({ value: v / 1000, text: decimal(v / 1000, lang, 2) })) };
    return { unit, parts: r.map((v) => ({ value: v, text: decimal(v, lang, 1) })) };
  }
  return { unit, parts: values.map((v) => formatValue(v, unit, opts)) };
}

/**
 * Text of an ingredient's amount for a factor (servings ÷ base) and a unit system.
 * ing: { amount: { min, max } | { text } | null, unit, whole?, density? }
 * Returns { text, qty, unit, scaled, converted, fixed, original }: text = "1½ tsp",
 * original = the amount as written ("1 tsp"), for the tooltip.
 */
export function displayAmount(ing, { factor = 1, system = "metric", lang = "en" } = {}) {
  const a = ing.amount;
  const original = originalText(ing, lang);
  const known = !!UNITS[ing.unit];
  if (!a || a.text) {
    const text = a?.text || (known ? unitLabel(ing.unit, lang, 1) : ing.unit || "");
    return { text, qty: a?.text || "", unit: "", scaled: false, converted: false, fixed: true, original };
  }
  const fixed = !!UNITS[ing.unit]?.fixed;
  const k = fixed ? 1 : factor;
  const vals = a.max != null ? [a.min, a.max] : [a.min];
  const conv = vals.map((v) => convert(v * k, ing.unit, system, ing.density || null));
  // a range shows in one unit, the one of its larger end
  const unit = conv[conv.length - 1].unit;
  const inUnit = conv.map((c) => (c.unit === unit || !UNITS[c.unit] ? c.value : (c.value * UNITS[c.unit].f) / UNITS[unit].f));
  const f = formatValues(inUnit, unit, { lang, whole: ing.whole });
  const texts = f.parts.map((p) => p.text);
  const qty = texts.length > 1 && texts[0] !== texts[1] ? `${texts[0]}–${texts[1]}` : texts[0];
  const top = f.parts[f.parts.length - 1].value;
  const label = known ? unitLabel(f.unit, lang, top) : ing.unit || "";
  const converted = known && UNITS[ing.unit].kind !== "count" && f.unit !== ing.unit && !(ing.unit === "kg" && f.unit === "g") && !(ing.unit === "l" && f.unit === "ml") && !(ing.unit === "g" && f.unit === "kg") && !(ing.unit === "ml" && f.unit === "l");
  return { text: label ? `${qty} ${label}` : qty, qty, unit: label, scaled: k !== 1, converted, fixed, original };
}

/** The amount as written in the recipe, in the interface language's number format. */
export function originalText(ing, lang = "en") {
  const a = ing.amount;
  const label = (n) => (UNITS[ing.unit] ? unitLabel(ing.unit, lang, n) : ing.unit || "");
  if (!a) return label(1);
  if (a.text) return a.text;
  const n = (v) => (UNITS[ing.unit] && ["g", "ml", "kg", "l", "cl", "dl", "mg"].includes(ing.unit) ? decimal(v, lang, 2) : toFraction(v, { eighths: true }).text);
  const q = a.max != null ? `${n(a.min)}–${n(a.max)}` : n(a.min);
  const l = label(a.max ?? a.min);
  return l ? `${q} ${l}` : q;
}

/**
 * One ingredient line as typed or imported: "200 g Mehl, gesiebt", "2-3 EL Olivenöl",
 * "1 Prise Salz", "Salz und Pfeffer nach Geschmack", "3 Zwiebeln (in Ringe geschnitten)".
 * Returns { amount, unit, name, note }.
 */
export function parseLine(line) {
  let s = String(line || "").trim().replace(/\s+/g, " ");
  let note = "";
  const paren = /\s*\(([^)]*)\)\s*$/.exec(s);
  if (paren) { note = paren[1].trim(); s = s.slice(0, paren.index).trim(); }
  const comma = s.indexOf(",");
  if (comma > 0) { note = [s.slice(comma + 1).trim(), note].filter(Boolean).join(", "); s = s.slice(0, comma).trim(); }
  const toTaste = /\s+(nach Geschmack|to taste|optional)$/i.exec(s);
  let amountText = "";
  if (toTaste) { amountText = toTaste[1]; s = s.slice(0, toTaste.index).trim(); }
  // leading amount: number, fraction, range
  const NUM = "(?:\\d+(?:[.,]\\d+)?(?:\\s+\\d+\\s*/\\s*\\d+|\\s*/\\s*\\d+)?\\s*[¼½¾⅓⅔⅛⅜⅝⅞]?|[¼½¾⅓⅔⅛⅜⅝⅞])";
  const m = new RegExp(`^(?:ca\\.?\\s*|etwa\\s*|about\\s*)?(${NUM}(?:\\s*(?:-|–|bis|to)\\s*${NUM})?)\\s*(.*)$`, "i").exec(s);
  let amount = null, unit = "", rest = s;
  if (m && VULGAR_RE.test(m[1]) || (m && /\d/.test(m[1]))) {
    amount = parseAmount(m[1]);
    rest = m[2];
    // unit: one word, or "fl oz"
    const two = /^(fl\.?\s*oz)\b\.?\s*(.*)$/i.exec(rest);
    const one = /^([A-Za-zÄÖÜäöüß]+\.?)\s+(.*)$/.exec(rest);
    if (two) { unit = "floz"; rest = two[2]; }
    else if (one && unitFromWord(one[1])) { unit = unitFromWord(one[1]); rest = one[2]; }
  }
  if (amountText) amount = amount || { text: amountText };
  return { amount, unit, name: rest.trim(), note };
}

// ── temperatures in step text ──

/** °C ↔ °F. To °F: nearest 25 from 250 °F (oven dials), else 5. To °C: nearest 10 from 100 °C, else 1. */
export function convertTemp(v, from) {
  if (from === "C") { const f = v * 9 / 5 + 32; return f >= 250 ? Math.round(f / 25) * 25 : Math.round(f / 5) * 5; }
  const c = (v - 32) * 5 / 9;
  return c >= 100 ? Math.round(c / 10) * 10 : Math.round(c);
}

const TEMP_RE = /(\d{2,3})(?:\s*(?:-|–|bis|to)\s*(\d{2,3}))?\s*(?:°\s*([CF])\b|Grad(?:\s+Celsius)?\b|degrees?\s+([CF])\b|degrees?\s+(Celsius|Fahrenheit)\b)/gi;

/**
 * Splits text into plain parts and temperatures, converted to the system:
 * [{ text }, { text: "390 °F", original: "200 °C", temp: true }]
 */
export function convertTemps(text, system) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(TEMP_RE)) {
    const scale = (m[3] || m[4] || (m[5] ? m[5][0] : "C")).toUpperCase();
    const want = system === "us" ? "F" : "C";
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (scale === want) out.push({ text: m[0] });
    else {
      const a = convertTemp(Number(m[1]), scale), b = m[2] ? convertTemp(Number(m[2]), scale) : null;
      out.push({ text: `${b != null ? `${a}–${b}` : a} °${want}`, original: m[0], temp: true });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// Recipe import. Most recipe websites embed the recipe as schema.org JSON-LD
// (<script type="application/ld+json"> with "@type": "Recipe"); fromHtml reads that and
// falls back to the page's text. fromText reads a recipe pasted as plain text (headings
// such as "Zutaten" / "Ingredients" and "Zubereitung" / "Instructions", or else ingredient
// lines first and steps after). The result is a normal recipe for the editor; the photo
// address is returned separately (the server or the browser loads it). Pure module.

import { newRecipe, newIngredient, newStep, YIELD_UNITS } from "./recipe.js";
import { parseLine, parseNumber } from "./quantity.js";

// ── text helpers ──

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", frac12: "½", frac14: "¼", frac34: "¾", deg: "°", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", eacute: "é", egrave: "è" };
export function decodeEntities(s) {
  return String(s ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENTITIES[e] ?? m;
  });
}
/** Text from a bit of HTML: tags out, entities decoded, white space tidied. */
export function cleanText(s) {
  return decodeEntities(String(s ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}
const one = (v) => (Array.isArray(v) ? v[0] : v);
const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

const DE_WORDS = /\b(und|mit|der|die|das|den|dem|ein|eine|einen|für|zum|zur|nach|bis|minuten|geben|lassen|etwas|prise|esslöffel|teelöffel)\b/gi;
const EN_WORDS = /\b(and|with|the|a|an|for|to|until|minutes|add|let|some|pinch|tablespoons?|teaspoons?|cups?)\b/gi;
/** "de" or "en" by counting common words. */
export function detectLang(text) {
  const s = String(text || "");
  return (s.match(DE_WORDS)?.length || 0) >= (s.match(EN_WORDS)?.length || 0) ? "de" : "en";
}

/** ISO 8601 duration ("PT1H30M", "P0DT0H45M") or plain minutes → minutes; null when none. */
export function isoMinutes(v) {
  if (typeof v === "number" && isFinite(v)) return Math.round(v);
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(v || "").trim());
  if (!m) return null;
  const min = Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) + Math.round(Number(m[4] || 0) / 60);
  return min > 0 ? Math.round(min) : null;
}

const YIELD_WORDS = [
  [/portion|serving|person|people|personen|serves/i, "servings"], [/stück|stueck|piece|pcs|cookies|muffins|kekse/i, "pieces"],
  [/laib|loaf|loaves/i, "loaf"], [/kuchen|cake/i, "cake"], [/blech|tray/i, "tray"], [/glas|gläser|jar/i, "jar"],
];
/** "4 Portionen", "Serves 6", "12 cookies", ["4", "4 servings"] → { amount, unit }. */
export function parseYield(v) {
  for (const s of list(v).map((x) => cleanText(x))) {
    const m = /(\d+(?:[.,]\d+)?)/.exec(s);
    if (!m) continue;
    const amount = parseNumber(m[1]);
    if (!amount) continue;
    const unit = YIELD_WORDS.find(([re]) => re.test(s))?.[1] || "servings";
    return { amount, unit: YIELD_UNITS[unit] ? unit : "servings" };
  }
  return null;
}

const CATEGORY_WORDS = [
  ["breakfast", /frühstück|breakfast|brunch/i], ["starters", /vorspeise|starter|appetizer|snack/i], ["soups", /suppe|eintopf|soup|stew/i],
  ["salads", /salat|salad/i], ["desserts", /dessert|nachspeise|nachtisch|pudding/i], ["baking", /backen|kuchen|gebäck|brot|bread|cake|baking|cookie|torte/i],
  ["drinks", /getränk|drink|cocktail|smoothie|beverage/i], ["sides", /beilage|side/i], ["basics", /grundrezept|sauce|soße|dip|basic/i],
  ["mains", /hauptgericht|hauptspeise|main|dinner|abendessen|mittagessen|lunch|entree|auflauf|gratin|pasta|nudel|one ?pot|geflügel|hähnchen|rind|schwein|fleisch|fisch|casserole|chicken|beef|pork/i],
];
export function categoryOf(...texts) {
  const s = texts.flat().filter(Boolean).join(" ");
  return CATEGORY_WORDS.find(([, re]) => re.test(s))?.[0] || "";
}

const num = (v) => { const m = /(\d+(?:[.,]\d+)?)/.exec(String(v ?? "")); return m ? Number(m[1].replace(",", ".")) : null; };

function ingredientsOf(lines) {
  const out = [];
  let group = "";
  for (const raw of lines) {
    const line = cleanText(raw).replace(/^[-•*·▢☐]\s*/, "");
    if (!line) continue;
    if (/:$/.test(line) && line.length < 60 && !/\d/.test(line)) { group = line.slice(0, -1).trim(); continue; }
    const p = parseLine(line);
    if (!p.name) continue;
    out.push(newIngredient({ group, amount: p.amount, unit: p.unit, name: p.name, note: p.note }));
  }
  return out;
}

const STEP_NO = /^(?:(?:schritt|step)\s*)?\d{1,2}\s*[.):]\s*|^(?:schritt|step)\s*\d{1,2}\s*[-–:]?\s*/i;
function stepsFromStrings(texts, title = "") {
  return texts.map((s) => cleanText(s).replace(STEP_NO, "").trim()).filter(Boolean).map((text, i) => newStep({ title: i === 0 ? title : "", text }));
}
function stepsOf(instructions) {
  const out = [];
  for (const x of list(instructions)) {
    if (typeof x === "string") {
      const parts = cleanText(x).split(/\n+/);
      out.push(...stepsFromStrings(parts.length > 1 ? parts : cleanText(x).split(/(?<=\.)\s+(?=\d{1,2}\.\s)/)));
    } else if (x && typeof x === "object") {
      const type = list(x["@type"]).join(" ");
      if (/HowToSection/i.test(type)) out.push(...stepsOf(x.itemListElement).map((s, i) => (i === 0 && !s.title ? { ...s, title: cleanText(x.name) } : s)));
      else {
        const text = cleanText(x.text || x.description || x.name || "");
        const name = cleanText(x.name || "");
        if (text) out.push(newStep({ text: text.replace(STEP_NO, ""), title: name && name !== text && name.length < 60 && !text.startsWith(name) ? name : "" }));
      }
    }
  }
  return out;
}

function imageOf(v) {
  for (const x of list(v)) {
    if (typeof x === "string" && /^https?:\/\//i.test(x)) return x;
    if (x && typeof x === "object") { const u = x.url || x.contentUrl || one(x["@id"]); if (typeof u === "string" && /^https?:\/\//i.test(u)) return u; }
  }
  return "";
}

// ── JSON-LD ──

/** Every JSON-LD object in a page (also inside arrays and @graph). */
export function jsonLdNodes(html) {
  const out = [];
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html || "").matchAll(re)) {
    let data;
    try { data = JSON.parse(m[1].trim().replace(/^<!--|-->$/g, "")); } catch { try { data = JSON.parse(decodeEntities(m[1].trim())); } catch { continue; } }
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { out.push(x); if (x["@graph"]) walk(x["@graph"]); } };
    walk(data);
  }
  return out;
}
export const recipeNode = (nodes) => nodes.find((n) => list(n["@type"]).some((t) => /(^|\/)Recipe$/i.test(String(t))));

/** A schema.org Recipe object → { recipe, imageUrl }. */
export function fromSchema(node, { url = "" } = {}) {
  const title = cleanText(node.name || node.headline || "");
  const description = cleanText(node.description || "");
  const ingredients = ingredientsOf(list(node.recipeIngredient || node.ingredients));
  const steps = stepsOf(node.recipeInstructions);
  const lang = /^de/i.test(String(node.inLanguage || "")) ? "de" : /^en/i.test(String(node.inLanguage || "")) ? "en"
    : detectLang([title, description, ...ingredients.map((i) => i.name), ...steps.map((s) => s.text)].join(" "));
  const keywords = (Array.isArray(node.keywords) ? node.keywords : String(node.keywords || "").split(/[,;]/)).map((k) => cleanText(k).toLowerCase()).filter((k) => k && k.length < 30);
  const cats = list(node.recipeCategory).map(cleanText);
  const nut = node.nutrition && typeof node.nutrition === "object" ? node.nutrition : null;
  const nutrition = nut ? { kcal: num(nut.calories), protein: num(nut.proteinContent), carbs: num(nut.carbohydrateContent), fat: num(nut.fatContent) } : null;
  const prep = isoMinutes(node.prepTime), cook = isoMinutes(node.cookTime), total = isoMinutes(node.totalTime);
  const recipe = newRecipe({
    lang, title, description, source: url,
    category: categoryOf(cats, title), cuisine: cleanText(one(node.recipeCuisine) || ""),
    tags: [...new Set(keywords)].slice(0, 8),
    time: { prep, cook, total: total && total !== (prep || 0) + (cook || 0) ? total : null },
    yield: parseYield(node.recipeYield) || { amount: 4, unit: "servings" },
    ingredients, steps,
    nutrition: nutrition && Object.values(nutrition).some((v) => v != null) ? nutrition : null,
  });
  return { recipe, imageUrl: imageOf(node.image) };
}

// ── plain text ──

const H_ING = /^(zutaten|ingredients|you will need|das brauchst du|einkaufsliste)\b[^a-z]*$/i;
const H_STEPS = /^(zubereitung|anleitung|so geht'?s|instructions|directions|method|preparation|steps|schritte)\b[^a-z]*$/i;
const H_YIELD = /^(?:für|for|serves|ergibt|makes|yield)\b.*\d|^\d+\s*(?:portionen|personen|servings|people)\b/i;

/** A recipe pasted as text → { recipe }. */
export function fromText(text, { url = "" } = {}) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  const firstIdx = lines.findIndex(Boolean);
  let title = firstIdx >= 0 && lines[firstIdx].length <= 90 && !H_ING.test(lines[firstIdx]) ? lines[firstIdx] : "";
  const body = lines.slice(title ? firstIdx + 1 : 0);
  let yld = null;
  const ing = [], steps = [], intro = [];
  let mode = "";
  for (const l of body) {
    if (!l) { if (mode === "steps") steps.push(""); else if (!mode) intro.push(""); continue; }
    if (H_ING.test(l)) { mode = "ing"; continue; }
    if (H_STEPS.test(l)) { mode = "steps"; continue; }
    if (!yld && H_YIELD.test(l) && l.length < 60) { yld = parseYield(l); if (mode !== "steps") continue; }
    if (mode === "ing") ing.push(l);
    else if (mode === "steps") steps.push(l);
    else intro.push(l);
  }
  if (!ing.length && !steps.length) {
    // no headings: ingredient-like lines first, the rest are steps
    let i = 0;
    for (; i < intro.length; i++) {
      const l = intro[i];
      if (!l) continue;
      const p = parseLine(l.replace(/^[-•*]\s*/, ""));
      const looks = (p.amount || /^[-•*]/.test(l) || (l.length < 40 && !/[.!?]$/.test(l))) && l.length < 80;
      if (!looks) break;
      ing.push(l);
    }
    steps.push(...intro.slice(i));
    intro.length = 0;
  }
  // steps: blank lines or numbers separate them; lines without either belong together
  const merged = [];
  let cur = "";
  for (const l of steps) {
    if (!l) { if (cur) merged.push(cur); cur = ""; continue; }
    if (STEP_NO.test(l) && cur) { merged.push(cur); cur = l; continue; }
    cur = cur ? `${cur} ${l}` : l;
  }
  if (cur) merged.push(cur);
  const ingredients = ingredientsOf(ing);
  const stepList = stepsFromStrings(merged);
  const description = intro.filter(Boolean).join(" ").slice(0, 400);
  const lang = detectLang([title, description, text].join(" "));
  return { recipe: newRecipe({ lang, title, description, source: url, category: categoryOf(title), yield: yld || { amount: 4, unit: "servings" }, ingredients, steps: stepList }) };
}

/** A web page → { recipe, imageUrl, found: "schema" | "text" }. */
export function fromHtml(html, { url = "" } = {}) {
  const node = recipeNode(jsonLdNodes(html));
  if (node) return { ...fromSchema(node, { url }), found: "schema" };
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const text = cleanText(body.replace(/<(script|style|nav|header|footer|aside|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ""));
  const ogImage = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] || "";
  const titleTag = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "");
  const res = fromText(text, { url });
  if (titleTag && (!res.recipe.title || res.recipe.title.length > 80)) res.recipe.title = titleTag.split(/\s[|–-]\s/)[0];
  return { ...res, imageUrl: /^https?:\/\//.test(ogImage) ? decodeEntities(ogImage) : "", found: "text" };
}

/** Does pasted content look like HTML (page source) rather than recipe text? */
export const looksLikeHtml = (s) => /<(html|head|body|script|div|p)\b/i.test(String(s || "").slice(0, 5000));


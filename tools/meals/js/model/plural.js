// Singular or plural for counted ingredients: "1 Zwiebel" / "3 Zwiebeln", "1 egg" / "2 eggs",
// following the amount shown (after scaling). Only names counted without a unit (or in
// "Stück"/pieces) change; "400 g Kartoffeln" or "2 Dosen Tomaten" stay as written. The name
// is changed at its last word, and compounds at their end ("Paprikaschote" → "Paprikaschoten",
// "Walnuss" → "Walnüsse"). Words not in the lists stay as written: add missing words to the
// lists rather than rules. The stored name is never changed. Pure module.

// [singular, plural]; longer entries win, so compounds of short words are safe
const DE = [
  ["Ei", "Eier"], ["Eigelb", "Eigelb"], ["Eiweiß", "Eiweiß"], ["Zwiebel", "Zwiebeln"], ["Kartoffel", "Kartoffeln"],
  ["Möhre", "Möhren"], ["Karotte", "Karotten"], ["Tomate", "Tomaten"], ["Schote", "Schoten"], ["Zehe", "Zehen"],
  ["Gurke", "Gurken"], ["Zitrone", "Zitronen"], ["Limette", "Limetten"], ["Banane", "Bananen"], ["Orange", "Orangen"],
  ["Mandarine", "Mandarinen"], ["Birne", "Birnen"], ["Apfel", "Äpfel"], ["Pflaume", "Pflaumen"], ["Zwetschge", "Zwetschgen"],
  ["Aprikose", "Aprikosen"], ["Pfirsich", "Pfirsiche"], ["Nektarine", "Nektarinen"], ["Kiwi", "Kiwis"], ["Mango", "Mangos"],
  ["Avocado", "Avocados"], ["Feige", "Feigen"], ["Dattel", "Datteln"], ["Olive", "Oliven"], ["Kirsche", "Kirschen"],
  ["Erdbeere", "Erdbeeren"], ["Beere", "Beeren"], ["Nuss", "Nüsse"], ["Mandel", "Mandeln"], ["Kastanie", "Kastanien"],
  ["Aubergine", "Auberginen"], ["Artischocke", "Artischocken"], ["Schalotte", "Schalotten"], ["Chili", "Chilis"],
  ["Peperoni", "Peperoni"], ["Paprika", "Paprika"], ["Zucchini", "Zucchini"], ["Kohlrabi", "Kohlrabi"], ["Radieschen", "Radieschen"],
  ["Rübe", "Rüben"], ["Knolle", "Knollen"], ["Stange", "Stangen"], ["Champignon", "Champignons"], ["Pilz", "Pilze"],
  ["Blatt", "Blätter"], ["Kugel", "Kugeln"], ["Spalte", "Spalten"], ["Scheibe", "Scheiben"], ["Filet", "Filets"],
  ["Kotelett", "Koteletts"], ["Steak", "Steaks"], ["Schnitzel", "Schnitzel"], ["Keule", "Keulen"], ["Schenkel", "Schenkel"],
  ["Frikadelle", "Frikadellen"], ["Wurst", "Würste"], ["Würstchen", "Würstchen"], ["Brötchen", "Brötchen"], ["Semmel", "Semmeln"],
  ["Brezel", "Brezeln"], ["Waffel", "Waffeln"], ["Tortilla", "Tortillas"], ["Wrap", "Wraps"], ["Becher", "Becher"],
  ["Garnele", "Garnelen"], ["Muschel", "Muscheln"], ["Forelle", "Forellen"], ["Sardelle", "Sardellen"],
];
const EN = [
  ["egg", "eggs"], ["egg yolk", "egg yolks"], ["onion", "onions"], ["potato", "potatoes"], ["tomato", "tomatoes"],
  ["carrot", "carrots"], ["clove", "cloves"], ["lemon", "lemons"], ["lime", "limes"], ["banana", "bananas"],
  ["apple", "apples"], ["pear", "pears"], ["orange", "oranges"], ["peach", "peaches"], ["plum", "plums"], ["apricot", "apricots"],
  ["mango", "mangoes"], ["avocado", "avocados"], ["fig", "figs"], ["date", "dates"], ["olive", "olives"], ["cherry", "cherries"],
  ["strawberry", "strawberries"], ["berry", "berries"], ["nut", "nuts"], ["almond", "almonds"], ["shallot", "shallots"],
  ["chili", "chilies"], ["chilli", "chillies"], ["pepper", "peppers"], ["zucchini", "zucchini"], ["courgette", "courgettes"],
  ["eggplant", "eggplants"], ["aubergine", "aubergines"], ["mushroom", "mushrooms"], ["leaf", "leaves"], ["stalk", "stalks"],
  ["sprig", "sprigs"], ["slice", "slices"], ["fillet", "fillets"], ["filet", "filets"], ["breast", "breasts"], ["thigh", "thighs"],
  ["chop", "chops"], ["steak", "steaks"], ["sausage", "sausages"], ["roll", "rolls"], ["bun", "buns"], ["tortilla", "tortillas"],
  ["wrap", "wraps"], ["radish", "radishes"], ["shrimp", "shrimp"], ["prawn", "prawns"], ["scallion", "scallions"], ["leek", "leeks"],
];

const byLength = (list) => [...list].sort((a, b) => b[0].length - a[0].length);
const LISTS = { de: byLength(DE), en: byLength(EN) };

/** Units under which the name itself is counted. */
const COUNTED = new Set(["", "piece"]);

function swap(word, list, many) {
  const lower = word.toLowerCase();
  for (const [one, more] of list) {
    for (const [from, to] of [[more, many ? more : one], [one, many ? more : one]]) {
      const f = from.toLowerCase();
      if (!lower.endsWith(f)) continue;
      const prefix = word.slice(0, word.length - f.length);
      // a whole word (or after a hyphen) keeps its first letter's case; the end of a compound is lower case
      const whole = !prefix || /[-\s]$/.test(prefix);
      if (f.length <= 3 && !whole) continue; // "Ei", not the end of "Brei"
      const first = word[prefix.length];
      const out = whole && first === first.toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to.toLowerCase();
      return prefix + out;
    }
  }
  return null;
}

/** The name for a count: plural when more than one, else singular; unknown words unchanged. */
export function inflect(name, count, lang = "de") {
  const text = String(name || "");
  if (count == null || !isFinite(count) || !text) return text;
  const many = count > 1;
  const lists = lang === "en" ? [LISTS.en, LISTS.de] : [LISTS.de, LISTS.en];
  // English entries can be two words ("egg yolk"): try the last two words first
  const words = text.split(" ");
  for (const n of [2, 1]) {
    if (words.length < n) continue;
    const tail = words.slice(-n).join(" ");
    for (const list of lists) {
      const out = swap(tail, list, many);
      if (out != null) return [...words.slice(0, -n), out].join(" ");
    }
  }
  return text;
}

/** The count an ingredient shows (after scaling), or null when its name does not follow it. */
export function countOf(ing, factor = 1) {
  const a = ing?.amount;
  if (!a || a.text || typeof a.min !== "number" || !COUNTED.has(ing.unit || "")) return null;
  return (a.max ?? a.min) * factor;
}

/** An ingredient's (or shopping item's) name for the amount shown. */
export const nameFor = (ing, { factor = 1, lang = "de" } = {}) => inflect(ing?.name, countOf(ing, factor), lang);

// Sample recipe book for ?mock=1 and the tests: German and English recipes that cover the
// special cases: fractions and ranges, "nach Geschmack" / "to taste", a pinch, optional
// ingredients, ingredient groups, aliases, the same word twice (Salz), US units (cups stay
// cups), °C and °F in the text, whole items (eggs), yields other than servings,
// links stored in the text and words matched automatically, recipes with and without photo,
// no time given, nutrition, notes.

import { emptyBook, normalizeRecipe } from "../model/recipe.js";

const A = (v) => (v == null ? null : typeof v === "string" ? { text: v } : Array.isArray(v) ? { min: v[0], max: v[1] } : { min: v });
const I = (id, amount, unit, name, x = {}) => ({ id, amount: A(amount), unit, name, aliases: [], note: "", optional: false, whole: false, group: "", ...x });
const S = (id, title, text, minutes = null, x = {}) => ({ id, title, text, minutes, ...x });
const day = (d) => new Date(Date.UTC(2026, 10, d, 18, 0)).toISOString();

const RECIPES = [
  {
    id: "r_pfannkuchen", lang: "de", title: "Pfannkuchen", description: "Dünne Pfannkuchen wie bei Oma, süß oder herzhaft zu füllen.",
    category: "breakfast", cuisine: "Deutsch", mainIngredient: "Mehl", tags: ["vegetarisch", "schnell", "Kinder"],
    photo: "f_pfannkuchen", time: { prep: 10, cook: 20 }, level: "easy", rating: 5, favorite: true, yield: { amount: 4, unit: "servings" },
    ingredients: [
      I("i_pk_mehl", 250, "g", "Mehl", { aliases: ["Weizenmehl"] }),
      I("i_pk_milch", 500, "ml", "Milch"),
      I("i_pk_eier", 3, "", "Eier", { whole: true, aliases: ["Ei"] }),
      I("i_pk_salz", 1, "pinch", "Salz"),
      I("i_pk_zucker", 1, "tbsp", "Zucker", { optional: true, note: "nur für süße Pfannkuchen" }),
      I("i_pk_butter", "zum Braten", "", "Butter"),
    ],
    steps: [
      S("s_pk_1", "Teig", "[Mehl](ing:i_pk_mehl), [Milch](ing:i_pk_milch), [Eier](ing:i_pk_eier) und eine Prise [Salz](ing:i_pk_salz) glatt rühren. Für süße Pfannkuchen den Zucker dazugeben.", 5),
      S("s_pk_2", "Ruhen", "Den Teig 10 Minuten quellen lassen.", 10),
      S("s_pk_3", "Backen", "Etwas Butter in einer Pfanne erhitzen, eine kleine Kelle Teig hineingeben und von beiden Seiten goldbraun backen. Für jeden Pfannkuchen wieder etwas Butter nehmen.", 20),
    ],
    notes: "Mit Apfelmus, Zimt und Zucker oder herzhaft mit Spinat und Käse.",
    nutrition: { kcal: 390, protein: 15, carbs: 52, fat: 13 }, created: day(1),
  },
  {
    id: "r_kuerbissuppe", lang: "de", title: "Kürbissuppe mit Ingwer", description: "Cremige Hokkaido-Suppe mit Kokosmilch und gerösteten Kernen.",
    category: "soups", cuisine: "Deutsch", mainIngredient: "Kürbis", tags: ["vegan", "Herbst"],
    photo: "f_kuerbis", time: { prep: 15, cook: 30 }, level: "easy", rating: 4, favorite: true, yield: { amount: 4, unit: "servings" },
    ingredients: [
      I("i_ks_kuerbis", 1, "kg", "Hokkaido-Kürbis", { aliases: ["Kürbis"] }),
      I("i_ks_zwiebel", 1, "", "Zwiebel", { whole: true }),
      I("i_ks_ingwer", [2, 3], "cm", "Ingwer", { note: "frisch" }),
      I("i_ks_bruehe", 1, "l", "Gemüsebrühe", { aliases: ["Brühe"] }),
      I("i_ks_kokos", 200, "ml", "Kokosmilch"),
      I("i_ks_sp", "nach Geschmack", "", "Salz und Pfeffer"),
      I("i_ks_kerne", 2, "tbsp", "Kürbiskerne", { group: "Topping", optional: true }),
      I("i_ks_oel", 1, "tsp", "Kürbiskernöl", { group: "Topping", optional: true }),
    ],
    steps: [
      S("s_ks_1", "Vorbereiten", "Den Kürbis waschen, entkernen und in Würfel schneiden, die Schale bleibt dran. Zwiebel und Ingwer fein würfeln.", 15),
      S("s_ks_2", "Kochen", "Zwiebel und Ingwer in etwas Öl andünsten, Kürbiswürfel dazugeben und mit der Brühe ablöschen. Zugedeckt 20 Minuten köcheln.", 25),
      S("s_ks_3", "Pürieren", "Kokosmilch einrühren, fein pürieren und mit Salz und Pfeffer abschmecken.", 5),
      S("s_ks_4", "Anrichten", "Die Kürbiskerne ohne Fett rösten und mit ein paar Tropfen Kürbiskernöl über die Suppe geben."),
    ],
    notes: "Hält sich drei Tage im Kühlschrank und lässt sich gut einfrieren.", created: day(2),
  },
  {
    id: "r_carbonara", lang: "en", title: "Spaghetti Carbonara", description: "The Roman classic: eggs, cheese, guanciale and pepper. No cream.",
    category: "mains", cuisine: "Italian", mainIngredient: "Pasta", tags: ["quick", "classic"],
    photo: "f_carbonara", time: { prep: 10, cook: 15 }, level: "medium", rating: 5, favorite: false, yield: { amount: 4, unit: "servings" },
    ingredients: [
      I("i_cb_spag", 400, "g", "spaghetti", { aliases: ["pasta"] }),
      I("i_cb_guan", 150, "g", "guanciale", { aliases: ["pancetta", "bacon"], note: "or pancetta" }),
      I("i_cb_yolk", 4, "", "egg yolks", { whole: true, aliases: ["yolk"] }),
      I("i_cb_egg", 1, "", "egg", { whole: true }),
      I("i_cb_peco", 100, "g", "Pecorino Romano", { aliases: ["pecorino", "cheese"], note: "finely grated" }),
      I("i_cb_pep", "to taste", "", "black pepper", { aliases: ["pepper"] }),
      I("i_cb_salt", "for the water", "", "salt"),
    ],
    steps: [
      S("s_cb_1", "Water", "Bring a large pot of water to the boil and salt it well.", 10),
      S("s_cb_2", "Guanciale", "Cut the [guanciale](ing:i_cb_guan) into strips and fry slowly until crisp. Take the pan off the heat.", 8),
      S("s_cb_3", "Sauce", "Whisk the egg yolks with the whole egg, most of the cheese and plenty of pepper.", 3),
      S("s_cb_4", "Pasta", "Cook the spaghetti until al dente. Keep a cup of the cooking water.", 9),
      S("s_cb_5", "Together", "Toss the pasta with the guanciale, then off the heat with the egg mixture, adding cooking water until glossy. Serve with the rest of the pecorino."),
    ],
    nutrition: { kcal: 640, protein: 28, carbs: 74, fat: 25 }, source: "Family notebook", created: day(3),
  },
  {
    id: "r_pancakes", lang: "en", title: "Fluffy Buttermilk Pancakes", description: "Thick American pancakes, measured in cups.",
    category: "breakfast", cuisine: "American", mainIngredient: "Flour", tags: ["vegetarian", "weekend"],
    photo: null, time: { prep: 10, cook: 20 }, level: "easy", rating: 4, favorite: false, yield: { amount: 8, unit: "pieces" },
    ingredients: [
      I("i_pc_flour", 1.5, "cup", "all-purpose flour", { aliases: ["flour"] }),
      I("i_pc_sugar", 2, "tbsp", "sugar"),
      I("i_pc_bp", 2, "tsp", "baking powder"),
      I("i_pc_soda", 0.5, "tsp", "baking soda"),
      I("i_pc_salt", 0.25, "tsp", "salt"),
      I("i_pc_bm", 1.25, "cup", "buttermilk"),
      I("i_pc_egg", 1, "", "egg", { whole: true }),
      I("i_pc_butter", 3, "tbsp", "butter", { note: "melted" }),
      I("i_pc_syrup", "to serve", "", "maple syrup", { optional: true }),
    ],
    steps: [
      S("s_pc_1", "Dry", "Whisk flour, sugar, baking powder, baking soda and salt in a large bowl."),
      S("s_pc_2", "Wet", "Whisk the buttermilk, egg and melted butter, pour into the dry mix and stir just until combined. A few lumps are fine.", 5),
      S("s_pc_3", "Cook", "Heat a griddle to about 375 °F. Pour ¼ cup of batter per pancake and flip when bubbles form.", 15),
      S("s_pc_4", "", "Keep warm in a 200 °F oven and serve with maple syrup."),
    ],
    created: day(4),
  },
  {
    id: "r_bananenbrot", lang: "de", title: "Bananenbrot", description: "Saftig, mit sehr reifen Bananen und einer Handvoll Walnüssen.",
    category: "baking", cuisine: "Amerikanisch", mainIngredient: "Banane", tags: ["vegetarisch", "Resteverwertung"],
    photo: "f_bananenbrot", time: { prep: 15, cook: 60 }, level: "easy", rating: 4, favorite: true, yield: { amount: 1, unit: "loaf" },
    ingredients: [
      I("i_bb_banane", [3, 4], "", "sehr reife Bananen", { whole: true, aliases: ["Banane"] }),
      I("i_bb_butter", 100, "g", "weiche Butter", { aliases: ["Butter"] }),
      I("i_bb_zucker", [80, 100], "g", "brauner Zucker", { aliases: ["Zucker"] }),
      I("i_bb_ei", 2, "", "Eier", { whole: true, aliases: ["Ei"] }),
      I("i_bb_mehl", 250, "g", "Mehl"),
      I("i_bb_natron", 1, "tsp", "Natron"),
      I("i_bb_salz", 1, "pinch", "Salz"),
      I("i_bb_nuss", 1, "handful", "Walnüsse", { optional: true, note: "grob gehackt", aliases: ["Walnuss", "Nüsse"] }),
    ],
    steps: [
      S("s_bb_1", "", "Den Ofen auf 180 °C Ober- und Unterhitze vorheizen und eine Kastenform fetten.", 10),
      S("s_bb_2", "", "Die Bananen mit einer Gabel zerdrücken. Butter und Zucker schaumig rühren, die Eier einzeln unterrühren, dann die Bananen."),
      S("s_bb_3", "", "Mehl, Natron und Salz mischen, kurz unterheben und die Walnüsse dazugeben."),
      S("s_bb_4", "Backen", "In die Form füllen und 55 bis 60 Minuten backen. Stäbchenprobe machen.", 60),
    ],
    notes: "Je brauner die Bananen, desto süßer das Brot. Dann eher 80 g Zucker nehmen.", created: day(5),
  },
  {
    id: "r_cookies", lang: "en", title: "Chocolate Chip Cookies", description: "Crisp edges, chewy middle, lots of chocolate.",
    category: "baking", cuisine: "American", mainIngredient: "Chocolate", tags: ["vegetarian", "kids"],
    photo: "f_cookies", time: { prep: 20, cook: 12, total: 45 }, level: "easy", rating: 5, favorite: false, yield: { amount: 24, unit: "pieces" },
    ingredients: [
      I("i_ck_flour", 2.25, "cup", "flour"),
      I("i_ck_soda", 1, "tsp", "baking soda"),
      I("i_ck_salt", 1, "tsp", "salt"),
      I("i_ck_butter", 1, "cup", "butter", { note: "softened (2 sticks)" }),
      I("i_ck_sugar", 0.75, "cup", "granulated sugar", { aliases: ["sugar"] }),
      I("i_ck_brown", 0.75, "cup", "brown sugar", { note: "packed" }),
      I("i_ck_eggs", 2, "", "eggs", { whole: true }),
      I("i_ck_van", 1, "tsp", "vanilla extract", { aliases: ["vanilla"] }),
      I("i_ck_choc", 12, "oz", "chocolate chips", { aliases: ["chocolate"] }),
    ],
    steps: [
      S("s_ck_1", "", "Preheat the oven to 375 °F and line two baking sheets."),
      S("s_ck_2", "", "Beat the butter with both sugars until creamy, then beat in the eggs and vanilla.", 5),
      S("s_ck_3", "", "Stir in flour, baking soda and salt, then fold in the chocolate chips."),
      S("s_ck_4", "Bake", "Drop rounded tablespoons onto the sheets and bake 9 to 11 minutes until golden at the edges.", 12),
    ],
    created: day(6),
  },
  {
    id: "r_kartoffelsalat", lang: "de", title: "Schwäbischer Kartoffelsalat", description: "Mit Brühe angemacht, lauwarm, ohne Mayonnaise.",
    category: "sides", cuisine: "Deutsch", mainIngredient: "Kartoffel", tags: ["vegetarisch", "Grillen"],
    photo: null, time: { prep: 20, cook: 25, total: 75 }, level: "medium", rating: 4, favorite: false, yield: { amount: 6, unit: "servings" },
    ingredients: [
      I("i_kar_kart", 1.2, "kg", "festkochende Kartoffeln", { group: "Salat", aliases: ["Kartoffel"] }),
      I("i_kar_salz1", 1, "tbsp", "Salz", { group: "Salat", note: "für das Kochwasser" }),
      I("i_kar_gurke", 4, "", "Gewürzgurken", { group: "Salat", whole: true, aliases: ["Gurken", "Gurke"] }),
      I("i_kar_zwiebel", 1, "", "rote Zwiebel", { group: "Dressing", whole: true, aliases: ["Zwiebel"] }),
      I("i_kar_bruehe", 250, "ml", "heiße Gemüsebrühe", { group: "Dressing", aliases: ["Brühe"] }),
      I("i_kar_essig", [4, 5], "tbsp", "Weißweinessig", { group: "Dressing", aliases: ["Essig"] }),
      I("i_kar_senf", 1, "tsp", "Senf", { group: "Dressing" }),
      I("i_kar_oel", 4, "tbsp", "Sonnenblumenöl", { group: "Dressing", aliases: ["Öl"] }),
      I("i_kar_salz2", "nach Geschmack", "", "Salz", { group: "Dressing" }),
      I("i_kar_schnitt", 1, "bunch", "Schnittlauch", { group: "Dressing", optional: true }),
    ],
    steps: [
      S("s_kar_1", "Kartoffeln", "Die Kartoffeln in Salz-Wasser 20 bis 25 Minuten kochen, pellen und noch warm in Scheiben schneiden.", 25),
      S("s_kar_2", "Dressing", "Die Zwiebel fein würfeln und in der heißen Brühe kurz aufkochen. Essig, Senf und Salz einrühren.", 5),
      S("s_kar_3", "Ziehen", "Das Dressing über die warmen Kartoffeln gießen, vorsichtig mischen und 30 Minuten ziehen lassen. Dann Öl und Gurken unterheben.", 30),
      S("s_kar_4", "", "Mit Salz abschmecken und mit Schnittlauch bestreuen."),
    ],
    notes: "Das Salz kommt zweimal vor: einmal fürs Kochwasser, einmal im Dressing. Im Text ist es deshalb erst markiert, wenn es verknüpft ist.", created: day(7),
  },
  {
    id: "r_gulasch", lang: "de", title: "Rindergulasch", description: "Lange geschmort, mit viel Zwiebel und Paprika.",
    category: "mains", cuisine: "Ungarisch", mainIngredient: "Rind", tags: ["Schmoren", "Winter"],
    photo: "f_gulasch", time: { prep: 30, cook: 150 }, level: "medium", rating: 5, favorite: true, yield: { amount: 6, unit: "servings" },
    ingredients: [
      I("i_gu_rind", 1.5, "kg", "Rindfleisch aus der Schulter", { aliases: ["Rindfleisch", "Fleisch"], note: "in 3 cm Würfeln" }),
      I("i_gu_zwiebel", 1, "kg", "Zwiebeln", { aliases: ["Zwiebel"] }),
      I("i_gu_schmalz", 3, "tbsp", "Schmalz", { aliases: ["Butterschmalz"] }),
      I("i_gu_paprika", 3, "tbsp", "Paprikapulver edelsüß", { aliases: ["Paprika", "Paprikapulver"] }),
      I("i_gu_tomate", 2, "tbsp", "Tomatenmark"),
      I("i_gu_kuemmel", 1, "tsp", "Kümmel", { note: "gemahlen" }),
      I("i_gu_lorbeer", 2, "", "Lorbeerblätter", { whole: true, aliases: ["Lorbeerblatt", "Lorbeer"] }),
      I("i_gu_bruehe", [750, 1000], "ml", "Rinderbrühe", { aliases: ["Brühe"] }),
      I("i_gu_sp", "nach Geschmack", "", "Salz und Pfeffer"),
    ],
    steps: [
      S("s_gu_1", "Zwiebeln", "Die Zwiebeln in Streifen schneiden und im Schmalz bei mittlerer Hitze 20 Minuten goldbraun schmoren.", 25),
      S("s_gu_2", "Anbraten", "Das Fleisch portionsweise scharf anbraten. Mit dem Paprikapulver bestäuben, kurz rösten, aber nicht verbrennen lassen. Tomatenmark und Kümmel dazugeben.", 15),
      S("s_gu_3", "Schmoren", "Mit der Hälfte der Brühe ablöschen, die Lorbeerblätter dazugeben und zugedeckt bei 160 °C im Ofen oder auf kleiner Flamme 2 bis 2½ Stunden schmoren. Nach und nach Brühe nachgießen.", 150),
      S("s_gu_4", "", "Lorbeerblätter herausnehmen und mit Salz und Pfeffer abschmecken."),
    ],
    notes: "Am nächsten Tag schmeckt es noch besser.", nutrition: { kcal: 520, protein: 54, carbs: 18, fat: 25 }, created: day(8),
  },
  {
    id: "r_curry", lang: "en", title: "Thai Green Curry", description: "Fragrant and quick, with chicken, aubergine and Thai basil.",
    category: "mains", cuisine: "Thai", mainIngredient: "Chicken", tags: ["spicy", "quick"],
    photo: "f_curry", time: { prep: 15, cook: 20 }, level: "medium", rating: 4, favorite: false, yield: { amount: 4, unit: "servings" },
    ingredients: [
      I("i_tc_paste", [2, 3], "tbsp", "green curry paste", { aliases: ["curry paste", "paste"] }),
      I("i_tc_coco", 1, "can", "coconut milk", { note: "400 ml" }),
      I("i_tc_chicken", 500, "g", "chicken thighs", { aliases: ["chicken"], note: "boneless, sliced" }),
      I("i_tc_aub", 1, "", "aubergine", { whole: true, aliases: ["eggplant"] }),
      I("i_tc_fish", "to taste", "", "fish sauce"),
      I("i_tc_sugar", 1, "tsp", "palm sugar", { aliases: ["sugar"] }),
      I("i_tc_basil", 1, "handful", "Thai basil", { aliases: ["basil"] }),
      I("i_tc_rice", 300, "g", "jasmine rice", { optional: true, aliases: ["rice"], group: "To Serve" }),
    ],
    steps: [
      S("s_tc_1", "", "Start the rice. Fry the curry paste in a few spoons of the thick coconut cream until fragrant.", 3),
      S("s_tc_2", "", "Add the chicken and cook until no longer pink, then the rest of the coconut milk and the aubergine.", 12),
      S("s_tc_3", "", "Season with fish sauce and palm sugar, take off the heat and stir in the basil.", 2),
    ],
    created: day(9),
  },
  {
    id: "r_hummus", lang: "en", title: "Hummus", description: "Silky chickpea dip with tahini and lemon.",
    category: "starters", cuisine: "Middle Eastern", mainIngredient: "Chickpeas", tags: ["vegan", "quick"],
    photo: null, time: { prep: 10 }, level: "easy", rating: 3, favorite: false, yield: { amount: 6, unit: "servings" },
    ingredients: [
      I("i_hu_chick", 1, "can", "chickpeas", { note: "drained, 240 g", aliases: ["chickpea"] }),
      I("i_hu_tahini", 3, "tbsp", "tahini"),
      I("i_hu_lemon", 1, "", "lemon", { whole: true, note: "juice only" }),
      I("i_hu_garlic", 1, "clove", "garlic"),
      I("i_hu_cumin", 1, "pinch", "ground cumin", { aliases: ["cumin"] }),
      I("i_hu_water", [2, 4], "tbsp", "ice water", { aliases: ["water"] }),
      I("i_hu_oil", "to serve", "", "olive oil"),
      I("i_hu_salt", "to taste", "", "salt"),
    ],
    steps: [
      S("s_hu_1", "", "Blend the chickpeas, tahini, lemon juice, garlic and cumin until smooth.", 3),
      S("s_hu_2", "", "With the motor running, add ice water a spoonful at a time until silky. Season with salt.", 2),
      S("s_hu_3", "", "Serve in a shallow bowl with a pool of olive oil."),
    ],
    created: day(10),
  },
  {
    id: "r_tiramisu", lang: "de", title: "Tiramisu", description: "Ohne Sahne, mit Espresso und viel Kakao.",
    category: "desserts", cuisine: "Italienisch", mainIngredient: "Mascarpone", tags: ["vegetarisch", "Gäste"],
    photo: "f_tiramisu", time: { prep: 30, total: 390 }, level: "medium", rating: 5, favorite: false, yield: { amount: 8, unit: "servings" },
    ingredients: [
      I("i_ti_eier", 4, "", "sehr frische Eier", { whole: true, aliases: ["Eier", "Ei", "Eigelb", "Eiweiß"] }),
      I("i_ti_zucker", 80, "g", "Zucker"),
      I("i_ti_masc", 500, "g", "Mascarpone"),
      I("i_ti_espresso", 300, "ml", "kalter Espresso", { aliases: ["Espresso", "Kaffee"] }),
      I("i_ti_amaretto", [2, 3], "tbsp", "Amaretto", { optional: true }),
      I("i_ti_biskuit", 200, "g", "Löffelbiskuits", { aliases: ["Biskuits"] }),
      I("i_ti_kakao", "zum Bestäuben", "", "Kakao", { aliases: ["Kakaopulver"] }),
    ],
    steps: [
      S("s_ti_1", "Creme", "Die Eier trennen. Eigelb mit dem Zucker 5 Minuten hell und dick aufschlagen, dann die Mascarpone unterrühren.", 10),
      S("s_ti_2", "", "Das Eiweiß steif schlagen und vorsichtig unter die Creme heben."),
      S("s_ti_3", "Schichten", "Die Löffelbiskuits kurz in Espresso mit Amaretto tauchen und abwechselnd mit der Creme in eine Form schichten.", 15),
      S("s_ti_4", "Kühlen", "Mindestens 6 Stunden, besser über Nacht kühlen. Vor dem Servieren mit Kakao bestäuben.", 360),
    ],
    notes: "Rohe Eier: nur ganz frische nehmen und am selben oder nächsten Tag essen.", created: day(11),
  },
  {
    id: "r_lemonade", lang: "en", title: "Ginger Lemonade", description: "Sharp, fresh and only lightly sweet.",
    category: "drinks", cuisine: "", mainIngredient: "Lemon", tags: ["vegan", "summer"],
    photo: "f_lemonade", time: { prep: 15 }, level: "easy", rating: 4, favorite: true, yield: { amount: 1, unit: "jar" },
    ingredients: [
      I("i_le_lemon", [4, 5], "", "lemons", { whole: true, aliases: ["lemon"] }),
      I("i_le_ginger", 2, "oz", "fresh ginger", { aliases: ["ginger"] }),
      I("i_le_honey", 0.33, "cup", "honey"),
      I("i_le_water", 1, "l", "cold water", { aliases: ["water"] }),
      I("i_le_mint", 1, "sprig", "mint", { optional: true }),
    ],
    steps: [
      S("s_le_1", "", "Grate the ginger and warm it with the honey and a cup of the water until the honey dissolves. Leave to steep for 10 minutes.", 12),
      S("s_le_2", "", "Strain into a jar, add the juice of the lemons and the rest of the water. Serve over ice with mint."),
    ],
    created: day(12),
  },
  {
    id: "r_pizzateig", lang: "de", title: "Pizzateig", description: "Lange Gare im Kühlschrank für einen luftigen Rand.",
    category: "basics", cuisine: "Italienisch", mainIngredient: "Mehl", tags: ["vegan", "Vorbereiten"],
    photo: null, time: { prep: 20, cook: 8, total: 1470 }, level: "hard", rating: 4, favorite: false, yield: { amount: 4, unit: "pieces" },
    ingredients: [
      I("i_pz_mehl", 500, "g", "Mehl Type 00", { aliases: ["Mehl"] }),
      I("i_pz_wasser", 325, "ml", "kaltes Wasser", { aliases: ["Wasser"] }),
      I("i_pz_hefe", 3, "g", "frische Hefe", { aliases: ["Hefe"] }),
      I("i_pz_salz", 12, "g", "Salz"),
      I("i_pz_oel", 1, "tbsp", "Olivenöl", { optional: true }),
    ],
    steps: [
      S("s_pz_1", "Kneten", "Hefe im Wasser auflösen, mit dem Mehl verrühren und 20 Minuten ruhen lassen. Dann das Salz und das Öl dazugeben und 10 Minuten kneten.", 30),
      S("s_pz_2", "Gare", "Zugedeckt 24 Stunden im Kühlschrank gehen lassen.", 1440),
      S("s_pz_3", "Formen", "In vier Kugeln teilen und 2 Stunden bei Raumtemperatur ruhen lassen.", 120),
      S("s_pz_4", "Backen", "Den Ofen mit Stein oder Blech auf 250 °C vorheizen, die Pizza dünn ausziehen, belegen und 6 bis 8 Minuten backen.", 8),
    ],
    created: day(13),
  },
  {
    id: "r_oats", lang: "en", title: "Overnight Oats", description: "Five minutes in the evening, breakfast ready in the morning.",
    category: "breakfast", cuisine: "", mainIngredient: "Oats", tags: ["vegetarian", "meal prep"],
    photo: null, time: {}, level: "", rating: 0, favorite: false, yield: { amount: 1, unit: "servings" },
    ingredients: [
      I("i_oa_oats", 0.5, "cup", "rolled oats", { aliases: ["oats"] }),
      I("i_oa_milk", 0.5, "cup", "milk"),
      I("i_oa_yog", 0.25, "cup", "Greek yogurt", { aliases: ["yogurt", "yoghurt"] }),
      I("i_oa_chia", 1, "tbsp", "chia seeds", { optional: true }),
      I("i_oa_honey", [1, 2], "tsp", "honey"),
      I("i_oa_fruit", "a handful", "", "berries", { group: "Topping" }),
    ],
    steps: [
      S("s_oa_1", "", "Stir oats, milk, yogurt, chia seeds and honey together in a jar."),
      S("s_oa_2", "", "Close and chill overnight. Top with berries in the morning."),
    ],
    nutrition: { kcal: 360, protein: 16, carbs: 52, fat: 9 }, created: day(14),
  },
  {
    id: "r_shakshuka", lang: "en", title: "Shakshuka", description: "Eggs poached in a spiced pepper and tomato sauce.",
    category: "mains", cuisine: "Middle Eastern", mainIngredient: "Eggs", tags: ["vegetarian", "one pan"],
    photo: "f_shakshuka", time: { prep: 10, cook: 25 }, level: "easy", rating: 4, favorite: false, yield: { amount: 2, unit: "servings" },
    ingredients: [
      I("i_sh_oil", 2, "tbsp", "olive oil", { aliases: ["oil"] }),
      I("i_sh_onion", 1, "", "onion", { whole: true }),
      I("i_sh_pepper", 1, "", "red pepper", { whole: true, aliases: ["pepper"] }),
      I("i_sh_garlic", 2, "clove", "garlic"),
      I("i_sh_spice", 1, "tsp", "ground cumin", { aliases: ["cumin"] }),
      I("i_sh_paprika", 1, "tsp", "smoked paprika", { aliases: ["paprika"] }),
      I("i_sh_tom", 1, "can", "chopped tomatoes", { aliases: ["tomatoes"] }),
      I("i_sh_eggs", 4, "", "eggs", { whole: true, aliases: ["egg"] }),
      I("i_sh_feta", 50, "g", "feta", { optional: true }),
      I("i_sh_herbs", "to serve", "", "parsley or coriander", { aliases: ["parsley", "coriander"] }),
    ],
    steps: [
      S("s_sh_1", "", "Soften the onion and pepper in the oil for 8 minutes, then add garlic, cumin and paprika for a minute.", 10),
      S("s_sh_2", "", "Add the tomatoes and simmer until thick.", 10),
      S("s_sh_3", "", "Make four wells, crack in the eggs, cover and cook until the whites are set. Or bake at 190 °C for 8 minutes.", 8),
      S("s_sh_4", "", "Crumble over the feta and scatter with herbs.", null, { noLink: ["pepper"] }),
    ],
    created: day(15),
  },
];

const PHOTOS = ["f_pfannkuchen", "f_kuerbis", "f_carbonara", "f_bananenbrot", "f_cookies", "f_gulasch", "f_curry", "f_tiramisu", "f_lemonade", "f_shakshuka"];

export function mockBook() {
  const book = emptyBook();
  for (const r of RECIPES) { const n = normalizeRecipe(structuredClone(r)); book.recipes[n.id] = n; }
  for (const id of PHOTOS) book.files[id] = { id, name: `${id.slice(2)}.jpg`, type: "image/jpeg", size: 84000 };
  return book;
}

export function mockChanges() {
  return [
    { at: "2026-12-04T19:12:00.000Z", user: "Lea", summary: "Edited Rindergulasch", code: "Edited {title}", vars: { title: "Rindergulasch" } },
    { at: "2026-12-03T08:40:00.000Z", user: "Jonas", summary: "Added Shakshuka", code: "Added {title}", vars: { title: "Shakshuka" } },
    { at: "2026-12-01T17:05:00.000Z", user: "Lea", summary: "Rated Tiramisu", code: "Rated {title}", vars: { title: "Tiramisu" } },
  ];
}

/** Sample week plan around today and a short shopping list (shared lists in the mock mode). */
export function mockPlanAndList(book) {
  const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const at = "2026-12-01T10:00:00.000Z";
  const plan = [
    ["p_1", 0, "r_kuerbissuppe", "", 4, true], ["p_2", 1, "r_carbonara", "", 2, false], ["p_3", 2, null, "Leftovers", null, false],
    ["p_4", 3, "r_curry", "", 4, false], ["p_5", 4, "r_pizzateig", "", 4, false], ["p_6", 5, "r_pancakes", "", 4, false], ["p_7", 5, "r_gulasch", "", 6, false],
  ];
  for (const [id, n, recipeId, title, servings, shopped] of plan) book.plan[id] = { id, date: day(n), recipeId, title, servings, note: "", shopped, added: at, by: "Lea" };
  const items = [
    ["sh_1", "Hokkaido-Kürbis", { min: 1 }, "piece", "", ["r_kuerbissuppe"], false],
    ["sh_2", "Kokosmilch", { min: 400 }, "ml", "", ["r_kuerbissuppe"], true],
    ["sh_3", "Ingwer", { min: 30 }, "g", "", ["r_kuerbissuppe"], false],
    ["sh_4", "Milk", { min: 1 }, "l", "", [], false],
    ["sh_5", "Bread", null, "", "sourdough", [], false],
    ["sh_6", "Kaffee", { min: 500 }, "g", "", [], false],
  ];
  for (const [id, name, amount, unit, note, recipes, done] of items) book.shopping[id] = { id, name, amount, unit, note, whole: false, section: "", done, recipes, added: at, by: "Jonas" };
  return book;
}

/** The page the mock web import returns (schema.org Recipe in JSON-LD, like most recipe sites). */
export const MOCK_PAGE = `<!doctype html><html lang="en"><head><title>Lemon Garlic Roast Chicken | Example Kitchen</title>
<meta property="og:image" content="https://example.com/images/roast-chicken.jpg">
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org", "@type": "Recipe", name: "Lemon Garlic Roast Chicken", inLanguage: "en",
  description: "A whole chicken roasted on potatoes with lemon, garlic and thyme.",
  image: ["https://example.com/images/roast-chicken.jpg"], recipeYield: "4 servings", recipeCategory: "Main Course", recipeCuisine: "British",
  prepTime: "PT20M", cookTime: "PT1H20M", keywords: "chicken, roast, sunday",
  recipeIngredient: ["1 whole chicken (about 1.6 kg)", "800 g waxy potatoes, halved", "1 lemon", "6 cloves garlic", "4 sprigs thyme", "3 tbsp olive oil", "Salt and pepper to taste"],
  recipeInstructions: [
    { "@type": "HowToStep", text: "Heat the oven to 200 °C. Pat the chicken dry." },
    { "@type": "HowToStep", text: "Toss the potatoes with half the olive oil, salt and pepper and spread them in a roasting tin." },
    { "@type": "HowToStep", text: "Halve the lemon, crush the garlic and put both into the chicken with the thyme. Rub the chicken with the rest of the oil and season." },
    { "@type": "HowToStep", text: "Roast for 80 minutes until the juices run clear. Rest for 10 minutes before carving." },
  ],
  nutrition: { "@type": "NutritionInformation", calories: "610 kcal", proteinContent: "48 g" },
})}</script></head><body><h1>Lemon Garlic Roast Chicken</h1></body></html>`;

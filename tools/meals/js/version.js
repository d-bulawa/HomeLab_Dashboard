// Mace Meals version, shown bottom right. Pre-launch 0.MINOR.PATCH: MINOR for a feature
// round, PATCH for fixes. Bump with every change to the tool and update the ?v= values in
// index.html (cache busting).
//
// 0.1.0  First version: overview, recipe view with scaling and units, editor with links,
//        autosave, undo, export/import, meals-api, local mode, mock data.
// 0.2.0  Phase 2: shopping list, week plan, cooking mode with timers and wake lock, recipe
//        import from web pages (via the meals server) or pasted text; cups are never
//        converted; bottom tab bar on phones.
// 0.2.1  Recipe page: notes under the steps, nutrition and rating in the header; card
//        KPI "Level" ("Niveau").
// 0.3.0  Import from Körbchen: import/koerbchen-export.js saves your recipes in the browser,
//        the archive import reads that file.
// 0.3.1  Körbchen import: more unit words ("Zehe(n)", "etwas", "evtl."), plain "Zutaten"
//        lists ungrouped, Auflauf/Pasta/… as mains, photos past the cache and from thumbnails;
//        clearer message for a file that cannot be read.
// 0.3.2  Recipe cards: a click on the title or rating chip opens the recipe (no text
//        selection).
// 0.3.3  Körbchen import: "Karotte(n)" becomes "Karotte"/"Karotten" by amount, serving
//        headings ("3 Personen") are no ingredient group.
// 0.4.0  Counted ingredients show singular or plural for the amount shown, also scaled
//        ("1 Ei" / "3 Eier"): recipe page, cooking mode, shopping list (model/plural.js).
// 0.4.1  Back from a recipe, the overview returns to where it was scrolled (same search,
//        filters and grouping).

// 0.4.2  Backdrop colour from the new --scrim design token (no visible change)
// 0.4.3  Brand title is never translated
// 0.5.0  Header logo opens the tool overview (shared launcher); Home button removed
// 0.5.1  Tool overview links always open in the same window
export const VERSION = "0.5.1";

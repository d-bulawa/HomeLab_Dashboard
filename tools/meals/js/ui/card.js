// Recipe card (m-card): 2:1 photo or a placeholder in the group's gradient with a faint
// category icon, title over the image, favorite button and rating chip, a one-sentence
// description and three KPI boxes (time, servings, difficulty).

import { h, icon, CATEGORY_ICON } from "./dom.js";
import { t, num, getLang } from "../i18n.js";
import { totalMinutes, formatMinutes, LEVELS, YIELD_UNITS, gradientFor, groupKey } from "../model/recipe.js";

export const yieldLabel = (y) => { const u = YIELD_UNITS[y.unit]; return u ? t(y.amount === 1 ? u[0] : u[1]) : y.unit; };

/** Photo or placeholder in a .m-hero element. */
export function heroOf(app, r, { groupBy = "category", cls = "", title = true } = {}) {
  const hero = h("div", { class: `m-hero ml-hero ${cls}`.trim() });
  const [from, to] = gradientFor(groupBy, groupKey(r, groupBy) || r.category);
  if (r.photo) {
    const img = h("img", { alt: "", loading: "lazy", decoding: "async" });
    hero.style.background = `linear-gradient(150deg, ${from}, ${to})`;
    app.ctl.files.get(r.photo).then((url) => { img.src = url; }).catch(() => img.remove());
    hero.append(img);
  } else {
    hero.dataset.ph = "";
    hero.style.setProperty("--ph-from", from);
    hero.style.setProperty("--ph-to", to);
    hero.append(icon(CATEGORY_ICON[r.category] || "utensils", { cls: "m-ph-icon" }));
  }
  if (title) hero.append(h("div", { class: "m-card-title", lang: r.lang }, r.title || t("Untitled Recipe")));
  return hero;
}

export function favButton(app, r) {
  const label = r.favorite ? t("Remove from Favorites") : t("Add to Favorites");
  return h("button", { type: "button", class: "m-fav", "aria-pressed": String(r.favorite), "aria-label": `${label}: ${r.title}`, title: label,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); app.toggleFavorite(r.id); } }, icon("heart", { cls: "" }));
}

export function ratingChip(r) {
  if (!r.rating) return null;
  return h("span", { class: "m-rating", title: t("Rating: {n} of 5", { n: r.rating }) }, icon("star", { cls: "" }), h("span", { "aria-hidden": "true" }, num(r.rating)),
    h("span", { class: "ml-sr" }, t("Rating: {n} of 5", { n: r.rating })));
}

export function kpis(r) {
  const m = totalMinutes(r);
  return h("div", { class: "m-kpis" },
    h("div", { class: "m-kpi" }, h("b", {}, m ? formatMinutes(m, getLang()) : "–"), h("span", {}, t("Time"))),
    h("div", { class: "m-kpi" }, h("b", {}, num(r.yield.amount)), h("span", {}, yieldLabel(r.yield))),
    h("div", { class: "m-kpi" }, h("b", {}, r.level ? t(LEVELS[r.level]) : "–"), h("span", {}, t("Difficulty"))));
}

export function recipeCard(app, r, { groupBy, uses, wanted } = {}) {
  const hero = heroOf(app, r, { groupBy });
  hero.append(favButton(app, r));
  const rc = ratingChip(r);
  if (rc) hero.append(rc);
  return h("article", { class: "m-card ml-rcard", "data-id": r.id },
    h("a", { class: "ml-cardlink", href: `#/r/${encodeURIComponent(r.id)}`, "aria-label": r.title || t("Untitled Recipe") }),
    hero,
    h("p", { class: "m-card-desc", lang: r.lang }, r.description),
    uses != null && wanted ? h("div", { class: "ml-uses" }, h("span", { class: "m-tag", "data-accent": uses === wanted ? "" : null }, t("Uses {n} of {m}", { n: uses, m: wanted }))) : null,
    kpis(r));
}

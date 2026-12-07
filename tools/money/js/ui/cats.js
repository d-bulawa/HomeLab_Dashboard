// Category names for display: built-in names are translated, the user's own are shown as typed.
import { t } from "../i18n.js";
import { allCategories } from "../model/categories.js";

export function catNamer(docs) {
  const map = new Map(allCategories(docs).map((c) => [c.id, c]));
  return (id) => { const c = map.get(id); return !c ? t("Other") : c.custom ? c.name : t(c.name); };
}

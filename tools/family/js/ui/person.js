// Small shared pieces for showing a person: photo circle (initials until the photo has
// loaded) and short life dates.

import { h } from "./dom.js";
import { initials, displayName, firstName, isDeceased } from "../model/model.js";
import { formatYear, formatDate, isDate } from "../model/dates.js";
import { t, getLang } from "../i18n.js";

export function photo(ctl, p, { cls = "" } = {}) {
  const el = h("span", { class: `m-person-photo ${cls}`.trim(), "aria-hidden": "true" }, initials(p));
  if (p?.photo) {
    el.dataset.photo = "";
    ctl.files.get(p.photo).then((url) => {
      const img = h("img", { src: url, alt: "", draggable: "false" });
      el.replaceChildren(img);
    }).catch(() => { delete el.dataset.photo; });
  }
  return el;
}

/** "b. 1958", "1931 – 1998", "c. 1931 – 1998", "† 1998", "" */
export function lifeYears(p) {
  const lang = getLang();
  const b = isDate(p?.birth?.date) ? formatYear(p.birth.date, lang) : "";
  const d = isDate(p?.death?.date) ? formatYear(p.death.date, lang) : "";
  if (b && d) return `${b} – ${d}`;
  if (b) return isDeceased(p) ? `${b} – †` : t("b. {date}", { date: b });
  if (d) return `† ${d}`;
  return isDeceased(p) ? "†" : "";
}

/** Long line under the name in the panel: "14 March 1989, Hamburg" or "c. 1931 – 1998". */
export function lifeLine(p) {
  const lang = getLang();
  const b = p?.birth?.date, d = p?.death?.date;
  if (isDate(b) && !isDate(d) && !isDeceased(p)) return [t("b. {date}", { date: formatDate(b, lang, { compact: true }) }), p.birth.place].filter(Boolean).join(", ");
  return lifeYears(p);
}

export { displayName, firstName };

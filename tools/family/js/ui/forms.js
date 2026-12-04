// Form pieces in the design system style: labelled field, select, fuzzy date input.

import { h, nextId } from "./dom.js";
import { t, getLang } from "../i18n.js";
import { QUALIFIERS, makeDate, formatDate, isDate, buildDateValue, dateParts } from "../model/dates.js";

export function field(label, control, { hint, cls = "" } = {}) {
  const id = control.id || (control.id = nextId("fam-in"));
  const hintEl = hint ? h("span", { class: "m-hint", id: `${id}-h` }, hint) : null;
  if (hintEl) control.setAttribute("aria-describedby", hintEl.id);
  return h("div", { class: `m-field ${cls}`.trim() }, h("label", { class: "m-label", for: id }, label), control, hintEl);
}

export function input(value = "", attrs = {}) {
  return h("input", { class: "m-input", type: "text", value: value ?? "", autocomplete: "off", ...attrs });
}

export function textarea(value = "", attrs = {}) {
  const el = h("textarea", { class: "m-textarea", ...attrs });
  el.value = value ?? "";
  return el;
}

export function select(options, value, attrs = {}) {
  const el = h("select", { class: "m-select", ...attrs }, options.map(([v, label]) => h("option", { value: v }, label)));
  el.value = value;
  return el;
}

const QLABEL = { exact: "Exact", about: "About", before: "Before", after: "After", between: "Between" };
// short month names for the closed month field (the full name does not fit), full names in the list
const MONTHS_SHORT = {
  de: ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
const MONTHS = (lang) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, i, 1)));

/** Day, month and year fields; each may stay empty. Returns { el, get(), parts } */
function dmy(value, { label, second = false } = {}) {
  const lang = getLang();
  const p = value ? dateParts(value) : { y: null, m: null, d: null };
  const day = input(p.d ? String(p.d) : "", { inputmode: "numeric", maxlength: "2", placeholder: lang === "de" ? "TT" : "DD", "aria-label": t(second ? "{label}: Second Date, Day" : "{label}: Day", { label }), class: "m-input fam-dd" });
  const month = select([["", lang === "de" ? "Monat" : "Month"], ...MONTHS(lang).map((n, i) => [String(i + 1), n])], p.m ? String(p.m) : "",
    { "aria-label": t(second ? "{label}: Second Date, Month" : "{label}: Month", { label }), class: "m-select fam-mm" });
  monthField(month, lang);
  const year = input(p.y ? String(p.y) : "", { inputmode: "numeric", maxlength: "4", placeholder: lang === "de" ? "JJJJ" : "YYYY", "aria-label": t(second ? "{label}: Second Date, Year" : "{label}: Year", { label }), class: "m-input fam-yy" });
  const parts = lang === "en" ? [month, day, year] : [day, month, year];
  const raw = () => ({ d: day.value.trim(), m: month.value, y: year.value.trim() });
  const empty = () => { const r = raw(); return !r.d && !r.m && !r.y; };
  const get = () => {
    const r = raw();
    if (r.d && !/^\d{1,2}$/.test(r.d)) return null;
    if (r.y && !/^\d{1,4}$/.test(r.y)) return null;
    return buildDateValue({ d: r.d || null, m: r.m || null, y: r.y || null });
  };
  return { el: h("div", { class: "fam-dmy" }, parts), controls: [day, month, year], get, empty, focus: () => parts[0].focus() };
}

/**
 * The month select shows the short name while closed and full names in the opened list.
 * Typing a number picks the month ("5" or "05" is May; "1" waits briefly for "10"-"12").
 */
function monthField(sel, lang) {
  const long = MONTHS(lang), short = MONTHS_SHORT[lang === "de" ? "de" : "en"];
  const opts = [...sel.options].slice(1);
  const setNames = (full) => opts.forEach((o, i) => { o.textContent = full ? long[i] : short[i]; });
  setNames(false);
  const open = () => setNames(true), close = () => setNames(false);
  sel.addEventListener("pointerdown", open);
  sel.addEventListener("change", close);
  sel.addEventListener("blur", close);
  let buf = "", timer = 0;
  const commit = () => {
    clearTimeout(timer);
    const n = Number(buf);
    buf = "";
    if (n >= 1 && n <= 12 && sel.value !== String(n)) { sel.value = String(n); sel.dispatchEvent(new Event("change", { bubbles: true })); }
  };
  sel.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter" || e.key === "F4" || (e.altKey && e.key === "ArrowDown")) { open(); return; }
    if (e.key === "Escape") { close(); return; }
    if (!/^\d$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    buf += e.key;
    clearTimeout(timer);
    const n = Number(buf);
    // "0" and "1" can still become 01-09 or 10-12: wait a moment for the second digit
    if (buf.length >= 2 || n > 1) commit();
    else timer = setTimeout(commit, 700);
  });
}

/**
 * Fuzzy date: qualifier + day / month / year (+ a second date for "between"). Any
 * combination of day, month and year is valid (e.g. day and month without a year).
 * onChange(date | null) fires on a valid value or when cleared.
 */
export function dateInput(date, { label, onChange } = {}) {
  const id = nextId("fam-date");
  const q = select(QUALIFIERS.map((x) => [x, t(QLABEL[x])]), date?.q || "exact", { id, "aria-label": t("{label}: Precision", { label }) });
  const a = dmy(date?.v, { label });
  const b = dmy(date?.v2, { label, second: true });
  const bRow = h("div", { class: "fam-daterow2" }, h("span", { class: "m-hint" }, t("and")), b.el);
  const hint = h("span", { class: "m-hint", id: `${id}-h`, "aria-live": "polite" });
  for (const c of [...a.controls, ...b.controls]) c.setAttribute("aria-describedby", hint.id);
  const sync = () => { bRow.hidden = q.value !== "between"; };
  const value = () => {
    const v1 = a.get();
    if (!v1) return null;
    return makeDate(q.value, v1, b.get());
  };
  const check = (commit) => {
    sync();
    if (a.empty()) { hint.textContent = t("Day, month and year are each optional, e.g. only the year or only day and month."); a.controls.forEach((c) => c.removeAttribute("aria-invalid")); if (commit) onChange?.(null); return; }
    const ok = a.get() && (q.value !== "between" || b.get());
    if (!ok) { hint.textContent = t("Not a valid date. Check the day (1–31) and the year (up to 4 digits)."); a.controls.forEach((c) => c.setAttribute("aria-invalid", "true")); return; }
    a.controls.forEach((c) => c.removeAttribute("aria-invalid"));
    const d = value();
    hint.textContent = isDate(d) ? formatDate(d, getLang()) : "";
    if (commit) onChange?.(d);
  };
  for (const el of [q, ...a.controls, ...b.controls]) {
    el.addEventListener("input", () => check(false));
    el.addEventListener("change", () => check(true));
  }
  check(false);
  const el = h("div", { class: "m-field fam-datefield" }, h("label", { class: "m-label", for: id }, label),
    h("div", { class: "fam-date" }, q, a.el), bRow, hint);
  return { el, value, focus: () => a.focus(), controls: { q, d: a.controls[0], m: a.controls[1], y: a.controls[2] } };
}

/** Gives the date controls stable keys, so the panel can keep focus across re-renders. */
export function keyDate(di, key) { for (const [k, el] of Object.entries(di.controls)) el.dataset.k = `${key}-${k}`; return di; }

/** Radio group of m-option cards. options: [[value, title, sub]] */
export function optionGroup(label, options, value, onChange) {
  let cur = value;
  const group = h("div", { class: "fam-options", role: "radiogroup", "aria-label": label });
  const render = () => {
    for (const b of group.children) {
      const on = b.dataset.value === cur;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on || (!cur && b === group.firstChild) ? 0 : -1;
    }
  };
  for (const [v, title, sub] of options) {
    group.append(h("div", { class: "m-option", role: "radio", "data-value": v, tabindex: "-1",
      onclick: () => { cur = v; render(); onChange(v); },
      onkeydown: (e) => {
        const items = [...group.children];
        const i = items.findIndex((x) => x.dataset.value === v);
        let k = null;
        if (e.key === "ArrowDown" || e.key === "ArrowRight") k = (i + 1) % items.length;
        else if (e.key === "ArrowUp" || e.key === "ArrowLeft") k = (i - 1 + items.length) % items.length;
        else if (e.key === " " || e.key === "Enter") { e.preventDefault(); cur = v; render(); onChange(v); return; }
        if (k != null) { e.preventDefault(); cur = items[k].dataset.value; render(); items[k].focus(); onChange(cur); }
      } }, h("span", { class: "m-radio", "aria-hidden": "true" }), h("span", {}, title, sub ? h("span", {}, sub) : null)));
  }
  render();
  return group;
}

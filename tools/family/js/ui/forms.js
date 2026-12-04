// Form pieces in the design system style: labelled field, select, fuzzy date input.

import { h, nextId } from "./dom.js";
import { t, getLang } from "../i18n.js";
import { QUALIFIERS, makeDate, parseDateValue, formatDate, isDate } from "../model/dates.js";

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

/**
 * Fuzzy date: qualifier + value (+ second value for "between"). Accepts 1931, 05.1931,
 * 14.05.1931, 1931-05-14. onChange(date | null) fires on a valid value or when cleared.
 */
export function dateInput(date, { label, onChange } = {}) {
  const id = nextId("fam-date");
  const q = select(QUALIFIERS.map((x) => [x, t(QLABEL[x])]), date?.q || "exact", { "aria-label": t("{label}: precision", { label }) });
  const fmt = (v) => (v ? (getLang() === "de" ? v.split("-").reverse().join(".") : v) : "");
  const v1 = input(fmt(date?.v), { id, placeholder: getLang() === "de" ? "TT.MM.JJJJ / JJJJ" : "YYYY-MM-DD / YYYY", inputmode: "numeric" });
  const v2 = input(fmt(date?.v2), { placeholder: getLang() === "de" ? "bis JJJJ" : "to YYYY", "aria-label": t("{label}: second date", { label }), inputmode: "numeric" });
  const hint = h("span", { class: "m-hint", id: `${id}-h`, "aria-live": "polite" });
  v1.setAttribute("aria-describedby", hint.id);
  const sync = () => { v2.hidden = q.value !== "between"; };
  const value = () => {
    if (!v1.value.trim()) return null;
    return makeDate(q.value, v1.value, v2.value);
  };
  const check = (commit) => {
    sync();
    const raw = v1.value.trim();
    if (!raw) { hint.textContent = t("Year only is fine, for example 1931."); v1.removeAttribute("aria-invalid"); if (commit) onChange?.(null); return; }
    const ok = parseDateValue(raw) && (q.value !== "between" || parseDateValue(v2.value));
    if (!ok) { hint.textContent = t("Not a date. Try 1931, 05.1931 or 14.05.1931."); v1.setAttribute("aria-invalid", "true"); return; }
    v1.removeAttribute("aria-invalid");
    const d = value();
    hint.textContent = isDate(d) ? formatDate(d, getLang()) : "";
    if (commit) onChange?.(d);
  };
  for (const el of [q, v1, v2]) {
    el.addEventListener("input", () => check(false));
    el.addEventListener("change", () => check(true));
  }
  check(false);
  const el = h("div", { class: "m-field" }, h("label", { class: "m-label", for: id }, label), h("div", { class: "m-date fam-date" }, q, v1, v2), hint);
  return { el, value, focus: () => v1.focus() };
}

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

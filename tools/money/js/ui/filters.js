// Filters shared by Overview and Bookings: period, accounts, categories, search. State lives in the store
// (`filters`), so both sections stay in step. Wide screens show the controls inline, phones a Filters button
// that opens them in a bottom sheet.
import { h, icon, select, clear, isPhone } from "./dom.js";
import { openPopover } from "./popover.js";
import { t } from "../i18n.js";
import { PERIODS } from "../model/stats.js";
import { activeFilterCount } from "../model/view.js";
import { catNamer } from "./cats.js";
import { allCategories } from "../model/categories.js";

/** All filter controls (period, dates, accounts, categories) as one element; `redraw` rebuilds it after a change. */
let catsOpen = false;
function controls(app, { period = true } = {}) {
  const wrap = h("div", { class: "mn-fctl" });
  const draw = () => {
    const { filters, accounts, docs } = app.store.get();
    const set = (patch) => app.setFilters(patch);
    const name = catNamer(docs);
    clear(wrap);
    if (period) wrap.append(h("div", { class: "mn-fgroup" },
      h("span", { class: "m-label", id: "mn-flab-period" }, t("Period")),
      select(PERIODS.map(([v, l]) => [v, t(l)]), filters.period, (v) => { set({ period: v }); draw(); }, t("Period"))));
    if (period && filters.period === "custom") {
      wrap.append(h("div", { class: "mn-fgroup mn-fdates" },
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("From")), h("input", { class: "m-input", type: "date", value: filters.from, onchange: (e) => set({ from: e.target.value }) })),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("To")), h("input", { class: "m-input", type: "date", value: filters.to, onchange: (e) => set({ to: e.target.value }) }))));
    }
    if (accounts.length > 1) {
      const ids = filters.accountIds;
      wrap.append(h("div", { class: "mn-fgroup" }, h("span", { class: "m-label" }, t("Accounts")),
        h("div", { class: "m-toolbar mn-chiprow", role: "group", "aria-label": t("Accounts") },
          h("button", { type: "button", class: "m-chip", "aria-pressed": String(!ids), onclick: () => { set({ accountIds: null }); draw(); } }, t("All Accounts")),
          accounts.map((a) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(!!ids?.includes(a.id)), onclick: () => {
            const next = new Set(ids || []); next.has(a.id) ? next.delete(a.id) : next.add(a.id);
            set({ accountIds: next.size && next.size < accounts.length ? [...next] : null }); draw();
          } }, a.name)))));
    }
    const cats = allCategories(docs);
    const picked = filters.cats || [];
    const chips = h("div", { class: "m-toolbar mn-chiprow", role: "group", "aria-label": t("Categories") },
      h("button", { type: "button", class: "m-chip", "aria-pressed": String(!picked.length), onclick: () => { set({ cats: null }); draw(); } }, t("All Categories")),
      cats.map((c) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(picked.includes(c.id)), onclick: () => {
        const next = new Set(picked); next.has(c.id) ? next.delete(c.id) : next.add(c.id);
        set({ cats: next.size ? [...next] : null }); draw();
      } }, name(c.id))));
    const det = h("details", { class: "mn-fgroup mn-fdetails", open: catsOpen || picked.length > 0, ontoggle: () => { catsOpen = det.open; } },
      h("summary", { class: "m-label" }, t("Categories"), picked.length ? h("span", { class: "mn-fcount" }, String(picked.length)) : h("span", { class: "m-hint" }, ` ${t("All")}`)), chips);
    wrap.append(det);
  };
  draw();
  return wrap;
}

/** The filter bar: search plus controls (inline on wide screens, sheet on phones). */
export function mountFilters(app, root, { search = true, period = true } = {}) {
  const bar = h("div", { class: "mn-filters" });
  clear(root, bar);
  const build = () => {
    const { filters } = app.store.get();
    clear(bar);
    const row = h("div", { class: "mn-frow" });
    if (search) {
      row.append(h("div", { class: "mn-searchbox" }, icon("search", { cls: "mn-ico mn-searchico" }),
        h("input", { class: "m-input mn-search", type: "search", value: filters.q, placeholder: t("Search payee or purpose"), "aria-label": t("Search bookings"), oninput: (e) => app.setFilters({ q: e.target.value }) })));
    }
    if (isPhone()) {
      const n = activeFilterCount(filters, { period });
      const b = h("button", { type: "button", class: "m-btn mn-fbtn", "data-variant": "ghost", "aria-haspopup": "dialog", "aria-expanded": "false",
        onclick: () => openPopover({ id: "filters", anchor: b, label: t("Filters"), sheet: true, content: (close) => h("div", { class: "mn-fsheet" }, h("h2", { class: "mn-h3" }, t("Filters")), controls(app, { period }), h("div", { class: "mn-endrow" }, h("button", { type: "button", class: "m-btn", onclick: close }, h("span", {}, t("Done"))))) }) },
        icon("filter", { cls: "" }), h("span", {}, t("Filters")), n ? h("span", { class: "mn-fcount", "aria-label": t("{n} active", { n }) }, String(n)) : null);
      row.append(b);
      bar.append(row);
    } else {
      bar.append(row, h("div", { class: "mn-fpanel" }, controls(app, { period })));
      if (!search) row.remove();
    }
  };
  build();
  let phone = isPhone();
  const onResize = () => { if (isPhone() !== phone) { phone = isPhone(); build(); } };
  window.addEventListener("resize", onResize);
  // rebuild the (live) button badge when filters change from elsewhere; the search box keeps its focus
  const unsub = app.store.subscribe((changed) => {
    if (changed.has("filters") && isPhone() && !bar.contains(document.activeElement)) build();
    if (changed.has("accounts") || changed.has("docs")) { if (!bar.contains(document.activeElement)) build(); }
  });
  return { destroy() { unsub(); window.removeEventListener("resize", onResize); } };
}

// Disciplines section: the BDS disciplines and their targets (disciplines/bds.json, Sporthandbuch Teil Z
// Anhang 1). Filter "With My Guns" (default) shows only disciplines that one of the active guns probably fits
// (model/disciplines.js), "All" shows every one. Static rule data, no personal data.
import { h, icon, clear, seg } from "./dom.js";
import { gunName } from "./guns.js";
import { gunsFor, sectionOf } from "../model/disciplines.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";

let cache = null;
function loadDisciplines() {
  if (!cache) cache = fetch("./disciplines/bds.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("load"); return r.json(); }).catch((e) => { cache = null; throw e; });
  return cache;
}

let filter = { mode: "mine", q: "" };          // kept while the page is open
const ORDER = ["10 m", "25 m", "50 m", "100 m", "300 m", "other"];

export function mountDisciplines(app, root) {
  const { store } = app;
  let data = null, failed = false;
  const draw = () => {
    if (!data) { clear(root, failed ? h("div", { class: "gn-empty" }, icon("warn", { cls: "gn-emptyico" }), h("b", {}, t("Disciplines could not be loaded"))) : h("div", { class: "gn-empty" }, h("span", { class: "gn-spinner", "aria-hidden": "true" }), t("Loading…"))); return; }
    clear(root, page(app, data, draw));
  };
  loadDisciplines().then((d) => { data = d; draw(); }, () => { failed = true; draw(); });
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("role")) draw(); });
  return { destroy: unsub };
}

const CAL = { rimfire: "Rimfire (KK)", pistol: "Pistol Cartridge (KW)", centrefire: "Centre Fire" };
const KIND = { short: "Short Gun", long: "Rifle", shotgun: "Shotgun", air: "Air Gun", any: "Any Gun" };
const ACTION = { semi: "Self-Loading", lever: "Lever Action" };
const SIGHT = { open: "Open Sights", optical: "Optical Sight", aperture: "Aperture Sight" };

function reqTags(d) {
  const out = [t(KIND[d.gun] || d.gun)];
  if (CAL[d.caliber]) out.push(t(CAL[d.caliber]));
  if (d.bore?.max != null) out.push(t("Bore up to {mm} mm", { mm: F.dec(d.bore.max, 1) }));
  if (d.bore?.over != null) out.push(t("Bore over {mm} mm", { mm: F.dec(d.bore.over, 1) }));
  if (d.action) out.push(t(ACTION[d.action]));
  if (d.sight) out.push(t(SIGHT[d.sight]));
  return out;
}

function page(app, data, redraw) {
  const guns = Object.values(app.book.guns).filter((g) => !g.archived);
  const q = filter.q.trim().toLowerCase();
  const rows = data.disciplines.map((d) => ({ d, fits: gunsFor(d, guns) }))
    .filter((x) => filter.mode === "all" || x.fits.length)
    .filter((x) => !q || `${x.d.code} ${x.d.name} ${x.d.targets.map((z) => z.z + " " + z.name).join(" ")}`.toLowerCase().includes(q));
  const bySection = new Map(ORDER.map((k) => [k, []]));
  for (const x of rows) bySection.get(sectionOf(x.d))?.push(x);

  const search = h("input", { class: "m-input gn-dsearch", type: "search", value: filter.q, placeholder: t("Search code, name or target"), "aria-label": t("Search Disciplines"), autocomplete: "off" });
  search.addEventListener("input", () => { filter.q = search.value; const pos = search.selectionStart; redraw(); const s2 = document.querySelector(".gn-dsearch"); s2?.focus(); s2?.setSelectionRange(pos, pos); });

  const sections = [...bySection].filter(([, list]) => list.length).map(([key, list]) =>
    h("section", { class: "gn-card gn-pane" },
      h("h3", { class: "m-section-title" }, key === "other" ? t("Several Distances") : key, h("span", { class: "gn-meta" }, String(list.length))),
      h("ul", { class: "gn-list" }, list.map((x) => row(x)))));

  const total = data.disciplines.length;
  return h("div", { class: "gn-page gn-disc" },
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" }, h("h2", { class: "gn-h1" }, t("Disciplines")),
        h("span", { class: "gn-meta" }, filter.mode === "all" ? tn(total, "{n} discipline", "{n} disciplines") : t("{n} of {m} fit your guns", { n: rows.length, m: total })))),
    h("div", { class: "gn-filters" },
      seg([["mine", t("With My Guns")], ["all", t("All")]], filter.mode, (v) => { filter.mode = v; redraw(); }, t("Show")),
      search),
    h("p", { class: "m-hint" }, t("Help only: gun type, caliber class, bore and action are read from the discipline names, and \"Check\" means a gun lacks a detail (action or caliber). The Sporthandbuch decides. Codes with xx are groups of disciplines.")),
    sections.length ? sections : h("div", { class: "gn-empty" }, icon("list", { cls: "gn-emptyico" }),
      h("b", {}, filter.mode === "mine" && !guns.length ? t("No guns yet") : t("Nothing found")),
      h("p", {}, filter.mode === "mine" && !guns.length ? t("Add a gun to see the disciplines that fit it.") : t("Try another search or show all disciplines."))),
    data.training?.length ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Training at a Shorter Distance")),
      h("ul", { class: "gn-list" }, data.training.map((x) => h("li", { class: "gn-li" }, h("span", { class: "gn-litext" }, h("span", {}, x.text)))))) : null,
    h("p", { class: "m-hint gn-source" }, t("Source: {src}", { src: data.source })));
}

function row({ d, fits }) {
  return h("li", { class: "gn-li gn-dli" },
    h("span", { class: "gn-litext" },
      h("span", { class: "gn-dcode" }, d.code),
      h("b", {}, d.name),
      h("span", { class: "gn-chips" },
        d.targets.map((z) => h("span", { class: "m-tag gn-ztag", title: z.name }, h("b", {}, z.z), h("span", {}, z.name))),
        reqTags(d).map((x) => h("span", { class: "gn-req" }, x))),
      fits.length ? h("span", { class: "gn-dguns" }, icon("gun", { cls: "gn-dgunico" }),
        fits.map((f) => h("span", { class: f.fit === "yes" ? "gn-dfit" : "gn-dcheck" }, gunName(f.gun) + (f.fit === "yes" ? "" : ` (${t("Check")})`)))) : null));
}

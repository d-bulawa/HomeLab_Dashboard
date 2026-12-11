// Disciplines section: every code of the BDS Kennziffernliste with its programme, class rules and references to
// the Sporthandbuch (disciplines/bds.json). Filter "With My Guns" (default) shows only disciplines one of the
// active guns probably fits (model/disciplines.js), "All" shows every one; group by programme, distance, part,
// gun type or WBK, filter by part, gun type and WBK, search. A tap opens the discipline sheet (openSheet): course
// of fire, class rules, cartridge list, targets as vector faces, references. Static rule data, no personal data.
import { h, icon, clear, seg, select } from "./dom.js";
import { gunName } from "./guns.js";
import { openSheet } from "./sheet.js";
import { faceSvg } from "./target-svg.js";
import { typeName } from "./targets.js";
import { loadTypes } from "../data/target-types.js";
import { gunsFor, groupKey, gunGroup, searchText, inList } from "../model/disciplines.js";
import { t, tn } from "../i18n.js";

let cache = null;
function loadDisciplines() {
  if (!cache) cache = fetch("./disciplines/bds.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("load"); return r.json(); }).catch((e) => { cache = null; throw e; });
  return cache;
}

// kept while the page is open
let filter = { mode: "mine", q: "", by: "programme", part: "", gun: "", wbk: "" };

export function mountDisciplines(app, root) {
  const { store } = app;
  let data = null, failed = false, types = null;
  const draw = () => {
    if (!data) { clear(root, failed ? h("div", { class: "gn-empty" }, icon("warn", { cls: "gn-emptyico" }), h("b", {}, t("Disciplines could not be loaded"))) : h("div", { class: "gn-empty" }, h("span", { class: "gn-spinner", "aria-hidden": "true" }), t("Loading…"))); return; }
    clear(root, page(app, data, draw, () => types));
  };
  loadDisciplines().then((d) => { data = d; draw(); }, () => { failed = true; draw(); });
  loadTypes().then((m) => { types = m; }, () => {});
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("role")) draw(); });
  return { destroy: unsub };
}

const GUN = { short: "Short Guns", long: "Rifles", shotgun: "Shotguns", air: "Air Guns", other: "Other Guns" };
const KIND = { pistol: "Pistol", revolver: "Revolver", rifle: "Rifle", shotgun: "Shotgun", air: "Air Gun", other: "Muzzle Loader / Other" };
const WBK = { green: "Green WBK", yellow: "Yellow WBK", both: "Green or Yellow WBK" };
const ACTION = { semi: "Self-Loading", bolt: "Bolt Action", lever: "Lever Action", pump: "Pump Action", single: "Single Shot", other: "Other Action" };
const SIGHT = { open: "Open Sights", optical: "Optical Sight", aperture: "Aperture Sight" };
const WHY = {
  kind: "Gun type does not fit", caliber: "Check the caliber", bore: "Check the bore", case: "Check the case length (47 mm limit)", action: "Gun has no action entered",
  service: "Service gun rules: check the model", historic: "Historic design: check the model and year", barrel: "Check the barrel length", "single-action": "Single action only: check the gun", muzzleloader: "Muzzle loader: check the gun",
};
const BY = [["programme", "Programme"], ["distance", "Distance"], ["part", "Handbook Part"], ["gun", "Gun Type"], ["wbk", "WBK"]];
const DIST_ORDER = ["10", "15", "25", "50", "100", "300", "several"];

/** Requirement tags of a class (English UI words; the rule text stays German in the sheet). */
function reqTags(d, data) {
  const out = (d.kinds || []).map((k) => t(KIND[k] || k));
  const c = d.cal || {};
  if (c.rimfire) out.push(t("Rimfire (KK)"));
  if (c.pistol) out.push(t("Pistol Cartridge (KW)"));
  if (c.list || c.lists) out.push(t("Cartridge List"));
  if (c.notList) out.push(t("No Pistol Cartridges"));
  if (c.centrefire && !c.list) out.push(t("Centre Fire"));
  if (c.bore?.max != null) out.push(t("Bore up to {mm} mm", { mm: String(c.bore.max).replace(".", ",") }));
  if (c.bore?.over != null) out.push(t("Bore over {mm} mm", { mm: String(c.bore.over).replace(".", ",") }));
  if (c.bore?.min != null && c.bore.max == null) out.push(t("Bore from {mm} mm", { mm: String(c.bore.min).replace(".", ",") }));
  if (c.caseLen?.under != null) out.push(t("Case under {mm} mm", { mm: c.caseLen.under }));
  if (c.caseLen?.min != null) out.push(t("Case from {mm} mm", { mm: c.caseLen.min }));
  if (d.action?.length) out.push(d.action.map((a) => t(ACTION[a] || a)).join(" / "));
  if (d.sight) out.push(t(SIGHT[d.sight]));
  return out;
}

function groupLabel(key, by, data) {
  if (by === "programme") return data.programmes.find((p) => p.id === key)?.title || key;
  if (by === "part") return data.parts[key]?.title || key;
  if (by === "gun") return t(GUN[key] || key);
  if (by === "wbk") return t(WBK[key] || key);
  return key === "several" ? t("Several Distances") : `${key} m`;
}
function groupOrder(by, data) {
  if (by === "programme") return data.programmes.map((p) => p.id);
  if (by === "part") return Object.keys(data.parts);
  if (by === "gun") return Object.keys(GUN);
  if (by === "wbk") return ["green", "yellow", "both"];
  return DIST_ORDER;
}

function page(app, data, redraw, types) {
  const guns = Object.values(app.book.guns).filter((g) => !g.archived);
  const carts = data.cartridges;
  const q = filter.q.trim().toLowerCase();
  const rows = data.disciplines.map((d) => ({ d, fits: gunsFor(d, guns, carts) }))
    .filter((x) => filter.mode === "all" || x.fits.length)
    .filter((x) => (!filter.part || x.d.part === filter.part) && (!filter.gun || gunGroup(x.d) === filter.gun) && (!filter.wbk || x.d.wbk === filter.wbk || x.d.wbk === "both"))
    .filter((x) => !q || searchText(x.d).includes(q));
  const order = groupOrder(filter.by, data);
  const groups = new Map(order.map((k) => [k, []]));
  for (const x of rows) { const k = groupKey(x.d, filter.by); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }

  const search = h("input", { class: "m-input gn-dsearch", type: "search", value: filter.q, placeholder: t("Search code, name or target"), "aria-label": t("Search Disciplines"), autocomplete: "off" });
  search.addEventListener("input", () => { filter.q = search.value; const pos = search.selectionStart; redraw(); const s2 = document.querySelector(".gn-dsearch"); s2?.focus(); s2?.setSelectionRange(pos, pos); });
  const parts = [...new Set(data.disciplines.map((d) => d.part))];
  const set = (k) => (v) => { filter[k] = v; redraw(); };

  const sections = [...groups].filter(([, list]) => list.length).map(([key, list]) =>
    h("section", { class: "gn-card gn-pane" },
      h("h3", { class: "m-section-title" }, groupLabel(key, filter.by, data), h("span", { class: "gn-meta" }, String(list.length))),
      h("ul", { class: "gn-list" }, list.map((x) => row(app, data, x, types)))));

  const total = data.disciplines.length;
  const otherDisc = filter.mode === "all" && !filter.part && !filter.gun && !q;
  return h("div", { class: "gn-page gn-disc" },
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" }, h("h2", { class: "gn-h1" }, t("Disciplines")),
        h("span", { class: "gn-meta" }, filter.mode === "all" ? t("{n} of {m} disciplines", { n: rows.length, m: total }) : t("{n} of {m} fit your guns", { n: rows.length, m: total })))),
    h("div", { class: "gn-filters" },
      seg([["mine", t("With My Guns")], ["all", t("All")]], filter.mode, set("mode"), t("Show")),
      search),
    h("div", { class: "gn-filters gn-dfilters" },
      h("label", { class: "gn-dsel" }, h("span", { class: "m-label" }, t("Group By")), select(BY.map(([k, l]) => [k, t(l)]), filter.by, set("by"), t("Group By"))),
      h("label", { class: "gn-dsel" }, h("span", { class: "m-label" }, t("Handbook Part")), select([["", t("All Parts")], ...parts.map((p) => [p, data.parts[p]?.title || p])], filter.part, set("part"), t("Handbook Part"))),
      h("label", { class: "gn-dsel" }, h("span", { class: "m-label" }, t("Gun Type")), select([["", t("All Gun Types")], ...Object.entries(GUN).map(([k, l]) => [k, t(l)])], filter.gun, set("gun"), t("Gun Type"))),
      h("label", { class: "gn-dsel" }, h("span", { class: "m-label" }, t("WBK")), select([["", t("Any WBK")], ["green", t("Green WBK")], ["yellow", t("Yellow WBK")]], filter.wbk, set("wbk"), t("WBK")))),
    h("p", { class: "m-hint" }, t("Help only: the fit is read from the class rules and cartridge lists. \"Check\" means a detail is missing on the gun or the class has a rule the tool cannot test. The Sporthandbuch decides.")),
    sections.length ? sections : h("div", { class: "gn-empty" }, icon("list", { cls: "gn-emptyico" }),
      h("b", {}, filter.mode === "mine" && !guns.length ? t("No guns yet") : t("Nothing found")),
      h("p", {}, filter.mode === "mine" && !guns.length ? t("Add a gun to see the disciplines that fit it.") : t("Try another search or show all disciplines."))),
    otherDisc && data.more?.length ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("More Rulebooks Without a Code")),
      h("ul", { class: "gn-list" }, data.more.map((x) => h("li", { class: "gn-li" }, h("span", { class: "gn-litext" }, h("b", {}, x.title), h("span", { class: "gn-meta" }, x.text), refList(x.refs, data)))))) : null,
    data.training?.length && otherDisc ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Training at a Shorter Distance")),
      h("ul", { class: "gn-list" }, data.training.map((x) => h("li", { class: "gn-li" }, h("span", { class: "gn-litext" }, h("span", {}, x.text)))))) : null,
    h("p", { class: "m-hint gn-source" }, t("Source: {src}", { src: data.source })));
}

function row(app, data, { d, fits }, types) {
  return h("li", { class: "gn-li gn-dli" },
    h("button", { type: "button", class: "gn-lirow gn-drow", onclick: () => openDiscipline(app, data, d, types()) },
      h("span", { class: "gn-litext" },
        h("span", { class: "gn-dcode" }, d.pair ? `${d.code} · ${d.pair}` : d.code, h("span", { class: "gn-wbk", "data-wbk": d.wbk }, t(WBK[d.wbk]))),
        h("b", {}, d.cls),
        h("span", { class: "gn-meta" }, `${d.discipline} · ${d.distance}`),
        h("span", { class: "gn-chips" },
          (d.targets || []).map((z) => h("span", { class: "m-tag gn-ztag", title: z.name }, h("b", {}, z.z), h("span", {}, z.name))),
          reqTags(d, data).map((x) => h("span", { class: "gn-req" }, x))),
        fits.length ? h("span", { class: "gn-dguns" }, icon("gun", { cls: "gn-dgunico" }),
          fits.map((f) => h("span", { class: f.fit === "yes" ? "gn-dfit" : "gn-dcheck" }, gunName(f.gun) + (f.fit === "yes" ? "" : ` (${t("Check")})`)))) : null),
      icon("right", { cls: "gn-ico gn-chev" })));
}

function refText(r, data) {
  const p = data.parts[r.part];
  return [p?.title || r.part, r.sec, r.page && (/^[A-Z]/.test(r.page) || r.page.startsWith("PDF") ? r.page : t("page {p}", { p: r.page }))].filter(Boolean).join(" · ");
}
function refList(refs, data) {
  return h("ul", { class: "gn-refs" }, (refs || []).map((r) => h("li", {}, h("b", {}, refText(r, data)), r.what ? h("span", { class: "gn-meta" }, ` – ${r.what}`) : null,
    data.parts[r.part]?.version ? h("span", { class: "gn-meta gn-refver" }, data.parts[r.part].version) : null)));
}

/** Discipline sheet: course of fire, class rules, cartridges, targets, references. */
export function openDiscipline(app, data, d, types) {
  const prog = data.programmes.find((p) => p.id === d.programme);
  const guns = Object.values(app.book.guns).filter((g) => !g.archived);
  const fits = gunsFor(d, guns, data.cartridges);
  const lists = [d.cal?.list, ...(d.cal?.lists || [])].filter(Boolean).map((id) => data.cartridges[id]).filter(Boolean);
  const notList = d.cal?.notList ? data.cartridges[d.cal.notList] : null;
  const myCals = new Set(guns.map((g) => g.caliber).filter(Boolean));
  const sec = (title, ...kids) => h("section", { class: "gn-dsec" }, h("h3", { class: "m-section-title" }, title), ...kids);
  const cartChips = (c) => h("div", { class: "gn-chips gn-carts" }, c.list.map((x) => h("span", { class: "m-tag", "data-mine": [...myCals].some((m) => inList(m, [x])) || null }, x)));
  openSheet({
    title: `${d.code} · ${d.cls}`,
    wide: true,
    body: () => h("div", { class: "gn-dsheet" },
      h("div", { class: "gn-chips" },
        h("span", { class: "gn-wbk", "data-wbk": d.wbk }, t(WBK[d.wbk])),
        h("span", { class: "m-tag" }, d.discipline), h("span", { class: "m-tag" }, d.distance),
        d.pair ? h("span", { class: "m-tag" }, t("Paired code {c}", { c: d.pair })) : null),
      sec(t("Your Guns"), fits.length
        ? h("ul", { class: "gn-list" }, fits.map((f) => h("li", { class: "gn-li" }, h("span", { class: "gn-litext" },
          h("b", { class: f.fit === "yes" ? "gn-dfit" : "gn-dcheck" }, gunName(f.gun) + (f.gun.caliber ? ` · ${f.gun.caliber}` : "")),
          h("span", { class: "gn-meta" }, f.fit === "yes" ? t("Probably fits") : f.why.map((w) => t(WHY[w] || w)).join(" · "))))))
        : h("p", { class: "gn-meta" }, guns.length ? t("None of your guns fits this class.") : t("No guns yet"))),
      prog ? sec(t("Course of Fire"), h("p", { class: "gn-dprog" }, prog.title),
        h("ul", { class: "gn-dlist" }, prog.course.map((x) => h("li", {}, x))),
        prog.notes?.length ? h("ul", { class: "gn-dlist gn-meta" }, prog.notes.map((x) => h("li", {}, x))) : null) : null,
      sec(t("Class Rules"), h("div", { class: "gn-chips" }, reqTags(d, data).map((x) => h("span", { class: "m-tag" }, x))),
        d.specs?.length ? h("ul", { class: "gn-dlist" }, d.specs.map((x) => h("li", {}, x))) : null),
      lists.length ? sec(t("Allowed Cartridges"), ...lists.flatMap((c) => [h("p", { class: "gn-meta" }, c.title), cartChips(c)])) : null,
      notList ? sec(t("Not Allowed"), h("p", { class: "gn-meta" }, notList.title), cartChips(notList)) : null,
      d.targets?.length ? sec(t("Targets"), h("div", { class: "gn-dfaces" }, d.targets.map((z) => {
        const type = z.type && types?.get ? types.get(z.type) : types?.[z.type];
        return h("figure", { class: "gn-dface" }, type ? faceSvg(type, { label: z.name }) : h("div", { class: "gn-dnoface" }, z.z),
          h("figcaption", {}, h("b", {}, z.z), h("span", {}, z.name), type && !type.verified ? h("span", { class: "gn-meta" }, t("unverified")) : null));
      }))) : null,
      sec(t("References"), refList(d.refs, data)),
      h("p", { class: "m-hint" }, t("Short summary in our own words. The official Sporthandbuch of the BDS decides; look up details at the references."))),
  });
}

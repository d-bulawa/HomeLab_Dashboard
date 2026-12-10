// Sessions section: trainings and competitions, newest first by month. Adding one is meant for the range:
// gun, ammunition, discipline and venue come from the last session, shots and series are big number fields.
// The session books its ammunition out (model/sessions.js) and counts towards the gun's rounds.
import { h, icon, btn, iconButton, clear, seg } from "./dom.js";
import { openSheet, field, input } from "./sheet.js";
import { fab, guardedNotes, gunName } from "./guns.js";
import { ammoName } from "./ammo.js";
import { sessionTargets } from "./targets.js";
import { newId } from "../model/ids.js";
import { putSession, sessionParts, seriesTotal, seriesAverage, sortedSessions, lastDefaults, usedValues } from "../model/sessions.js";
import { stockOf } from "../model/stock.js";
import { todayIso, monthOf } from "../model/dates.js";
import * as F from "./fmt.js";
import { t, tn, getLang } from "../i18n.js";

export const KINDS = [["training", "Training"], ["competition", "Competition"]];

export function mountSessions(app, root) {
  const { store } = app;
  const draw = () => {
    const s = store.get();
    const id = s.view.sessions;
    clear(root, id && s.book.sessions[id] ? detail(app, s.book.sessions[id]) : list(app));
  };
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("view") || changed.has("role")) draw(); });
  return { destroy: unsub };
}

function list(app) {
  const book = app.book;
  const all = sortedSessions(book);
  const canAdd = app.writable && Object.values(book.guns).some((g) => !g.archived);
  const year = todayIso().slice(0, 4);
  const thisYear = all.filter((s) => s.date.startsWith(year));
  const wrap = h("div", { class: "gn-page" },
    h("div", { class: "gn-pagehead" },
      h("h2", { class: "gn-h2" }, t("Sessions"), h("span", { class: "gn-count" }, F.int(all.length))),
      canAdd ? btn(t("Add Session"), () => sessionForm(app, null), { iconName: "plus", cls: "gn-addbtn" }) : null));
  if (!all.length) {
    wrap.append(h("div", { class: "gn-empty" }, icon("calendar", { cls: "gn-emptyico" }), h("b", {}, t("No sessions yet")),
      h("p", {}, Object.keys(book.guns).length ? t("Log a training or competition: the shots are booked out of the ammunition and counted for the gun.") : t("Add a gun first, then log your sessions.")),
      canAdd ? btn(t("Add Session"), () => sessionForm(app, null), { iconName: "plus" }) : null));
    return wrap;
  }
  wrap.append(h("div", { class: "m-kpis gn-kpis" },
    h("div", { class: "m-kpi" }, h("b", {}, F.int(thisYear.length)), h("span", {}, t("Sessions {year}", { year }))),
    h("div", { class: "m-kpi" }, h("b", {}, F.int(thisYear.reduce((a, s) => a + s.shots, 0))), h("span", {}, t("Shots {year}", { year }))),
    h("div", { class: "m-kpi" }, h("b", {}, F.int(thisYear.filter((s) => s.kind === "competition").length)), h("span", {}, t("Competitions")))));
  let month = "", group = null;
  const groups = h("div", { class: "gn-months" });
  for (const s of all) {
    const m = monthOf(s.date);
    if (m !== month) { month = m; group = h("ul", { class: "gn-card gn-sesslist" }); groups.append(h("section", { class: "gn-month" }, h("h3", { class: "m-section-title" }, F.month(m)), group)); }
    group.append(h("li", {}, sessionRow(app, s)));
  }
  wrap.append(groups);
  if (canAdd) wrap.append(fab(t("Add Session"), () => sessionForm(app, null)));
  return wrap;
}

function sessionRow(app, s) {
  const g = app.book.guns[s.gunId];
  const tot = seriesTotal(s);
  return h("button", { type: "button", class: "gn-sessrow", onclick: () => app.open("sessions", s.id) },
    h("span", { class: "gn-sessdate" }, h("b", {}, new Date(`${s.date}T12:00:00`).getDate()), h("span", {}, F.monthShort(s.date))),
    h("span", { class: "gn-litext" },
      h("b", {}, s.discipline || t(KINDS.find(([k]) => k === s.kind)[1])),
      h("span", { class: "gn-meta" }, [g ? gunName(g) : "", s.venue].filter(Boolean).join(" · "))),
    s.kind === "competition" ? h("span", { class: "m-tag", "data-accent": "" }, s.place ? t("Place {n}", { n: F.int(s.place) }) : t("Competition")) : null,
    h("span", { class: "gn-sessnums" }, tot != null ? h("b", {}, F.dec(tot, tot % 1 ? 1 : 0)) : null, h("span", {}, tn(s.shots, "{n} shot", "{n} shots"))));
}

function detail(app, s) {
  const book = app.book;
  const g = book.guns[s.gunId];
  const m = book.ammo[s.ammoId];
  const tot = seriesTotal(s), avg = seriesAverage(s);
  const row = (k, v) => [h("dt", {}, k), h("dd", {}, v)];
  return h("div", { class: "gn-page gn-detail" },
    h("div", { class: "gn-back" }, btn(t("All Sessions"), () => app.open("sessions", null), { iconName: "left", variant: "ghost", cls: "gn-small" })),
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" },
        h("span", { class: "gn-caliber" }, t(KINDS.find(([k]) => k === s.kind)[1])),
        h("h2", { class: "gn-h1" }, s.discipline || (s.kind === "competition" ? s.event || t("Competition") : t("Training"))),
        h("span", { class: "gn-meta" }, [F.date(s.date), s.venue].filter(Boolean).join(" · "))),
      app.writable ? h("div", { class: "gn-acts" },
        btn(t("Edit"), () => sessionForm(app, s), { iconName: "edit", variant: "ghost", cls: "gn-small" }),
        btn(t("Delete"), () => app.act(async () => { await app.remove(sessionParts(book, s.id), t("Session deleted"), "Session deleted"); app.open("sessions", null); }), { iconName: "trash", variant: "ghost", cls: "gn-small" })) : null),
    h("div", { class: "m-kpis gn-kpis" },
      h("div", { class: "m-kpi" }, h("b", {}, F.int(s.shots)), h("span", {}, t("Shots"))),
      h("div", { class: "m-kpi" }, h("b", {}, tot == null ? "–" : F.dec(tot, tot % 1 ? 1 : 0)), h("span", {}, t("Result"))),
      h("div", { class: "m-kpi" }, h("b", {}, avg == null ? "–" : F.dec(avg, 1)), h("span", {}, t("Per Series"))),
      s.kind === "competition" ? h("div", { class: "m-kpi", "data-hot": s.place && s.place <= 3 ? "" : null }, h("b", {}, s.place ? (s.field ? `${F.int(s.place)}/${F.int(s.field)}` : F.int(s.place)) : "–"), h("span", {}, t("Place"))) : null),
    s.series.length ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Series")),
      h("ol", { class: "gn-series" }, s.series.map((v, i) => h("li", {}, h("span", {}, t("Series {n}", { n: i + 1 })), h("b", {}, F.dec(v, v % 1 ? 1 : 0)))))) : null,
    h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Details")),
      h("dl", { class: "m-facts gn-facts" },
        row(t("Gun"), g ? h("button", { type: "button", class: "gn-link", onclick: () => { app.open("guns", g.id); app.setTab("guns"); } }, gunName(g)) : "–"),
        row(t("Ammunition"), m ? h("button", { type: "button", class: "gn-link", onclick: () => { app.open("ammo", m.id); app.setTab("ammo"); } }, `${m.caliber} · ${ammoName(m)}`) : t("Not booked out")),
        s.kind === "competition" ? [row(t("Event"), s.event || "–"), row(t("Organizer"), s.organizer || "–")] : null,
        row(t("Weather"), s.weather || "–"),
        s.notes ? row(t("Notes"), h("span", { class: "gn-notes" }, s.notes)) : null)),
    sessionTargets(app, s.id));
}

/** The form, also used from a gun's page (gunId preset). */
export function sessionForm(app, s, { gunId } = {}) {
  const book = app.book;
  const isNew = !s;
  const d = isNew ? lastDefaults(book, gunId) : s;
  let kind = s?.kind || "training";
  const date = input(s?.date || todayIso(), { type: "date", max: todayIso() });
  const venue = input(d.venue || "", { maxlength: 80, list: "gn-venues" });
  const guns = Object.values(book.guns).filter((g) => !g.archived || g.id === d.gunId);
  const gun = h("select", { class: "m-select" }, guns.map((g) => h("option", { value: g.id, selected: g.id === d.gunId }, `${gunName(g)}${g.caliber ? " · " + g.caliber : ""}`)));
  const discipline = input(d.discipline || "", { maxlength: 60, list: "gn-sdisc" });
  const discList = h("datalist", { id: "gn-sdisc" });
  const ammo = h("select", { class: "m-select" });
  const shots = input(d.shots ? String(d.shots) : "", { type: "text", inputmode: "numeric", class: "m-input gn-bigqty", "aria-label": t("Shots") });
  const stockInfo = h("p", { class: "m-hint", "aria-live": "polite" });
  const seriesBox = h("div", { class: "gn-seriesin" });
  const totalInfo = h("p", { class: "gn-total", "aria-live": "polite" });
  const weather = input(s?.weather || "", { maxlength: 80, placeholder: t("e.g. sunny, wind from left") });
  const notes = guardedNotes(s?.notes || "");
  const event = input(s?.event || "", { maxlength: 80 });
  const organizer = input(s?.organizer || "", { maxlength: 80 });
  const place = input(s?.place ?? "", { type: "text", inputmode: "numeric" });
  const fieldSize = input(s?.field ?? "", { type: "text", inputmode: "numeric" });
  const compBox = h("div", { class: "gn-formgrid", hidden: kind !== "competition" }, field(t("Event"), event), field(t("Organizer"), organizer), field(t("Place"), place), field(t("Participants"), fieldSize));
  const err = h("div", { class: "m-notice", "data-level": "error", role: "alert", hidden: true });

  function fillAmmo(keep) {
    const g = book.guns[gun.value];
    const list = Object.values(book.ammo).filter((m) => !m.archived || m.id === keep);
    const fits = list.filter((m) => !g?.caliber || m.caliber === g.caliber);
    const rest = list.filter((m) => !fits.includes(m));
    ammo.replaceChildren(h("option", { value: "" }, t("No booking")),
      fits.length ? h("optgroup", { label: g?.caliber || t("Ammunition") }, fits.map((m) => h("option", { value: m.id, selected: m.id === keep }, `${ammoName(m)} (${F.int(stockOf(book, m.id))})`))) : null,
      rest.length ? h("optgroup", { label: t("Other Calibers") }, rest.map((m) => h("option", { value: m.id, selected: m.id === keep }, `${m.caliber} · ${ammoName(m)}`))) : null);
    if (!keep && fits[0]) ammo.value = fits[0].id;
    discList.replaceChildren(...[...new Set([...(g?.disciplines || []), ...usedValues(book, "discipline")])].map((v) => h("option", { value: v })));
  }
  function series() { return [...seriesBox.querySelectorAll("input")].map((i) => F.parseNum(i.value)).filter((v) => v != null); }
  function addSeries(v = "") {
    const n = seriesBox.children.length + 1;
    const inp = input(v === "" ? "" : getLang() === "de" ? String(v).replace(".", ",") : String(v), { type: "text", inputmode: "decimal", class: "m-input gn-seriesval", "aria-label": t("Series {n}", { n }) });
    inp.addEventListener("input", update);
    seriesBox.append(h("label", { class: "gn-seriesitem" }, h("span", {}, F.int(n)), inp));
    return inp;
  }
  function update() {
    const m = book.ammo[ammo.value];
    const n = parseInt(shots.value, 10) || 0;
    const before = m ? stockOf(book, m.id) + (s && s.ammoId === m.id ? s.shots : 0) : 0;
    stockInfo.textContent = m ? (n > before ? t("Only {n} in stock: the stock will go below zero.", { n: F.int(before) }) : t("Stock after: {n}", { n: F.int(before - n) })) : t("Shots are not booked out of any ammunition.");
    const v = series();
    totalInfo.textContent = v.length ? t("Total {t} · {n} series", { t: F.dec(v.reduce((a, b) => a + b, 0), 1), n: F.int(v.length) }) : "";
  }
  gun.addEventListener("change", () => { fillAmmo(""); const g = book.guns[gun.value]; if (!discipline.value && g?.disciplines?.[0]) discipline.value = g.disciplines[0]; update(); });
  ammo.addEventListener("change", update);
  shots.addEventListener("input", update);
  fillAmmo(d.ammoId);
  for (const v of s?.series || []) addSeries(v);
  if (!seriesBox.children.length) addSeries();
  update();

  const form = h("form", { class: "gn-form" },
    h("datalist", { id: "gn-venues" }, usedValues(book, "venue").map((v) => h("option", { value: v }))), discList,
    field(t("Kind"), seg(KINDS.map(([k, l]) => [k, t(l)]), kind, (x) => { kind = x; compBox.hidden = kind !== "competition"; }, t("Kind"))),
    h("div", { class: "gn-formgrid" }, field(t("Date"), date), field(t("Range or Club"), venue)),
    h("div", { class: "gn-formgrid" }, field(t("Gun"), gun), field(t("Discipline"), discipline)),
    field(t("Ammunition"), ammo),
    field(t("Shots"), shots), h("div", { class: "gn-chips" }, [10, 20, 30, 40, 60].map((n) => h("button", { type: "button", class: "m-chip", onclick: () => { shots.value = String(n); update(); } }, F.int(n)))),
    stockInfo,
    h("div", { class: "m-field gn-field" }, h("span", { class: "m-label" }, t("Results per Series")), seriesBox,
      h("div", { class: "gn-seriesbar" }, btn(t("Add Series"), () => addSeries().focus(), { iconName: "plus", variant: "ghost", cls: "gn-small" }), totalInfo)),
    compBox,
    field(t("Weather"), weather),
    ...notes.el, err,
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t(isNew ? "Save Session" : "Save"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.hidden = true;
    const n = parseInt(shots.value, 10);
    const bad = (msg) => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: "nearest" }); };
    if (!gun.value) return bad(t("Choose a gun."));
    if (!Number.isFinite(n) || n < 0 || n > 5000) return bad(t("Enter the number of shots."));
    const raw = [...seriesBox.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
    const vals = raw.map(F.parseNum);
    if (vals.some((v) => v == null || v < 0 || v > 1000)) return bad(t("Each series result must be a number from 0 to 1000."));
    const opt = (el) => { const x = parseInt(el.value, 10); return Number.isFinite(x) && x > 0 ? x : null; };
    if (!notes.check()) return;
    const data = { date: date.value || todayIso(), kind, venue: venue.value.trim(), gunId: gun.value, ammoId: ammo.value, discipline: discipline.value.trim(), shots: n, series: vals,
      weather: weather.value.trim(), notes: notes.value.trim(),
      organizer: kind === "competition" ? organizer.value.trim() : "", event: kind === "competition" ? event.value.trim() : "",
      place: kind === "competition" ? opt(place) : null, field: kind === "competition" ? opt(fieldSize) : null };
    app.act(async () => {
      const id = await app.update((dr) => putSession(dr, { id: s?.id || newId("s"), ...data }, () => newId("b")).id, isNew ? "Session added" : "Session changed");
      close();
      app.toast(t(isNew ? "Session saved" : "Saved"));
      if (isNew) app.open("sessions", id);
    });
  });
  const { close } = openSheet({ title: t(isNew ? "Add Session" : "Edit Session"), body: () => form, wide: true });
}

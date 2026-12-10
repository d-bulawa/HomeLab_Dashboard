// Guns section: list of guns (photo, caliber, round count, service state) and the detail of one gun with its
// facts (serial number masked until "Show"), photos and accessories. Forms open in sheets.
import { h, icon, btn, iconButton, clear, seg, select } from "./dom.js";
import { openSheet, field, input, textarea } from "./sheet.js";
import { shrinkPhoto } from "./photos.js";
import { newId } from "../model/ids.js";
import { roundsOf, maintenance } from "../model/rounds.js";
import { mentionsStorage, maskSerial } from "../model/privacy.js";
import { todayIso } from "../model/dates.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";
import { sessionForm } from "./sessions.js";
import { meter } from "./stats.js";
import { snack } from "./snack.js";
import { sortedSessions, seriesTotal } from "../model/sessions.js";

export const GUN_KINDS = [["pistol", "Pistol"], ["revolver", "Revolver"], ["rifle", "Rifle"], ["shotgun", "Shotgun"], ["air", "Air Gun"], ["other", "Other"]];
export const GUN_ACTIONS = [["", "Not Given"], ["semi", "Self-Loading"], ["bolt", "Bolt Action"], ["lever", "Lever Action"], ["pump", "Pump Action"], ["single", "Single Shot"], ["other", "Other"]];
export const ACC_KINDS = [["sight", "Sight"], ["optic", "Optic"], ["magazine", "Magazine"], ["suppressor", "Suppressor (Note)"], ["cleaning", "Cleaning Kit"], ["case", "Case"], ["other", "Other"]];
export const CALIBERS = ["9 mm Luger", ".223 Remington", "5.56×45 mm NATO", ".22 lr", ".38 Special", ".357 Magnum", ".45 ACP", "4.5 mm (.177)"];
const kindLabel = (k, list) => t((list.find(([v]) => v === k) || [k, k])[1]);
export const gunName = (g) => [g.maker, g.model].filter(Boolean).join(" ") || t("Unnamed Gun");

export function mountGuns(app, root) {
  const { store } = app;
  let photoUrls = new Map();
  const draw = () => {
    const s = store.get();
    const id = s.view.guns;
    clear(root, id && s.book.guns[id] ? detail(app, s.book.guns[id], photoUrls) : list(app, photoUrls));
  };
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("view") || changed.has("role")) draw(); });
  return { destroy: unsub };
}

// ── list ──
function list(app, photoUrls) {
  const book = app.book;
  const guns = Object.values(book.guns).sort((a, b) => gunName(a).localeCompare(gunName(b)));
  const active = guns.filter((g) => !g.archived), archived = guns.filter((g) => g.archived);
  const wrap = h("div", { class: "gn-page" },
    h("div", { class: "gn-pagehead" },
      h("h2", { class: "gn-h2" }, t("Guns"), h("span", { class: "gn-count" }, F.int(active.length))),
      app.writable ? btn(t("Add Gun"), () => gunForm(app, null), { iconName: "plus", cls: "gn-addbtn" }) : null));
  if (!guns.length) {
    wrap.append(h("div", { class: "gn-empty" }, icon("gun", { cls: "gn-emptyico" }), h("b", {}, t("No guns yet")),
      h("p", {}, t("Add your first gun with maker, model and caliber. Storage places, safe codes and key hiding places are never stored.")),
      app.writable ? btn(t("Add Gun"), () => gunForm(app, null), { iconName: "plus" }) : null));
    return wrap;
  }
  wrap.append(h("div", { class: "gn-grid" }, active.map((g) => gunCard(app, g, photoUrls))));
  if (archived.length) wrap.append(h("details", { class: "gn-archived" }, h("summary", {}, tn(archived.length, "{n} archived gun", "{n} archived guns")), h("div", { class: "gn-grid" }, archived.map((g) => gunCard(app, g, photoUrls)))));
  if (app.writable) wrap.append(fab(t("Add Gun"), () => gunForm(app, null)));
  return wrap;
}

export function fab(label, onClick) {
  return h("button", { type: "button", class: "gn-fab", "aria-label": label, title: label, onclick: onClick }, icon("plus", { cls: "" }));
}

function gunCard(app, g, photoUrls) {
  const m = maintenance(app.book, g.id);
  const thumb = h("span", { class: "gn-cardthumb", "aria-hidden": "true" }, icon("gun", { cls: "gn-thumbico" }));
  if (g.photos[0]) photo(app, g.photos[0], photoUrls).then((url) => { if (url) thumb.replaceChildren(h("img", { src: url, alt: "" })); });
  return h("button", { type: "button", class: "gn-card gn-guncard", onclick: () => app.open("guns", g.id) },
    thumb,
    h("span", { class: "gn-cardtext" },
      h("b", {}, gunName(g)),
      h("span", { class: "gn-meta" }, [g.caliber, kindLabel(g.kind, GUN_KINDS)].filter(Boolean).join(" · ")),
      h("span", { class: "gn-cardfoot" },
        h("span", { class: "gn-rounds" }, tn(m.rounds, "{n} round", "{n} rounds")),
        m.due ? h("span", { class: "m-tag gn-due", "data-level": "warn" }, t("Service Due")) : m.soon ? h("span", { class: "m-tag", "data-accent": "" }, t("Service Soon")) : null)));
}

async function photo(app, hash, cache) {
  if (cache.has(hash)) return cache.get(hash);
  const url = await app.backend.photoUrl(hash).catch(() => null);
  cache.set(hash, url);
  return url;
}

// ── detail ──
function detail(app, g, photoUrls) {
  const book = app.book;
  const m = maintenance(book, g.id);
  let shown = false;
  const serialVal = h("span", { class: "gn-serial" }, maskSerial(g.serial));
  const eye = g.serial ? iconButton("eye", t("Show Serial Number"), () => {
    shown = !shown;
    serialVal.textContent = maskSerial(g.serial, shown);
    eye.replaceChildren(icon(shown ? "eyeoff" : "eye", { cls: "" }));
    eye.setAttribute("aria-label", t(shown ? "Hide Serial Number" : "Show Serial Number")); eye.title = eye.getAttribute("aria-label");
    eye.setAttribute("aria-pressed", String(shown));
    if (shown) setTimeout(() => { if (shown && document.contains(eye)) eye.click(); }, 30000);   // hides itself again after 30 s
  }, { cls: "gn-eye" }) : null;
  eye?.setAttribute("data-size", "xs");
  eye?.setAttribute("aria-pressed", "false");

  const facts = h("dl", { class: "m-facts gn-facts" },
    row(t("Caliber"), g.caliber || "–"),
    row(t("Kind"), kindLabel(g.kind, GUN_KINDS)),
    g.action ? row(t("Action"), kindLabel(g.action, GUN_ACTIONS)) : null,
    row(t("Serial Number"), g.restricted ? h("span", { class: "gn-meta" }, t("Only visible to editors")) : g.serial ? h("span", { class: "gn-serialrow" }, serialVal, eye) : "–"),
    row(t("Acquired"), g.acquired ? F.date(g.acquired) : "–"),
    row(t("Permit Entry"), g.restricted ? h("span", { class: "gn-meta" }, t("Only visible to editors")) : g.permit || "–"),
    row(t("Disciplines"), g.disciplines.length ? h("span", { class: "gn-chips" }, g.disciplines.map((d) => h("span", { class: "m-tag" }, d))) : "–"),
    row(t("Rounds"), h("span", {}, F.int(m.rounds), g.roundsBefore ? h("small", {}, ` · ${t("{n} before tracking", { n: F.int(g.roundsBefore) })}`) : null)),
    g.notes ? row(t("Notes"), h("span", { class: "gn-notes" }, g.notes)) : null);

  // Profile picture left of the facts = the first photo (scaled to fit, never cropped). Without a photo a
  // placeholder; for editors it opens the upload dialog. Any other photo can be made the profile picture.
  const canAdd = app.writable && g.photos.length < 8;
  const fileIn = canAdd ? h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic", hidden: true, onchange: () => { const f = fileIn.files?.[0]; fileIn.value = ""; if (f) addPhoto(app, g.id, f); } }) : null;
  let hero;
  if (g.photos[0]) {
    hero = h("figure", { class: "gn-gunhero" }, icon("gun", { cls: "gn-gunheroico" }));
    photo(app, g.photos[0], photoUrls).then((url) => { if (url) hero.replaceChildren(h("img", { src: url, alt: t("Profile picture of {name}", { name: gunName(g) }) })); });
  } else if (canAdd) {
    hero = h("button", { type: "button", class: "gn-gunhero gn-gunheroadd", onclick: () => fileIn.click() }, icon("camera", { cls: "gn-gunheroico" }), h("span", {}, t("Add Photo")));
  } else hero = h("figure", { class: "gn-gunhero" }, icon("gun", { cls: "gn-gunheroico" }), h("figcaption", {}, t("No photos")));

  const accs = Object.values(book.accessories).filter((a) => a.gunId === g.id).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const photos = h("div", { class: "gn-photos" });
  g.photos.forEach((hash, i) => {
    const cell = h("div", { class: "gn-photo" });
    photo(app, hash, photoUrls).then((url) => { if (url) cell.prepend(h("img", { src: url, alt: t("Photo of {name}", { name: gunName(g) }) })); });
    if (i === 0 && g.photos.length > 1) cell.append(h("span", { class: "m-tag gn-profiletag" }, icon("star", { cls: "" }), t("Profile Picture")));
    if (app.writable && i > 0) cell.append(iconButton("star", t("Use as Profile Picture"), () => app.act(async () => {
      await app.update((d) => { const p = d.guns[g.id].photos; if (p.includes(hash)) d.guns[g.id].photos = [hash, ...p.filter((x) => x !== hash)]; }, "Gun profile picture changed");
      app.toast(t("Profile picture changed"));
    }), { cls: "gn-photostar" }));
    if (app.writable) cell.append(iconButton("trash", t("Remove Photo"), () => app.act(async () => {
      await app.update((d) => { d.guns[g.id].photos = d.guns[g.id].photos.filter((x) => x !== hash); }, "Gun photo removed");
      app.toast(t("Photo removed"));
    }), { cls: "gn-photodel" }));
    photos.append(cell);
  });
  if (canAdd) photos.append(h("button", { type: "button", class: "gn-photo gn-photoadd", onclick: () => fileIn.click() }, icon("camera", { cls: "" }), h("span", {}, t("Add Photo"))), fileIn);

  return h("div", { class: "gn-page gn-detail" },
    h("div", { class: "gn-back" }, btn(t("All Guns"), () => app.open("guns", null), { iconName: "left", variant: "ghost", cls: "gn-small" })),
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" }, h("h2", { class: "gn-h1" }, gunName(g)), h("span", { class: "gn-meta" }, [g.caliber, kindLabel(g.kind, GUN_KINDS)].filter(Boolean).join(" · ")), g.archived ? h("span", { class: "m-tag" }, t("Archived")) : null),
      app.writable ? h("div", { class: "gn-acts" },
        btn(t("Edit"), () => gunForm(app, g), { iconName: "edit", variant: "ghost", cls: "gn-small" }),
        btn(t(g.archived ? "Restore" : "Archive"), () => app.act(() => app.update((d) => { d.guns[g.id].archived = !g.archived; }, g.archived ? "Gun restored from archive" : "Gun archived")), { variant: "ghost", cls: "gn-small" }),
        btn(t("Delete"), () => deleteGun(app, g), { iconName: "trash", variant: "ghost", cls: "gn-small" })) : null),
    m.due ? h("div", { class: "m-notice", "data-level": "warn", role: "status" }, t("Service due: {n} rounds since the last service (interval {i}).", { n: F.int(m.since), i: F.int(m.interval) })) : null,
    h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Details")), h("div", { class: "gn-factsgrid" }, hero, facts)),
    serviceSection(app, g),
    gunSessions(app, g),
    h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Photos")),
      g.photos.length || app.writable ? photos : h("p", { class: "m-hint" }, t("No photos")),
      app.writable ? h("p", { class: "m-hint" }, t("Photos are made small on this device and lose their location and camera data before upload.")) : null),
    h("section", { class: "gn-card gn-pane" },
      h("h3", { class: "m-section-title" }, t("Accessories"), app.writable ? btn(t("Add"), () => accForm(app, null, g.id), { iconName: "plus", variant: "ghost", cls: "gn-small" }) : null),
      accs.length ? h("ul", { class: "gn-list" }, accs.map((a) => accRow(app, a))) : h("p", { class: "m-hint" }, t("No accessories yet"))));
}

const row = (k, v) => [h("dt", {}, k), h("dd", {}, v)];

/** Service state (meter), "Log Service" and the service history of a gun. */
function serviceSection(app, g) {
  const m = maintenance(app.book, g.id);
  const list = [...g.services].sort((a, b) => b.date.localeCompare(a.date) || b.rounds - a.rounds);
  return h("section", { class: "gn-card gn-pane" },
    h("h3", { class: "m-section-title" }, t("Maintenance"), app.writable ? btn(t("Log Service"), () => serviceForm(app, g), { iconName: "wrench", variant: "ghost", cls: "gn-small" }) : null),
    m.interval ? meter(m) : h("p", { class: "m-hint" }, t("No service interval set. Set one under Edit to get a reminder.")),
    list.length ? h("ul", { class: "gn-list" }, list.map((v) => h("li", { class: "gn-li" },
      h("span", { class: "gn-litext" }, h("b", {}, F.date(v.date)), h("span", { class: "gn-meta" }, [t("at {n} rounds", { n: F.int(v.rounds) }), v.note].filter(Boolean).join(" · "))),
      app.writable ? h("span", { class: "gn-liacts" }, iconButton("trash", t("Delete Service Entry"), () => app.act(async () => {
        await app.update((d) => { d.guns[g.id].services = d.guns[g.id].services.filter((x) => x.id !== v.id); }, "Service entry deleted");
        snack(t("Service entry deleted"), { action: t("Undo"), onAction: () => app.act(() => app.update((d) => { if (d.guns[g.id] && !d.guns[g.id].services.some((x) => x.id === v.id)) d.guns[g.id].services.push(v); }, "Service entry deleted undone")) });
      }), { cls: "gn-xs" })) : null))) : null);
}

function serviceForm(app, g) {
  const date = input(todayIso(), { type: "date", max: todayIso() });
  const note = input("", { maxlength: 200, placeholder: t("e.g. full clean, spring replaced"), "data-autofocus": "" });
  const info = h("p", { class: "m-hint", "aria-live": "polite" });
  const upd = () => { info.textContent = t("Round count on that day: {n}", { n: F.int(roundsOf(app.book, g.id, { until: date.value || todayIso() })) }); };
  date.addEventListener("input", upd); upd();
  const form = h("form", { class: "gn-form" }, h("p", { class: "gn-meta" }, gunName(g)), field(t("Date"), date), info, field(t("Note"), note),
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t("Log Service"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d0 = date.value || todayIso();
    app.act(async () => {
      await app.update((d) => { d.guns[g.id].services.push({ id: newId("v"), date: d0, rounds: roundsOf(d, g.id, { until: d0 }), note: note.value.trim() }); }, "Service logged");
      close(); app.toast(t("Service logged"));
    });
  });
  const { close } = openSheet({ title: t("Log Service"), body: () => form });
}

/** The last sessions with this gun, and "Add Session" with the gun preset. */
function gunSessions(app, g) {
  const list = sortedSessions(app.book).filter((s) => s.gunId === g.id);
  return h("section", { class: "gn-card gn-pane" },
    h("h3", { class: "m-section-title" }, tn(list.length, "{n} session", "{n} sessions"), app.writable && !g.archived ? btn(t("Add Session"), () => sessionForm(app, null, { gunId: g.id }), { iconName: "plus", variant: "ghost", cls: "gn-small" }) : null),
    list.length ? h("ul", { class: "gn-list" }, list.slice(0, 5).map((s) => {
      const tot = seriesTotal(s);
      return h("li", { class: "gn-li" }, h("button", { type: "button", class: "gn-lirow", onclick: () => { app.open("sessions", s.id); app.setTab("sessions"); } },
        h("span", { class: "gn-litext" }, h("b", {}, s.discipline || F.date(s.date)), h("span", { class: "gn-meta" }, [F.date(s.date), s.venue].filter(Boolean).join(" · "))),
        h("span", { class: "gn-sessnums" }, tot != null ? h("b", {}, F.dec(tot, tot % 1 ? 1 : 0)) : null, h("span", {}, tn(s.shots, "{n} shot", "{n} shots")))));
    })) : h("p", { class: "m-hint" }, t("No sessions with this gun yet")));
}

function accRow(app, a) {
  return h("li", { class: "gn-li" },
    h("span", { class: "gn-litext" }, h("b", {}, a.name || kindLabel(a.kind, ACC_KINDS)), h("span", { class: "gn-meta" }, [kindLabel(a.kind, ACC_KINDS), a.notes].filter(Boolean).join(" · "))),
    app.writable ? h("span", { class: "gn-liacts" },
      iconButton("edit", t("Edit {name}", { name: a.name || kindLabel(a.kind, ACC_KINDS) }), () => accForm(app, a, a.gunId), { cls: "gn-xs" }),
      iconButton("trash", t("Delete {name}", { name: a.name || kindLabel(a.kind, ACC_KINDS) }), () => app.act(() => app.remove([["accessories", a.id]], t("Accessory deleted"), "Accessory deleted")), { cls: "gn-xs" })) : null);
}

async function addPhoto(app, gunId, file) {
  await app.act(async () => {
    app.toast(t("Preparing photo…"));
    const blob = await shrinkPhoto(file);
    const hash = await app.backend.uploadPhoto(blob);
    await app.update((d) => { const g = d.guns[gunId]; if (g && !g.photos.includes(hash) && g.photos.length < 8) g.photos.push(hash); }, "Gun photo added");
    app.toast(t("Photo added"));
  });
}

function deleteGun(app, g) {
  const book = app.book;
  const sessions = Object.values(book.sessions).filter((s) => s.gunId === g.id);
  if (sessions.length) { app.toast(t("This gun has {n} sessions. Archive it instead, or delete the sessions first.", { n: F.int(sessions.length) }), { error: true }); return; }
  const accs = Object.values(book.accessories).filter((a) => a.gunId === g.id).map((a) => ["accessories", a.id]);
  app.act(async () => { await app.remove([...accs, ["guns", g.id]], t("Gun deleted"), "Gun deleted"); app.open("guns", null); });
}

// ── forms ──
/** Notes field with the storage check: a note that looks like a storage place or code needs a second confirm. */
export function guardedNotes(value) {
  const ta = textarea(value, { rows: 3, maxlength: 2000 });
  const warn = h("div", { class: "m-notice", "data-level": "warn", role: "alert", hidden: true }, t("This note looks like it names a storage place, a safe, a code or keys. Mace Guns must not hold that. Remove it, or save again to keep the note as it is."));
  let confirmed = "";
  return {
    el: [field(t("Notes"), ta, t("No storage places, safe codes or key hiding places.")), warn],
    get value() { return ta.value; },
    /** true when saving may go on. */
    check() {
      if (!mentionsStorage(ta.value) || confirmed === ta.value) { warn.hidden = true; return true; }
      confirmed = ta.value; warn.hidden = false; warn.scrollIntoView({ block: "nearest" }); return false;
    },
  };
}

function gunForm(app, g) {
  const isNew = !g;
  const v = g || { maker: "", model: "", caliber: "", kind: "pistol", action: "", serial: "", acquired: "", permit: "", disciplines: [], notes: "", roundsBefore: 0, serviceInterval: 0 };
  const maker = input(v.maker, { maxlength: 60, "data-autofocus": "" });
  const model = input(v.model, { maxlength: 80 });
  const caliber = input(v.caliber, { maxlength: 30, list: "gn-calibers" });
  let kind = v.kind;
  const action = select(GUN_ACTIONS.map(([k, l]) => [k, t(l)]), v.action || "", () => {}, t("Action"));
  const serial = input(v.serial, { maxlength: 40 });
  const acquired = input(v.acquired, { type: "date", max: todayIso() });
  const permit = input(v.permit, { maxlength: 80, placeholder: t("e.g. WBK no., position") });
  const disc = input(v.disciplines.join(", "), { maxlength: 400, list: "gn-disciplines", placeholder: t("Comma separated") });
  const before = input(String(v.roundsBefore || ""), { type: "number", inputmode: "numeric", min: 0, step: 1 });
  const interval = input(String(v.serviceInterval || ""), { type: "number", inputmode: "numeric", min: 0, step: 50, placeholder: t("e.g. 1000") });
  const notes = guardedNotes(v.notes);
  const err = h("div", { class: "m-notice", "data-level": "error", role: "alert", hidden: true });
  const known = [...new Set(Object.values(app.book.guns).flatMap((x) => x.disciplines))];
  const form = h("form", { class: "gn-form" },
    h("datalist", { id: "gn-calibers" }, [...new Set([...CALIBERS, ...Object.values(app.book.guns).map((x) => x.caliber), ...Object.values(app.book.ammo).map((x) => x.caliber)])].filter(Boolean).map((c) => h("option", { value: c }))),
    h("datalist", { id: "gn-disciplines" }, known.map((c) => h("option", { value: c }))),
    h("div", { class: "gn-formgrid" }, field(t("Maker"), maker), field(t("Model"), model), field(t("Caliber"), caliber)),
    field(t("Kind"), seg(GUN_KINDS.map(([k, l]) => [k, t(l)]), kind, (x) => { kind = x; }, t("Kind"))),
    field(t("Action"), action, t("Used to suggest disciplines.")),
    h("div", { class: "gn-formgrid" },
      field(t("Serial Number"), serial, t("Hidden in the view until you press Show.")),
      field(t("Acquired"), acquired),
      field(t("Permit Entry"), permit)),
    field(t("Disciplines"), disc),
    h("div", { class: "gn-formgrid" },
      field(t("Rounds Before Tracking"), before, t("Shots fired before you used Mace Guns.")),
      field(t("Service Interval (Rounds)"), interval, t("Reminder after this many rounds; empty = off."))),
    ...notes.el, err,
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t(isNew ? "Add Gun" : "Save"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!maker.value.trim() && !model.value.trim()) { err.textContent = t("Enter a maker or a model."); err.hidden = false; return; }
    if (!notes.check()) return;
    const n = (el) => { const x = parseInt(el.value, 10); return Number.isFinite(x) && x > 0 ? x : 0; };
    const data = { maker: maker.value.trim(), model: model.value.trim(), caliber: caliber.value.trim(), kind, action: action.value, serial: serial.value.trim(), acquired: acquired.value, permit: permit.value.trim(),
      disciplines: [...new Set(disc.value.split(",").map((s) => s.trim()).filter(Boolean))], notes: notes.value.trim(), roundsBefore: n(before), serviceInterval: n(interval) };
    app.act(async () => {
      const id = await app.update((d) => {
        if (isNew) { const nid = newId("g"); d.guns[nid] = { id: nid, ...data, photos: [], services: [], archived: false }; return nid; }
        Object.assign(d.guns[g.id], data); return g.id;
      }, isNew ? "Gun added" : "Gun changed");
      close();
      app.toast(t(isNew ? "Gun added" : "Saved"));
      if (isNew) app.open("guns", id);
    });
  });
  const { close } = openSheet({ title: t(isNew ? "Add Gun" : "Edit Gun"), body: () => form, wide: true });
}

function accForm(app, a, gunId) {
  const isNew = !a;
  let kind = a?.kind || "magazine";
  const name = input(a?.name || "", { maxlength: 80, "data-autofocus": "" });
  const notes = guardedNotes(a?.notes || "");
  const gunSel = h("select", { class: "m-select" }, h("option", { value: "" }, t("Not tied to a gun")),
    Object.values(app.book.guns).map((g) => h("option", { value: g.id, selected: g.id === (a?.gunId ?? gunId) }, gunName(g))));
  const kindNote = h("p", { class: "m-hint", hidden: kind !== "suppressor" }, t("Suppressor: only a status note, no further details."));
  const form = h("form", { class: "gn-form" },
    field(t("Kind"), h("select", { class: "m-select", onchange: (e) => { kind = e.target.value; kindNote.hidden = kind !== "suppressor"; } }, ACC_KINDS.map(([k, l]) => h("option", { value: k, selected: k === kind }, t(l))))),
    kindNote,
    field(t("Name"), name),
    field(t("Gun"), gunSel),
    ...notes.el,
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t(isNew ? "Add" : "Save"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!name.value.trim() && !notes.value.trim()) { name.focus(); return; }
    if (!notes.check()) return;
    const data = { kind, name: name.value.trim(), gunId: gunSel.value, notes: notes.value.trim() };
    app.act(async () => {
      await app.update((d) => { if (isNew) { const id = newId("a"); d.accessories[id] = { id, ...data }; } else Object.assign(d.accessories[a.id], data); }, isNew ? "Accessory added" : "Accessory changed");
      close(); app.toast(t(isNew ? "Accessory added" : "Saved"));
    });
  });
  const { close } = openSheet({ title: t(isNew ? "Add Accessory" : "Edit Accessory"), body: () => form });
}

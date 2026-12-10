// Ammunition section: list with stock and cost per shot, detail with the booking history (purchase, use,
// correction) and quick bookings. The stock is never typed in directly: "Count" books the difference.
import { h, icon, btn, iconButton, clear, seg } from "./dom.js";
import { openSheet, field, input } from "./sheet.js";
import { fab, guardedNotes, CALIBERS } from "./guns.js";
import { newId } from "../model/ids.js";
import { ammoRows, ledger, stockOf, costPerShot, makeBooking, correctionTo } from "../model/stock.js";
import { todayIso } from "../model/dates.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";

export const ammoName = (m) => [m.maker, m.bullet, m.weight ? `${F.dec(m.weight, m.weight % 1 ? 1 : 0)} gr` : ""].filter(Boolean).join(" ") || m.caliber;
const KIND_LABEL = { purchase: "Purchase", use: "Use", correction: "Correction" };

export function mountAmmo(app, root) {
  const { store } = app;
  const draw = () => {
    const s = store.get();
    const id = s.view.ammo;
    clear(root, id && s.book.ammo[id] ? detail(app, s.book.ammo[id]) : list(app));
  };
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("view") || changed.has("role")) draw(); });
  return { destroy: unsub };
}

function list(app) {
  const rows = ammoRows(app.book);
  const active = rows.filter((m) => !m.archived), archived = rows.filter((m) => m.archived);
  const wrap = h("div", { class: "gn-page" },
    h("div", { class: "gn-pagehead" },
      h("h2", { class: "gn-h2" }, t("Ammunition"), h("span", { class: "gn-count" }, F.int(active.length))),
      app.writable ? btn(t("Add Ammunition"), () => ammoForm(app, null), { iconName: "plus", cls: "gn-addbtn" }) : null));
  if (!rows.length) {
    wrap.append(h("div", { class: "gn-empty" }, icon("box", { cls: "gn-emptyico" }), h("b", {}, t("No ammunition yet")),
      h("p", {}, t("Add a kind of ammunition, then book purchases. The stock follows from the bookings.")),
      app.writable ? btn(t("Add Ammunition"), () => ammoForm(app, null), { iconName: "plus" }) : null));
    return wrap;
  }
  wrap.append(h("div", { class: "gn-grid" }, active.map((m) => ammoCard(app, m))));
  if (archived.length) wrap.append(h("details", { class: "gn-archived" }, h("summary", {}, tn(archived.length, "{n} archived", "{n} archived")), h("div", { class: "gn-grid" }, archived.map((m) => ammoCard(app, m)))));
  if (app.writable) wrap.append(fab(t("Add Ammunition"), () => ammoForm(app, null)));
  return wrap;
}

function ammoCard(app, m) {
  return h("button", { type: "button", class: "gn-card gn-ammocard", onclick: () => app.open("ammo", m.id) },
    h("span", { class: "gn-cardtext" },
      h("span", { class: "gn-caliber" }, m.caliber),
      h("b", {}, ammoName(m)),
      m.lot ? h("span", { class: "gn-meta" }, t("Lot {lot}", { lot: m.lot })) : null),
    h("span", { class: "gn-stock" }, h("b", { "data-neg": m.stock < 0 ? "" : null }, F.int(m.stock)), h("span", {}, t("in stock")),
      m.cps != null ? h("small", {}, t("{price} per shot", { price: F.money(m.cps, { digits: 3 }) })) : null));
}

function detail(app, m) {
  const book = app.book;
  const rows = ledger(book, m.id).reverse();
  const stock = stockOf(book, m.id);
  const cps = costPerShot(book, m.id);
  const sessions = book.sessions;
  const table = h("table", { class: "m-table gn-ledger" },
    h("thead", {}, h("tr", {}, h("th", {}, t("Date")), h("th", {}, t("Booking")), h("th", { class: "m-num" }, t("Quantity")), h("th", { class: "m-num" }, t("Stock")), h("th", { class: "m-num gn-hidephone" }, t("Price")), app.writable ? h("th", { "aria-label": t("Actions") }) : null)),
    h("tbody", {}, rows.map((b) => h("tr", {},
      h("td", { class: "gn-nowrap" }, F.date(b.date)),
      h("td", {}, h("span", { class: "gn-bk", dataset: { kind: b.kind } }, t(KIND_LABEL[b.kind])), b.sessionId && sessions[b.sessionId] ? h("span", { class: "gn-meta" }, ` · ${t("Session")}`) : null, b.note ? h("span", { class: "gn-meta" }, ` · ${b.note}`) : null),
      h("td", { class: "m-num" }, `${b.kind === "use" || (b.kind === "correction" && b.qty < 0) ? "−" : "+"}${F.int(Math.abs(b.qty))}`),
      h("td", { class: "m-num" }, F.int(b.balance)),
      h("td", { class: "m-num gn-hidephone" }, b.kind === "purchase" && b.cents ? F.money(b.cents) : ""),
      app.writable ? h("td", { class: "gn-rowact" }, b.sessionId ? null : iconButton("trash", t("Delete Booking"), () => app.act(() => app.remove([["bookings", b.id]], t("Booking deleted"), "Ammunition booking deleted")), { cls: "gn-xs" })) : null))));

  const usedBy = Object.values(sessions).filter((s) => s.ammoId === m.id).length;
  return h("div", { class: "gn-page gn-detail" },
    h("div", { class: "gn-back" }, btn(t("All Ammunition"), () => app.open("ammo", null), { iconName: "left", variant: "ghost", cls: "gn-small" })),
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" }, h("span", { class: "gn-caliber" }, m.caliber), h("h2", { class: "gn-h1" }, ammoName(m)), m.lot ? h("span", { class: "gn-meta" }, t("Lot {lot}", { lot: m.lot })) : null, m.archived ? h("span", { class: "m-tag" }, t("Archived")) : null),
      app.writable ? h("div", { class: "gn-acts" },
        btn(t("Edit"), () => ammoForm(app, m), { iconName: "edit", variant: "ghost", cls: "gn-small" }),
        btn(t(m.archived ? "Restore" : "Archive"), () => app.act(() => app.update((d) => { d.ammo[m.id].archived = !m.archived; }, m.archived ? "Ammunition restored from archive" : "Ammunition archived")), { variant: "ghost", cls: "gn-small" }),
        btn(t("Delete"), () => {
          if (usedBy) { app.toast(t("Sessions use this ammunition. Archive it instead."), { error: true }); return; }
          const bks = Object.values(book.bookings).filter((b) => b.ammoId === m.id).map((b) => ["bookings", b.id]);
          app.act(async () => { await app.remove([...bks, ["ammo", m.id]], t("Ammunition deleted"), "Ammunition deleted"); app.open("ammo", null); });
        }, { iconName: "trash", variant: "ghost", cls: "gn-small" })) : null),
    h("div", { class: "m-kpis gn-kpis" },
      h("div", { class: "m-kpi" }, h("b", {}, F.int(stock)), h("span", {}, t("In Stock"))),
      h("div", { class: "m-kpi" }, h("b", {}, cps == null ? "–" : F.money(cps, { digits: 3 })), h("span", {}, t("Per Shot"))),
      h("div", { class: "m-kpi" }, h("b", {}, cps == null ? "–" : F.money(Math.max(0, stock) * cps, { digits: 0 })), h("span", {}, t("Stock Value")))),
    app.writable ? h("div", { class: "gn-quick" },
      btn(t("Purchase"), () => bookingForm(app, m, "purchase"), { iconName: "plus" }),
      btn(t("Use"), () => bookingForm(app, m, "use"), { iconName: "minus", variant: "ghost" }),
      btn(t("Count"), () => bookingForm(app, m, "count"), { iconName: "check", variant: "ghost" })) : null,
    h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("History")),
      rows.length ? h("div", { class: "gn-tablebox" }, table) : h("p", { class: "m-hint" }, t("No bookings yet")),
      m.notes ? h("p", { class: "gn-notes" }, m.notes) : null));
}

function ammoForm(app, m) {
  const isNew = !m;
  const caliber = input(m?.caliber || "", { maxlength: 30, list: "gn-calibers2", "data-autofocus": "" });
  const maker = input(m?.maker || "", { maxlength: 60 });
  const bullet = input(m?.bullet || "", { maxlength: 60, placeholder: t("e.g. FMJ, HPBT") });
  const weight = input(m?.weight ?? "", { type: "text", inputmode: "decimal", maxlength: 8, placeholder: "124" });
  const lot = input(m?.lot || "", { maxlength: 40 });
  const notes = guardedNotes(m?.notes || "");
  const err = h("div", { class: "m-notice", "data-level": "error", role: "alert", hidden: true });
  const form = h("form", { class: "gn-form" },
    h("datalist", { id: "gn-calibers2" }, [...new Set([...CALIBERS, ...Object.values(app.book.guns).map((x) => x.caliber)])].filter(Boolean).map((c) => h("option", { value: c }))),
    h("div", { class: "gn-formgrid" }, field(t("Caliber"), caliber), field(t("Maker"), maker), field(t("Bullet"), bullet), field(t("Bullet Weight (gr)"), weight), field(t("Lot"), lot)),
    ...notes.el, err,
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t(isNew ? "Add Ammunition" : "Save"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!caliber.value.trim()) { err.textContent = t("Enter the caliber."); err.hidden = false; return; }
    const w = F.parseNum(weight.value);
    if (weight.value.trim() && (w == null || w < 0 || w > 5000)) { err.textContent = t("The bullet weight must be a number."); err.hidden = false; return; }
    if (!notes.check()) return;
    const data = { caliber: caliber.value.trim(), maker: maker.value.trim(), bullet: bullet.value.trim(), weight: w, lot: lot.value.trim(), notes: notes.value.trim() };
    app.act(async () => {
      const id = await app.update((d) => { if (isNew) { const nid = newId("m"); d.ammo[nid] = { id: nid, ...data, archived: false }; return nid; } Object.assign(d.ammo[m.id], data); return m.id; }, isNew ? "Ammunition added" : "Ammunition changed");
      close(); app.toast(t(isNew ? "Ammunition added" : "Saved"));
      if (isNew) app.open("ammo", id);
    });
  });
  const { close } = openSheet({ title: t(isNew ? "Add Ammunition" : "Edit Ammunition"), body: () => form, wide: true });
}

/** mode: purchase | use | count (counted stock → correction booking) | correction */
export function bookingForm(app, m, mode) {
  const stock = stockOf(app.book, m.id);
  const qty = input("", { type: "text", inputmode: "numeric", pattern: "-?[0-9]*", class: "m-input gn-bigqty", "data-autofocus": "", "aria-label": t(mode === "count" ? "Counted Rounds" : "Quantity") });
  const quick = h("div", { class: "gn-chips" }, (mode === "count" ? [] : [50, 100, 250, 500, 1000]).map((n) => h("button", { type: "button", class: "m-chip", onclick: () => { qty.value = String(n); update(); } }, F.int(n))));
  const price = input("", { type: "text", inputmode: "decimal", placeholder: "0,00" });
  const date = input(todayIso(), { type: "date", max: todayIso() });
  const note = input("", { maxlength: 200 });
  const info = h("p", { class: "m-hint", "aria-live": "polite" });
  const err = h("div", { class: "m-notice", "data-level": "error", role: "alert", hidden: true });
  function update() {
    const n = parseInt(qty.value, 10);
    const c = F.parseMoney(price.value);
    if (mode === "purchase") info.textContent = n > 0 && c ? t("{price} per shot", { price: F.money(c / n, { digits: 3 }) }) : "";
    else if (mode === "count") info.textContent = Number.isFinite(n) ? t("Booked stock {a}, counted {b}: correction {d}", { a: F.int(stock), b: F.int(n), d: `${n - stock > 0 ? "+" : n - stock < 0 ? "−" : "±"}${F.int(Math.abs(n - stock))}` }) : t("Booked stock: {n}", { n: F.int(stock) });
    else info.textContent = t("Booked stock: {n}", { n: F.int(stock) });
  }
  qty.addEventListener("input", update);
  price.addEventListener("input", update);
  update();
  const title = { purchase: "Book Purchase", use: "Book Use", count: "Count Stock", correction: "Correction" }[mode];
  const form = h("form", { class: "gn-form" },
    h("p", { class: "gn-meta" }, `${m.caliber} · ${ammoName(m)}`),
    field(t(mode === "count" ? "Counted Rounds" : "Quantity"), qty), quick,
    mode === "purchase" ? field(t("Total Price (€)"), price) : null,
    info,
    h("div", { class: "gn-formgrid" }, field(t("Date"), date), field(t("Note"), note)),
    err,
    h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn" }, t("Book"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.hidden = true;
    const n = parseInt(qty.value, 10);
    let kind = mode, q = n;
    if (mode === "count") {
      if (!Number.isFinite(n) || n < 0) { err.textContent = t("Enter the number of rounds you counted."); err.hidden = false; return; }
      const d = correctionTo(app.book, m.id, n);
      if (d == null) { close(); app.toast(t("The stock already matches.")); return; }
      kind = "correction"; q = d;
    } else if (!Number.isFinite(n) || n <= 0) { err.textContent = t("Enter a quantity greater than zero."); err.hidden = false; return; }
    const cents = mode === "purchase" ? F.parseMoney(price.value) ?? 0 : 0;
    if (mode === "purchase" && price.value.trim() && F.parseMoney(price.value) == null) { err.textContent = t("The price must be an amount like 12,50."); err.hidden = false; return; }
    app.act(async () => {
      await app.update((d) => { const id = newId("b"); d.bookings[id] = makeBooking({ id, ammoId: m.id, date: date.value || todayIso(), kind, qty: q, cents, note: note.value.trim() || (mode === "count" ? t("Counted") : "") }); },
        { purchase: "Ammunition purchase booked", use: "Ammunition use booked", correction: "Ammunition stock corrected" }[kind]);
      close(); app.toast(t("Booked"));
    });
  });
  const { close } = openSheet({ title: t(title), body: () => form });
}

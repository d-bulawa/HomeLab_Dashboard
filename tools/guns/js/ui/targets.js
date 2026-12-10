// Targets section (stage 4): saved target evaluations (only the hit coordinates, the photo is never stored),
// one target in detail (score, group, hits table) and an overlay of many targets as a heat map.
// The evaluation itself (photo, marking, rectification, hits) is ui/target-editor.js.
import { h, icon, btn, clear, select, seg } from "./dom.js";
import { targetSvg, viewHalf } from "./target-svg.js";
import { openEditor } from "./target-editor.js";
import { gunName } from "./guns.js";
import { loadTypes } from "../data/target-types.js";
import { scoreAll, scoreHit, groupStats, seriesSums, heatGrid, outerRadius } from "../model/target.js";
import { todayIso, addDays } from "../model/dates.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";

let overlay = { typeId: "", gunId: "", period: "12m" };       // kept while the page is open

export function mountTargets(app, root) {
  const { store } = app;
  let types = null, failed = false, editor = null;
  const draw = () => {
    if (editor) return;
    if (!types) { clear(root, failed ? h("div", { class: "gn-empty" }, icon("warn", { cls: "gn-emptyico" }), h("b", {}, t("Target types could not be loaded"))) : h("div", { class: "gn-empty" }, h("span", { class: "gn-spinner", "aria-hidden": "true" }), t("Loading…"))); return; }
    const s = store.get();
    const v = s.view.targets;
    if (typeof v === "string" && (v.startsWith("new") || v.startsWith("edit:"))) {
      const id = v.startsWith("edit:") ? v.slice(5) : null;
      const sessionId = v.startsWith("new:") ? v.slice(4) : "";
      if (!app.writable || (id && !s.book.targets[id])) { app.open("targets", null); return; }
      editor = openEditor(app, root, types, { target: id ? s.book.targets[id] : null, sessionId, onDone: (savedId) => { editor = null; app.open("targets", savedId || null); draw(); } });
      return;
    }
    const tg = v && s.book.targets[v];
    clear(root, tg ? detail(app, types, tg) : list(app, types, draw));
  };
  loadTypes().then((m) => { types = m; draw(); }, () => { failed = true; draw(); });
  draw();
  const unsub = store.subscribe((changed) => {
    if (changed.has("view") && editor && !String(store.get().view.targets || "").match(/^(new|edit:)/)) { editor.destroy(); editor = null; }
    if (changed.has("book") || changed.has("view") || changed.has("role")) draw();
  });
  return { destroy() { unsub(); editor?.destroy(); } };
}

export const typeName = (type) => type ? `${type.name}${type.verified ? "" : " · " + t("unverified")}` : t("Unknown Target Type");

/** Hint words for a group: "12 mm low, 8 mm left" or "Centred". */
export function offsetText(g) {
  if (!g || (!g.hint.h && !g.hint.v)) return t("Centred");
  const parts = [];
  if (g.hint.v) parts.push(t(g.hint.v === "high" ? "{mm} mm high" : "{mm} mm low", { mm: F.dec(Math.abs(g.hint.dy), 0) }));
  if (g.hint.h) parts.push(t(g.hint.h === "left" ? "{mm} mm left" : "{mm} mm right", { mm: F.dec(Math.abs(g.hint.dx), 0) }));
  return parts.join(", ");
}
/** Which way to move the point of impact (the opposite of the offset). */
export function correctionText(g) {
  if (!g || (!g.hint.h && !g.hint.v)) return t("No correction needed: the group sits on the centre.");
  const dirs = [g.hint.v === "low" ? t("up") : g.hint.v === "high" ? t("down") : "", g.hint.h === "left" ? t("right") : g.hint.h === "right" ? t("left") : ""].filter(Boolean).join(" " + t("and") + " ");
  return t("Move the point of impact {dirs} (hint, check with a further group).", { dirs });
}

function sessionOf(app, tg) { return tg.sessionId ? app.book.sessions[tg.sessionId] : null; }

function list(app, types, redraw) {
  const book = app.book;
  const all = Object.values(book.targets).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const start = () => app.open("targets", "new");
  const wrap = h("div", { class: "gn-page" },
    h("div", { class: "gn-pagehead" },
      h("h2", { class: "gn-h2" }, t("Targets"), h("span", { class: "gn-count" }, F.int(all.length))),
      app.writable ? btn(t("Evaluate Target"), start, { iconName: "camera", cls: "gn-addbtn" }) : null),
    h("p", { class: "gn-meta gn-privacy" }, icon("lock", { cls: "gn-ico gn-inline" }), t("Photos are evaluated on this device and never saved or uploaded; only the hits are stored.")));
  if (!all.length) {
    wrap.append(h("div", { class: "gn-empty" }, icon("target", { cls: "gn-emptyico" }), h("b", {}, t("No targets yet")),
      h("p", {}, t("Take a photo of a target after shooting: mark it, check the hits, and see score and group.")),
      app.writable ? btn(t("Evaluate Target"), start, { iconName: "camera" }) : null));
    return wrap;
  }
  wrap.append(overlayCard(app, types, all, redraw));
  wrap.append(h("div", { class: "gn-grid gn-targetgrid" }, all.map((tg) => targetCard(app, types, tg))));
  if (app.writable) wrap.append(h("button", { type: "button", class: "gn-fab", "aria-label": t("Evaluate Target"), title: t("Evaluate Target"), onclick: start }, icon("camera", { cls: "" })));
  return wrap;
}

function targetCard(app, types, tg) {
  const type = types.get(tg.typeId);
  const sess = sessionOf(app, tg);
  const sc = type ? scoreAll(type, tg.hits, tg.caliber) : null;
  return h("button", { type: "button", class: "gn-card gn-targetcard", onclick: () => app.open("targets", tg.id) },
    h("span", { class: "gn-targetthumb", "aria-hidden": "true" }, type ? targetSvg(type, { hits: tg.hits, gauge: tg.caliber, numbers: false, series: false }) : icon("target", { cls: "gn-thumbico" })),
    h("span", { class: "gn-cardtext" },
      h("span", { class: "gn-caliber" }, F.date(tg.date)),
      h("b", {}, sess?.discipline || typeName(type)),
      h("span", { class: "gn-meta" }, [type?.name, sess ? gunName(app.book.guns[sess.gunId] || {}) : ""].filter(Boolean).join(" · ")),
      h("span", { class: "gn-cardfoot" }, sc ? h("span", { class: "gn-rounds" }, `${F.int(sc.rings)} · ${F.dec(sc.decimal, 1)}`) : null, h("span", { class: "gn-meta" }, tn(tg.hits.length, "{n} hit", "{n} hits")))));
}

function overlayCard(app, types, all, redraw) {
  const book = app.book;
  const used = [...new Set(all.map((x) => x.typeId))].filter((id) => types.has(id));
  if (!used.length) return null;
  if (!used.includes(overlay.typeId)) overlay.typeId = used[0];
  const type = types.get(overlay.typeId);
  const from = overlay.period === "12m" ? addDays(todayIso(), -365) : "";
  const gunsUsed = [...new Set(all.map((x) => sessionOf(app, x)?.gunId).filter(Boolean))];
  const pick = all.filter((x) => x.typeId === overlay.typeId && (!from || x.date >= from) && (!overlay.gunId || sessionOf(app, x)?.gunId === overlay.gunId));
  const hits = pick.flatMap((x) => x.hits);
  const gauge = pick[0]?.caliber || 9;
  const cell = Math.max(gauge, outerRadius(type) / 18);
  const group = hits.length ? groupStats(hits, gauge) : null;
  const set = (p) => { overlay = { ...overlay, ...p }; redraw(); };
  return h("section", { class: "gn-card gn-pane gn-overlay" },
    h("div", { class: "gn-panehead" }, h("h3", { class: "m-section-title" }, t("Overlay")),
      h("div", { class: "gn-filters" },
        used.length > 1 ? select(used.map((id) => [id, types.get(id).name]), overlay.typeId, (v) => set({ typeId: v }), t("Target Type")) : null,
        gunsUsed.length > 1 ? select([["", t("All Guns")], ...gunsUsed.map((id) => [id, gunName(book.guns[id] || {})])], overlay.gunId, (v) => set({ gunId: v }), t("Gun")) : null,
        seg([["12m", t("12 Months")], ["all", t("All")]], overlay.period, (v) => set({ period: v }), t("Period")))),
    h("div", { class: "gn-overlaybody" },
      h("div", { class: "gn-overlayfig" }, targetSvg(type, { heat: heatGrid(hits, cell), cell, gauge, group, numbers: true, label: t("Heat map of {n} hits", { n: F.int(hits.length) }) })),
      h("dl", { class: "m-facts gn-facts" },
        h("dt", {}, t("Targets")), h("dd", {}, F.int(pick.length)),
        h("dt", {}, t("Hits")), h("dd", {}, F.int(hits.length)),
        h("dt", {}, t("Group Centre")), h("dd", {}, offsetText(group)),
        h("dt", {}, t("Mean Radius")), h("dd", {}, group ? `${F.dec(group.meanRadius, 1)} mm` : "–"),
        h("dt", {}, t("Hint")), h("dd", {}, correctionText(group)))));
}

function detail(app, types, tg) {
  const type = types.get(tg.typeId);
  const sess = sessionOf(app, tg);
  const back = h("div", { class: "gn-back" }, btn(t("All Targets"), () => app.open("targets", null), { iconName: "left", variant: "ghost", cls: "gn-small" }));
  if (!type) return h("div", { class: "gn-page" }, back, h("div", { class: "m-notice", "data-tone": "warn" }, t("The target type {id} is no longer available.", { id: tg.typeId })));
  const sc = scoreAll(type, tg.hits, tg.caliber);
  const group = tg.hits.length ? groupStats(tg.hits, tg.caliber) : null;
  const sums = seriesSums(type, tg.hits, tg.caliber);
  return h("div", { class: "gn-page gn-detail" }, back,
    h("div", { class: "gn-pagehead" },
      h("div", { class: "gn-titleblock" },
        h("span", { class: "gn-caliber" }, F.date(tg.date)),
        h("h2", { class: "gn-h1" }, sess?.discipline || type.name),
        h("span", { class: "gn-meta" }, [typeName(type), t("Gauge {mm} mm", { mm: F.dec(tg.caliber, 2) })].join(" · "))),
      app.writable ? h("div", { class: "gn-acts" },
        btn(t("Edit Hits"), () => app.open("targets", `edit:${tg.id}`), { iconName: "edit", variant: "ghost", cls: "gn-small" }),
        btn(t("Delete"), () => app.act(async () => { await app.remove([["targets", tg.id]], t("Target deleted"), "Target deleted"); app.open("targets", null); }), { iconName: "trash", variant: "ghost", cls: "gn-small" })) : null),
    h("div", { class: "m-kpis gn-kpis" },
      h("div", { class: "m-kpi" }, h("b", {}, F.int(sc.rings)), h("span", {}, t("Rings"))),
      h("div", { class: "m-kpi" }, h("b", {}, F.dec(sc.decimal, 1)), h("span", {}, t("Tenths"))),
      type.innerTen ? h("div", { class: "m-kpi" }, h("b", {}, F.int(sc.inner)), h("span", {}, t("Inner Tens"))) : null,
      h("div", { class: "m-kpi" }, h("b", {}, F.int(sc.count)), h("span", {}, t("Hits")))),
    h("div", { class: "gn-targetlayout" },
      h("section", { class: "gn-card gn-pane gn-targetfig" }, targetSvg(type, { hits: tg.hits, gauge: tg.caliber, group, label: t("Target with {n} hits", { n: F.int(tg.hits.length) }) }),
        sums.length > 1 ? h("div", { class: "m-chart-legend" }, sums.map((x) => h("span", { class: "m-chart-key", "data-c": String((x.s % 7) + 1) }, t("Series {n}", { n: x.s + 1 })))) : null),
      h("div", { class: "gn-targetside" },
        groupCard(group),
        sums.length ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Series")),
          h("ol", { class: "gn-series" }, sums.map((x) => h("li", {}, h("span", {}, `${t("Series {n}", { n: x.s + 1 })} · ${tn(x.count, "{n} hit", "{n} hits")}`), h("b", {}, `${F.int(x.rings)} · ${F.dec(x.decimal, 1)}`))))) : null,
        sess ? h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Session")),
          h("button", { type: "button", class: "gn-link", onclick: () => { app.open("sessions", sess.id); app.setTab("sessions"); } }, `${F.date(sess.date)} · ${sess.discipline || t("Training")}`)) : null)),
    hitsTable(type, tg));
}

export function groupCard(group) {
  return h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Group")),
    group ? h("dl", { class: "m-facts gn-facts" },
      h("dt", {}, t("Group Centre")), h("dd", {}, offsetText(group)),
      h("dt", {}, t("Extreme Spread")), h("dd", {}, `${F.dec(group.spread, 1)} mm`),
      h("dt", {}, t("Group Size")), h("dd", {}, `${F.dec(group.diameter, 1)} mm`),
      h("dt", {}, t("Circle")), h("dd", {}, `Ø ${F.dec(group.circle.r * 2, 1)} mm`),
      h("dt", {}, t("Mean Radius")), h("dd", {}, `${F.dec(group.meanRadius, 1)} mm`)) : h("p", { class: "gn-meta" }, t("No hits yet")),
    group ? h("p", { class: "m-hint gn-hint" }, correctionText(group)) : null);
}

function hitsTable(type, tg) {
  if (!tg.hits.length) return null;
  return h("details", { class: "gn-card gn-pane gn-table" },
    h("summary", {}, t("All Hits")),
    h("table", { class: "m-table" },
      h("thead", {}, h("tr", {}, [t("Hit"), t("Series"), t("Ring"), t("Tenths"), t("From Centre")].map((x) => h("th", { scope: "col" }, x)))),
      h("tbody", {}, tg.hits.map((p, i) => { const s = scoreHit(type, p, tg.caliber); return h("tr", {}, h("td", {}, F.int(i + 1)), h("td", {}, F.int((p.s || 0) + 1)), h("td", {}, s.inner ? `${s.ring}*` : F.int(s.ring)), h("td", {}, F.dec(s.decimal, 1)), h("td", {}, `${F.dec(s.dist, 1)} mm`)); }))));
}

/** Small row of target thumbnails for a session page. */
export function sessionTargets(app, sessionId) {
  const list = Object.values(app.book.targets || {}).filter((x) => x.sessionId === sessionId);
  const box = h("section", { class: "gn-card gn-pane" }, h("h3", { class: "m-section-title" }, t("Targets")));
  const row = h("div", { class: "gn-thumbrow" });
  box.append(row);
  loadTypes().then((types) => {
    for (const tg of list) {
      const type = types.get(tg.typeId);
      if (!type) continue;
      const sc = scoreAll(type, tg.hits, tg.caliber);
      row.append(h("button", { type: "button", class: "gn-sthumb", "aria-label": `${t("Target")} ${F.int(sc.rings)}`, onclick: () => { app.open("targets", tg.id); app.setTab("targets"); } },
        targetSvg(type, { hits: tg.hits, gauge: tg.caliber, numbers: false, series: false }), h("span", {}, `${F.int(sc.rings)} · ${F.dec(sc.decimal, 1)}`)));
    }
  }).catch(() => {});
  if (app.writable) box.append(h("div", {}, btn(t("Evaluate Target"), () => { app.setTab("targets"); app.open("targets", `new:${sessionId}`); }, { iconName: "camera", variant: "ghost", cls: "gn-small" })));
  if (!list.length && !app.writable) return null;
  return box;
}

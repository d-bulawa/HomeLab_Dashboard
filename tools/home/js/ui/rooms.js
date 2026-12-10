// Rooms: the room popover (tap a room name on the plan) and the list view (an accessible list of every
// floor, room and device; also the way to use the tool with a keyboard or screen reader). Both show the
// room summary from model/rooms.js and offer "Lights Off" for the room. Device rows open the device's
// details; a switch next to a row toggles it like a tap on the plan (never for locks, garage, alarm).

import { h, icon } from "./dom.js";
import { openPopover, closePopover, toast } from "./popover.js";
import { t, num, tn } from "../i18n.js";
import { kindOf, defaultIcon, displayState, entityName, stateWord, tapAction, isCritical } from "../ha/entities.js";

/** One line of facts: "21.4 °C · 55 % · 2 of 3 lights on · 1 window open" */
export function roomFacts(x) {
  const out = [];
  if (x.temp != null) out.push(`${num(x.temp, 1)} °C`);
  if (x.humidity != null) out.push(`${num(x.humidity)} %`);
  if (x.lights.length) out.push(t("{on} of {n} lights on", { on: num(x.lightsOn.length), n: num(x.lights.length) }));
  if (x.windowsOpen) out.push(tn(x.windowsOpen, "{n} window open", "{n} windows open"));
  if (x.doorsOpen) out.push(tn(x.doorsOpen, "{n} door open", "{n} doors open"));
  if (x.presence) out.push(t("Someone is here"));
  return out;
}

export async function lightsOff(app, ids) {
  if (!ids.length || app.ha?.status !== "ready") return;
  try { await app.ha.call("light", "turn_off", {}, ids); }
  catch (err) { toast(t("Home Assistant rejected this: {message}", { message: err.message || err.code }), { error: true }); }
}

/** A device row: icon, name, state; the row opens the details, the switch toggles (when a tap would). */
export function deviceRow(app, dev, onDetails) {
  const ha = app.ha, live = ha?.status === "ready";
  const ent = live ? ha.states.get(dev.entity) : null;
  const st = live ? displayState(dev.entity, ent, app.fmt) : { on: null, text: "", problem: "unknown", alert: false };
  const name = dev.label || entityName(dev.entity, ent, app.haNames);
  const word = !live ? t("No Connection") : st.problem === "missing" ? t("Unknown Entity") : t(stateWord(dev.entity, ent));
  const act = live && ent && ent.state !== "unavailable" && !isCritical(dev.entity, ent.attributes) ? tapAction(dev.entity, ent) : null;
  const open = h("button", { type: "button", class: "hm-lrow", dataset: { key: `dev:${dev.id}` }, "aria-haspopup": "dialog", onclick: (e) => onDetails(dev, e.currentTarget) },
    h("span", { class: "m-device hm-lico", "data-on": st.on ? "" : null, "data-alert": st.alert ? "" : null, "data-problem": st.problem || null, "aria-hidden": "true" },
      h("span", { class: "m-device-ico" }, icon(dev.icon || defaultIcon(kindOf(dev.entity, ent?.attributes)), { cls: "" }))),
    h("span", { class: "hm-lname" }, name),
    h("span", { class: "hm-lstate" }, [word, st.text].filter(Boolean).join(" · ")));
  const sw = act && act.service === "toggle"
    ? h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(!!st.on), "aria-label": name, dataset: { key: `sw:${dev.id}` },
      onclick: async (e) => {
        const el = e.currentTarget; el.setAttribute("data-pending", "");
        try { await ha.call(act.domain, act.service, {}, dev.entity); }
        catch (err) { el.removeAttribute("data-pending"); toast(t("Home Assistant rejected this: {message}", { message: err.message || err.code }), { error: true }); }
      } })
    : null;
  return h("li", { class: "hm-litem" }, open, sw);
}

function roomHead(x, level = "h3") {
  const facts = roomFacts(x);
  return h("div", { class: "hm-rhead" },
    h(level, { class: "hm-rname" }, x.room.tint ? h("span", { class: "hm-rdot", "data-tint": String(x.room.tint), "aria-hidden": "true" }) : null, t(x.room.name)),
    facts.length ? h("p", { class: "hm-rfacts" }, facts.join(" · ")) : null);
}

function roomBody(app, x, onDetails) {
  return [
    x.lightsOn.length ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", dataset: { key: `off:${x.key}` }, onclick: () => lightsOff(app, x.lightsOn) }, t("Lights Off")) : null,
    x.devices.length ? h("ul", { class: "hm-lrows", "aria-label": t("Devices") }, x.devices.map((d) => deviceRow(app, d, onDetails)))
      : h("p", { class: "m-hint" }, t("No devices in this room yet.")),
  ];
}

/** The room popover; returns { update(summary) } so it stays live. */
export function openRoom(app, key, anchor, getSummary, onDetails) {
  let root = null;
  const render = () => {
    const x = getSummary().rooms.find((r) => r.key === key);
    if (!x) { closePopover(); return h("div"); }
    return h("div", { class: "hm-room" }, roomHead(x, "h2"), roomBody(app, x, (d, el) => onDetails(d, el)));
  };
  openPopover({ id: "room", anchor, label: t("Room"), width: 340, content: () => (root = h("div", {}, render())) });
  return { update() { if (!root?.isConnected) return; const k = document.activeElement?.dataset?.key; root.replaceChildren(render()); if (k) root.querySelector(`[data-key="${CSS.escape(k)}"]`)?.focus({ preventScroll: true }); } };
}

/** The list view: floors → rooms → devices, plus devices outside every room. */
export function renderList(app, sum, onDetails) {
  const floors = [...new Set(sum.rooms.map((x) => x.floor))].reverse();
  return h("div", { class: "hm-list", role: "region", "aria-label": t("Rooms and Devices") },
    floors.map((f) => h("section", { class: "hm-lfloor", "aria-label": t(f.name) },
      h("h2", { class: "m-section-title hm-lfloortitle" }, t(f.name)),
      h("div", { class: "hm-lgrid" }, sum.rooms.filter((x) => x.floor === f).map((x) =>
        h("article", { class: "m-card hm-lroom", "aria-label": t(x.room.name) }, roomHead(x), roomBody(app, x, onDetails)))))),
    sum.unplaced.length ? h("section", { class: "hm-lfloor" },
      h("h2", { class: "m-section-title hm-lfloortitle" }, t("Not in a Room")),
      h("article", { class: "m-card hm-lroom" }, h("ul", { class: "hm-lrows" }, sum.unplaced.map((d) => deviceRow(app, d, onDetails))))) : null);
}

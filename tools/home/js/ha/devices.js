// Device buttons over the plan (viewer): one .m-device per placement in house.devices, positioned by the
// overlay, showing the live state from Home Assistant. A tap runs the entity's tap action (toggle, scene)
// and waits for HA's new state (data-busy until it arrives, never set optimistically); a rejection shows a
// toast and leaves the state as HA reports it. Entities without a tap action, and critical ones (locks,
// garage, alarm), open the details instead. Long press, right click or the context menu key open the
// details with every control (ui/controls.js) for any device.
// Rooms with CLUSTER_MIN or more devices also get one cluster button (0.8.0, Dennis: many buttons get
// confusing): the overlay shows it instead of the room's devices until the room is big enough on screen;
// a tap on it zooms into the room (onCluster).

import { h, icon } from "../ui/dom.js";
import { t } from "../i18n.js";
import { toast } from "../ui/popover.js";
import { kindOf, defaultIcon, displayState, tapAction, isCritical, entityName, stateWord } from "./entities.js";
import { roomAt } from "../model/house.js";
import { pointInPolygon, labelPoint } from "../model/geometry.js";

export const CLUSTER_MIN = 3;

const BUSY_MS = 8000, LONG_MS = 500;

export function createDeviceLayer({ getHa, getNames, onDetails, onCluster, fmt }) {
  const btns = new Map();          // device id → { dev, el, ico, val, busy timer }
  const groups = new Map();        // room key → { key, name, members: [button], el, ico, val }
  const byRoom = new Map();        // room key → { f, r, members } while items() runs

  function items(house, floors) {
    const out = [];
    byRoom.clear();
    const keep = new Set();
    for (const dev of house.devices) {
      const f = floors.get(dev.floor);
      if (!f) continue;
      keep.add(dev.id);
      let b = btns.get(dev.id);
      if (!b || b.dev.entity !== dev.entity || b.dev.icon !== dev.icon || b.dev.label !== dev.label) b = make(dev);
      b.dev = dev;
      btns.set(dev.id, b);
      const r = f.shell ? null : roomAt(f, dev.at, pointInPolygon);
      const group = r ? `${f.id}:${r.id}` : null;
      out.push({ key: `dev:${dev.id}`, kind: "device", floor: dev.floor, group, world: [dev.at[0], f.elevation + dev.z, dev.at[1]], occlude: true, el: b.el });
      if (r) {
        const at = byRoom.get(group) || { f, r, members: [] };
        at.members.push(b);
        byRoom.set(group, at);
      }
    }
    for (const id of [...btns.keys()]) if (!keep.has(id)) btns.delete(id);
    // one cluster per room with enough devices, at the room's label point (where its name's leader ends)
    const live = new Set();
    for (const [key, { f, r, members }] of byRoom) {
      if (members.length < CLUSTER_MIN) continue;
      live.add(key);
      let g = groups.get(key);
      if (!g) {
        const ico = h("span", { class: "m-device-ico hm-cluster-n" });
        const val = h("span", { class: "m-device-val hm-cluster-icons" });
        const el = h("button", { type: "button", class: "m-device hm-cluster", dataset: { room: key } }, ico, val);
        g = { key, el, ico, val };
        el.addEventListener("click", () => onCluster?.(g.key, g.box));
        groups.set(key, g);
      }
      Object.assign(g, { name: r.name, members, box: { poly: r.polygon, floor: f } });
      const lp = labelPoint(r.polygon), y = f.elevation + 0.05;
      out.push({ key: `grp:${key}`, kind: "cluster", group: key, floor: f.id, world: [lp[0], y, lp[1]], poly: r.polygon.map(([x, z]) => [x, y, z]), count: members.length, occlude: true, el: g.el });
    }
    for (const k of [...groups.keys()]) if (!live.has(k)) groups.delete(k);
    refresh();
    return out;
  }

  function make(dev) {
    const ico = h("span", { class: "m-device-ico" });
    const val = h("span", { class: "m-device-val" });
    const el = h("button", { type: "button", class: "m-device", dataset: { entity: dev.entity } }, ico, val);
    const b = { dev, el, ico, val, timer: 0, icon: "" };
    // long press (touch) or right click / context menu key: the details with all controls
    let lp = 0, long = false;
    el.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") return; long = false; clearTimeout(lp); lp = setTimeout(() => { long = true; onDetails(b.dev, el); }, LONG_MS); });
    const cancel = () => clearTimeout(lp);
    el.addEventListener("pointerup", cancel); el.addEventListener("pointercancel", cancel); el.addEventListener("pointerleave", cancel);
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!long) onDetails(b.dev, el); });
    el.addEventListener("click", () => { if (long) { long = false; return; } tap(b); });
    return b;
  }

  function paint(b) {
    const ha = getHa();
    const id = b.dev.entity;
    const live = ha?.status === "ready";
    const ent = live ? ha.states.get(id) : null;
    const st = live ? displayState(id, ent, fmt) : { on: null, text: "", problem: "unknown", alert: false };
    const name = b.dev.label || entityName(id, ent, getNames());
    const iconName = b.dev.icon || defaultIcon(kindOf(id, ent?.attributes));
    if (b.icon !== iconName) { b.ico.replaceChildren(icon(iconName, { cls: "" })); b.icon = iconName; }
    b.val.textContent = st.text;
    b.el.toggleAttribute("data-on", !!st.on);
    b.el.toggleAttribute("data-alert", !!st.alert);
    if (st.problem && live) b.el.dataset.problem = st.problem; else if (!live) b.el.dataset.problem = "unknown"; else delete b.el.dataset.problem;
    const word = !live ? t("No Connection") : st.problem === "missing" ? t("Unknown Entity") : t(stateWord(id, ent));
    const parts = [name, word, st.text].filter(Boolean);
    b.el.setAttribute("aria-label", parts.join(", "));
    b.el.title = parts.join(" · ");
    b.el.setAttribute("aria-description", t("Long press or context menu for more"));
  }

  /** ids: entity ids that changed (null = all) */
  function refresh(ids = null) {
    const set = ids ? new Set(ids) : null;
    for (const b of btns.values()) {
      if (set && !set.has(b.dev.entity)) continue;
      if (set && b.timer) { clearTimeout(b.timer); b.timer = 0; b.el.removeAttribute("data-busy"); }
      paint(b);
    }
    for (const g of groups.values()) paintGroup(g);
  }

  /** Cluster: the count in the circle, then the icons of up to three devices (those that are on first);
   * on when a device in it is on, alert when one is in alert. */
  function paintGroup(g) {
    const on = g.members.filter((b) => b.el.hasAttribute("data-on"));
    const alert = g.members.some((b) => b.el.hasAttribute("data-alert"));
    g.el.toggleAttribute("data-on", on.length > 0);
    g.el.toggleAttribute("data-alert", alert);
    g.ico.textContent = String(g.members.length);
    const seen = new Set(), icons = [];
    for (const b of [...on, ...g.members]) { if (icons.length >= 3 || seen.has(b.icon)) continue; seen.add(b.icon); icons.push(icon(b.icon, { cls: "" })); }
    g.val.replaceChildren(...icons);
    const label = t("{room}: {n} devices, {on} on. Zoom in to show them", { room: t(g.name || ""), n: g.members.length, on: on.length });
    g.el.setAttribute("aria-label", label);
    g.el.title = label;
  }

  async function tap(b) {
    const ha = getHa();
    const id = b.dev.entity;
    const ent = ha?.states.get(id);
    const act = ha?.status === "ready" && ent && ent.state !== "unavailable" && !isCritical(id, ent.attributes) ? tapAction(id, ent) : null;
    if (!act) return onDetails(b.dev, b.el);
    b.el.setAttribute("data-busy", "");
    clearTimeout(b.timer);
    b.timer = setTimeout(() => { b.timer = 0; b.el.removeAttribute("data-busy"); }, BUSY_MS);
    try {
      await ha.call(act.domain, act.service, {}, id);
    } catch (err) {
      clearTimeout(b.timer); b.timer = 0; b.el.removeAttribute("data-busy");
      toast(t("Home Assistant rejected this: {message}", { message: err.message || err.code }), { error: true });
    }
  }

  return { items, refresh, get size() { return btns.size; }, button: (id) => btns.get(id)?.el };
}

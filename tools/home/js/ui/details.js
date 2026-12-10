// Details of a placed device (popover, a sheet on phones): name, state, value, area, last change, the
// entity id and, when something is wrong, why. Stage 4 adds the controls (controls.js) below the head.

import { h, icon } from "./dom.js";
import { openPopover } from "./popover.js";
import { t, ago } from "../i18n.js";
import { kindOf, defaultIcon, displayState, entityName, stateWord } from "../ha/entities.js";

const PROBLEM = {
  missing: "Home Assistant does not know this entity (renamed or removed). Place it again in the editor.",
  unavailable: "Home Assistant reports this device as unavailable (offline, battery, out of range).",
  unknown: "Home Assistant has no value for this device yet.",
  offline: "No connection to Home Assistant. The last known state is not shown.",
};

export function openDetails(app, dev, anchor, { controls } = {}) {
  const render = () => {
    const ha = app.ha;
    const live = ha?.status === "ready";
    const ent = live ? ha.states.get(dev.entity) : null;
    const st = live ? displayState(dev.entity, ent, app.fmt) : { on: null, text: "", problem: "offline", alert: false };
    const name = dev.label || entityName(dev.entity, ent, app.haNames);
    const ico = h("span", { class: "m-device-ico" }, icon(dev.icon || defaultIcon(kindOf(dev.entity, ent?.attributes)), { cls: "" }));
    const head = h("div", { class: "hm-dhead" },
      h("span", { class: "m-device hm-dbadge", "data-on": st.on ? "" : null, "data-alert": st.alert ? "" : null, "data-problem": st.problem || null, "aria-hidden": "true" }, ico),
      h("div", { class: "hm-dname" },
        h("div", { class: "hm-dtitle" }, name),
        h("div", { class: "hm-dstate" }, [live ? t(stateWord(dev.entity, ent)) : t("No Connection"), st.text].filter(Boolean).join(" · "))));
    const area = app.haArea?.(dev.entity);
    const meta = h("dl", { class: "hm-dmeta" },
      area ? [h("dt", {}, t("Area")), h("dd", {}, area)] : null,
      ent?.last_changed ? [h("dt", {}, t("Changed")), h("dd", {}, ago(ent.last_changed))] : null,
      h("dt", {}, t("Entity")), h("dd", { class: "hm-mono" }, dev.entity));
    const problem = st.problem ? h("p", { class: "m-notice hm-dnote", "data-level": "warn" }, t(PROBLEM[st.problem])) : null;
    return h("div", { class: "hm-details" }, head, problem, live && ent && controls ? controls(app, dev, ent) : null, meta);
  };
  let root = null;
  openPopover({
    id: "device", anchor, label: dev.label || dev.entity, width: 320,
    content: () => (root = h("div", {}, render())),
  });
  // keep the popover live while it is open
  return { update() { if (root?.isConnected) root.replaceChildren(render()); } };
}

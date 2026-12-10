// Details of a placed device (popover, a sheet on phones): name, state, value, area, last change, the
// entity id and, when something is wrong, why; the controls (controls.js) below the head. While a
// control is held or dragged the popover does not redraw; the state event that arrives meanwhile is
// applied when it is let go, and focus returns to the same control after a redraw.

import { h, icon } from "./dom.js";
import { openPopover } from "./popover.js";
import { t, ago } from "../i18n.js";
import { kindOf, defaultIcon, displayState, entityName, stateWord } from "../ha/entities.js";
import { renderControls } from "./controls.js";

const PROBLEM = {
  missing: "Home Assistant does not know this entity (renamed or removed). Place it again in the editor.",
  unavailable: "Home Assistant reports this device as unavailable (offline, battery, out of range).",
  unknown: "Home Assistant has no value for this device yet.",
  offline: "No connection to Home Assistant. The last known state is not shown.",
};

export function openDetails(app, dev, anchor) {
  let error = "";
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
    const err = h("p", { class: "m-notice hm-dnote", "data-level": "error", role: "alert", hidden: !error || null }, error);
    const setError = (m) => { error = m; err.textContent = m; err.hidden = !m; };
    return h("div", { class: "hm-details" }, head, problem, live && ent ? renderControls(app, dev, ent, { setError }) : null, err, meta);
  };
  let root = null, holding = false, stale = false;
  const release = () => { if (!holding) return; holding = false; if (stale) { stale = false; setTimeout(redraw, 0); } };
  const redraw = () => {
    if (!root?.isConnected) return;
    if (holding) { stale = true; return; }
    const key = document.activeElement?.closest?.("[data-ctl]")?.dataset.ctl;
    root.replaceChildren(render());
    if (key) root.querySelector(`[data-ctl="${key}"]`)?.focus({ preventScroll: true });
  };
  openPopover({
    id: "device", anchor, label: dev.label || dev.entity, width: 320,
    content: () => {
      root = h("div", {}, render());
      root.addEventListener("pointerdown", (e) => { if (e.target.closest("[data-ctl]")) holding = true; });
      window.addEventListener("pointerup", release, true);
      window.addEventListener("pointercancel", release, true);
      return root;
    },
    onClose: () => { window.removeEventListener("pointerup", release, true); window.removeEventListener("pointercancel", release, true); },
  });
  // keep the popover live while it is open
  return { update: redraw };
}

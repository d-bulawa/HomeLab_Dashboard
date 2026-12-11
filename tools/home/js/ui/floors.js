// Floor choice (m-floors, top floor first like a building section) and the view toggles: upper floors as
// a ghost, roof, temperature colours. On phones the same control sits in one row at the bottom.

import { h, icon } from "./dom.js";
import { t } from "../i18n.js";

export function floorPanel(app, status = null) {
  const { house, state } = app;
  // shell floors (not ours) are only context: they show with "All Floors" and below the chosen floor
  const floors = [...house.floors].filter((f) => !f.shell).reverse();
  const pick = (id) => app.setFloor(id);
  const list = h("div", { class: "m-floors", role: "radiogroup", "aria-label": t("Floor") },
    [["all", t("All Floors")], ...floors.map((f) => [f.id, t(f.name)])].map(([id, label]) =>
      h("button", { type: "button", role: "radio", "aria-checked": String(state.floor === id), dataset: { floor: id }, onclick: () => pick(id) }, label)));
  // arrow keys move inside the group (one tab stop)
  list.addEventListener("keydown", (e) => {
    const btns = [...list.querySelectorAll("button")];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    const next = e.key === "ArrowDown" || e.key === "ArrowRight" ? i + 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? i - 1 : null;
    if (next == null) return;
    e.preventDefault();
    const b = btns[(next + btns.length) % btns.length];
    b.focus(); b.click();
  });
  list.querySelectorAll("button").forEach((b) => b.setAttribute("tabindex", b.getAttribute("aria-checked") === "true" ? "0" : "-1"));

  const cur = house.floors.find((f) => f.id === state.floor);
  const hasAbove = !!cur && house.floors.some((f) => f.elevation > cur.elevation);
  const hasRoof = house.floors.some((f) => f.roof);
  // the roof sits on the top floor that has one; it can only show when that floor is shown solid
  const roofFloor = [...house.floors].reverse().find((f) => f.roof);
  const roofShown = !!roofFloor && (state.floor === "all" || state.floor === roofFloor.id);
  const chip = (name, label, on, onclick, disabled) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(!!on), onclick, disabled: disabled || null }, icon(name, { cls: "" }), label);
  const toggles = h("div", { class: "hm-toggles" },
    chip("layers", t("Upper Floors"), state.showAbove && hasAbove, () => app.setOption("showAbove", !state.showAbove), !hasAbove || app.flat),
    hasRoof ? chip("roof", t("Roof"), state.roof, () => app.setOption("roof", !state.roof), app.flat || state.mode === "top" || !roofShown) : null,
    house.devices.length ? chip("temperature", t("Temperature"), state.tempMode, () => app.setOption("tempMode", !state.tempMode)) : null,
    status);
  return h("div", { class: "hm-floorpanel" }, list, toggles);
}

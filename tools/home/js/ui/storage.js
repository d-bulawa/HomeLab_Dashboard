// Storage layer (0.16.0, Dennis): pins for places where things are kept, shown on the plan instead of
// the device buttons when the layer switch says Storage. A tap opens the pin: its items by category,
// with quantity, add and remove; every change is saved right away (app.editStorage). The list shows all
// pins by floor and room and searches every item ("where is the drill?").

import { h, icon } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { t, tn } from "../i18n.js";
import { STORAGE_KINDS, CATEGORIES, itemsByCategory, pinRoom, searchItems, addItem, updateItem, deleteItem } from "../model/storage.js";

export const kindName = (k) => t(STORAGE_KINDS[k]?.name || "Other Storage");
export const catName = (c) => t(CATEGORIES[c] || "Other");
export const pinName = (p) => p.name || kindName(p.kind);
const itemCount = (p) => p.items.length;          // different things, not the sum of quantities

/** Overlay items: one pin button per storage place (only for the floors given). */
export function createStorageLayer({ onOpen }) {
  const btns = new Map();
  function items(house, floors) {
    const out = [];
    const keep = new Set();
    for (const pin of house.storage || []) {
      const f = floors.get(pin.floor);
      if (!f) continue;
      keep.add(pin.id);
      let b = btns.get(pin.id);
      if (!b) {
        const ico = h("span", { class: "m-device-ico" });
        const val = h("span", { class: "m-device-val" });
        const el = h("button", { type: "button", class: "m-device hm-store", dataset: { pin: pin.id }, "aria-haspopup": "dialog" }, ico, val);
        b = { el, ico, val, pin, icon: "" };
        el.addEventListener("click", () => onOpen(b.pin.id, el));
        btns.set(pin.id, b);
      }
      b.pin = pin;
      paint(b);
      out.push({ key: `st:${pin.id}`, kind: "storage", floor: pin.floor, world: [pin.at[0], f.elevation + pin.z, pin.at[1]], occlude: true, el: b.el });
    }
    for (const id of [...btns.keys()]) if (!keep.has(id)) btns.delete(id);
    return out;
  }
  function paint(b) {
    const ic = STORAGE_KINDS[b.pin.kind]?.icon || "box";
    if (b.icon !== ic) { b.ico.replaceChildren(icon(ic, { cls: "" })); b.icon = ic; }
    const n = itemCount(b.pin);
    b.val.textContent = n ? String(n) : "";
    const label = `${pinName(b.pin)}, ${tn(n, "{n} item", "{n} items")}`;
    b.el.setAttribute("aria-label", label);
    b.el.title = label;
  }
  return { items, button: (id) => btns.get(id)?.el };
}

/** A quantity stepper and a remove button for an item row. */
function itemRow(app, pin, it) {
  const edit = (fn) => app.editStorage((house) => fn(house));
  let armed = 0;
  const del = h("button", { type: "button", class: "m-circle", "data-size": "xs", dataset: { key: `del:${it.id}` }, "aria-label": t("Remove {name}", { name: it.name }), title: t("Remove {name}", { name: it.name }) }, icon("trash", { cls: "" }));
  del.onclick = () => {
    if (del.dataset.armed) { clearTimeout(armed); edit((hs) => deleteItem(hs, pin.id, it.id)); return; }
    del.dataset.armed = "true"; del.title = t("Remove? Tap Again"); del.setAttribute("aria-label", t("Remove? Tap Again"));
    armed = setTimeout(() => { delete del.dataset.armed; del.title = t("Remove {name}", { name: it.name }); }, 4000);
  };
  return h("li", { class: "hm-sitem" },
    h("span", { class: "hm-sname" }, it.name, it.note ? h("span", { class: "hm-snote" }, it.note) : null),
    h("span", { class: "hm-sqty", role: "group", "aria-label": t("Quantity of {name}", { name: it.name }) },
      h("button", { type: "button", class: "m-circle", "data-size": "xs", dataset: { key: `minus:${it.id}` }, "aria-label": t("Fewer"), disabled: it.qty <= 1 || null,
        onclick: () => edit((hs) => updateItem(hs, pin.id, it.id, { qty: it.qty - 1 })) }, icon("minus", { cls: "" })),
      h("span", { class: "hm-sqtyn", "aria-live": "polite" }, String(it.qty)),
      h("button", { type: "button", class: "m-circle", "data-size": "xs", dataset: { key: `plus:${it.id}` }, "aria-label": t("More"),
        onclick: () => edit((hs) => updateItem(hs, pin.id, it.id, { qty: it.qty + 1 })) }, icon("plus", { cls: "" }))),
    del);
}

/** The form that adds an item to a pin (the category stays chosen for the next item). */
let lastCat = "other";
function addForm(app, pin) {
  const name = h("input", { class: "m-input", type: "text", placeholder: t("New Item"), "aria-label": t("New Item"), dataset: { key: "add-name" }, maxlength: "120" });
  const cat = h("select", { class: "m-select", "aria-label": t("Category"), onchange: (e) => { lastCat = e.target.value; } },
    Object.keys(CATEGORIES).map((c) => h("option", { value: c, selected: c === lastCat || null }, catName(c))));
  const qty = h("input", { class: "m-input hm-sqtyin", type: "number", min: "1", step: "1", value: "1", inputmode: "numeric", "aria-label": t("Quantity") });
  return h("form", { class: "hm-sadd", onsubmit: (e) => {
    e.preventDefault();
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    app.editStorage((hs) => addItem(hs, pin.id, { name: n, category: cat.value, qty: Number(qty.value) || 1 }).house, { focus: "add-name" });
  } }, name, h("div", { class: "hm-saddrow" }, cat, qty, h("button", { type: "submit", class: "m-btn" }, t("Add"))));
}

function pinBody(app, pin, { form = true } = {}) {
  const groups = itemsByCategory(pin);
  return [
    groups.length ? groups.map((g) => h("section", { class: "hm-scat" },
      h("h3", { class: "m-section-title hm-scattitle" }, catName(g.category)),
      h("ul", { class: "hm-sitems" }, g.items.map((it) => itemRow(app, pin, it)))))
      : h("p", { class: "m-hint" }, t("Nothing stored here yet.")),
    form ? addForm(app, pin) : null,
  ];
}

function pinHead(app, pin, level = "h2") {
  const f = app.house.floors.find((x) => x.id === pin.floor);
  const room = pinRoom(app.house, pin);
  return h("div", { class: "hm-shead" },
    h("span", { class: "m-device hm-store", "aria-hidden": "true" }, h("span", { class: "m-device-ico" }, icon(STORAGE_KINDS[pin.kind]?.icon || "box", { cls: "" }))),
    h("div", {}, h(level, { class: "hm-rname" }, pinName(pin)),
      h("p", { class: "hm-rfacts" }, [pin.name ? kindName(pin.kind) : null, room ? t(room.name) : null, f ? t(f.name) : null, tn(itemCount(pin), "{n} item", "{n} items")].filter(Boolean).join(" · "))));
}

/** The pin popover (a sheet on phones); returns { update() } so it redraws after a save. */
export function openStorage(app, pinId, anchor) {
  let root = null;
  const render = () => {
    const pin = (app.house.storage || []).find((p) => p.id === pinId);
    if (!pin) { closePopover(); return h("div"); }
    return h("div", { class: "hm-room hm-storepop" }, pinHead(app, pin), pinBody(app, pin));
  };
  openPopover({ id: "storage", anchor, label: t("Storage"), width: 360, content: () => (root = h("div", {}, render())) });
  return {
    update({ focus } = {}) {
      if (!root?.isConnected) return;
      const k = focus || document.activeElement?.dataset?.key;
      root.replaceChildren(render());
      if (k) root.querySelector(`[data-key="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
    },
  };
}

/** The storage list: a search over every item, otherwise all pins by floor (top floor first). */
export function renderStorageList(app, { query = "", onQuery, onOpen }) {
  const search = h("input", { class: "m-input hm-ssearch", type: "search", value: query, placeholder: t("Search Stored Items"), "aria-label": t("Search Stored Items"), dataset: { key: "search" } });
  search.addEventListener("input", () => onQuery(search.value));
  const pins = app.house.storage || [];
  let body;
  if (!pins.length) body = h("p", { class: "m-hint" }, t("No storage places yet. Place them with the pencil (Place Pins › Storage)."));
  else if (query.trim()) {
    const hits = searchItems(app.house, query, catName);
    body = hits.length
      ? h("ul", { class: "hm-lrows hm-shits", "aria-label": t("Found Items") }, hits.map(({ pin, item, room }) => h("li", { class: "hm-litem" },
        h("button", { type: "button", class: "hm-lrow", dataset: { key: `hit:${pin.id}:${item.id}` }, "aria-haspopup": "dialog", onclick: (e) => onOpen(pin.id, e.currentTarget) },
          h("span", { class: "hm-lname" }, item.qty > 1 ? `${item.name} (${item.qty})` : item.name),
          h("span", { class: "hm-lstate" }, [pinName(pin), room ? t(room.name) : null].filter(Boolean).join(" · "))))))
      : h("p", { class: "m-hint" }, t("Nothing found."));
  } else {
    const floors = [...app.house.floors].reverse().filter((f) => pins.some((p) => p.floor === f.id));
    body = floors.map((f) => h("section", { class: "hm-lfloor", "aria-label": t(f.name) },
      h("h2", { class: "m-section-title hm-lfloortitle" }, t(f.name)),
      h("div", { class: "hm-lgrid" }, pins.filter((p) => p.floor === f.id).map((pin) =>
        h("article", { class: "m-card hm-lroom", "aria-label": pinName(pin) },
          h("button", { type: "button", class: "hm-sopen", dataset: { key: `pin:${pin.id}` }, "aria-haspopup": "dialog", onclick: (e) => onOpen(pin.id, e.currentTarget) }, pinHead(app, pin, "h3")),
          pinBody(app, pin, { form: false }))))));
  }
  return h("div", { class: "hm-list", role: "region", "aria-label": t("Storage") }, h("div", { class: "hm-ssearchrow" }, icon("search", { cls: "hm-ico" }), search), body);
}

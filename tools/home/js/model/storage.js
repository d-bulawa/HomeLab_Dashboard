// Storage (0.16.0, Dennis: a second layer besides the devices): pins on the plan for places where things
// are kept (wardrobe, shelf, boxes, drawers …), each holding categorised items. Pure and unit tested;
// every operation returns a new house. Kept in the house document (home-api), like the devices.
//   storage: [{ id, floor, at: [x, y], z (m above the floor), name, kind (STORAGE_KINDS),
//               items: [{ id, name, category (CATEGORIES), qty (≥ 1), note? }] }]

import { roomAt } from "./house.js";
import { pointInPolygon } from "./geometry.js";

/** kind → English name (reaches t() as data) and icon */
export const STORAGE_KINDS = {
  cabinet: { name: "Cabinet", icon: "cabinet" },
  shelf: { name: "Shelf", icon: "shelf" },
  box: { name: "Box", icon: "box" },
  drawer: { name: "Drawer", icon: "drawer" },
  other: { name: "Other Storage", icon: "box" },
};

/** item categories (English names reach t() as data); "other" is the fallback */
export const CATEGORIES = {
  tools: "Tools",
  electronics: "Electronics",
  cables: "Cables",
  documents: "Documents",
  clothing: "Clothing",
  linen: "Bed Linen and Towels",
  household: "Household",
  supplies: "Supplies",
  toys: "Toys",
  crafts: "Crafts",
  sports: "Sports and Outdoors",
  seasonal: "Seasonal Decoration",
  other: "Other",
};

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v, max = 120) => String(v ?? "").trim().slice(0, max);
let seq = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function normalizeItem(x, i = 0) {
  const name = str(x?.name);
  if (!name) return null;
  const o = { id: String(x?.id || `it${i + 1}`), name, category: CATEGORIES[x?.category] ? x.category : "other", qty: Math.max(1, Math.min(9999, Math.round(num(x?.qty, 1)))) };
  const note = str(x?.note, 300);
  if (note) o.note = note;
  return o;
}

export function normalizeStorage(list, floorIds) {
  return (Array.isArray(list) ? list : []).map((p, i) => {
    const at = Array.isArray(p?.at) && p.at.length >= 2 ? [num(p.at[0], 0), num(p.at[1], 0)] : null;
    if (!at || !floorIds.has(String(p?.floor))) return null;
    return {
      id: String(p?.id || `st${i + 1}`), floor: String(p.floor), at, z: Math.max(0, Math.min(4, num(p?.z, 1))),
      name: str(p?.name) || "", kind: STORAGE_KINDS[p?.kind] ? p.kind : "other",
      items: (Array.isArray(p?.items) ? p.items : []).map(normalizeItem).filter(Boolean),
    };
  }).filter(Boolean);
}

const withStorage = (house, storage) => ({ ...house, storage });
const mapPin = (house, id, fn) => withStorage(house, (house.storage || []).map((p) => (p.id === id ? fn(p) : p)));

export function addPin(house, floor, at, { name = "", kind = "cabinet", z = 1 } = {}) {
  const id = newId("st");
  return { house: withStorage(house, [...(house.storage || []), { id, floor, at: [...at], z, name, kind, items: [] }]), id };
}
export function updatePin(house, id, patch) {
  const ok = { ...patch };
  if ("kind" in ok && !STORAGE_KINDS[ok.kind]) delete ok.kind;
  if ("name" in ok) ok.name = str(ok.name);
  if ("z" in ok) ok.z = Math.max(0, Math.min(4, num(ok.z, 1)));
  return mapPin(house, id, (p) => ({ ...p, ...ok }));
}
export function deletePin(house, id) { return withStorage(house, (house.storage || []).filter((p) => p.id !== id)); }

export function addItem(house, pinId, item) {
  const it = normalizeItem({ ...item, id: newId("it") });
  if (!it) return { house, id: null };
  return { house: mapPin(house, pinId, (p) => ({ ...p, items: [...p.items, it] })), id: it.id };
}
export function updateItem(house, pinId, itemId, patch) {
  return mapPin(house, pinId, (p) => ({ ...p, items: p.items.map((it) => (it.id === itemId ? normalizeItem({ ...it, ...patch }) || it : it)) }));
}
export function deleteItem(house, pinId, itemId) {
  return mapPin(house, pinId, (p) => ({ ...p, items: p.items.filter((it) => it.id !== itemId) }));
}

/** Items of a pin grouped by category, in the order of CATEGORIES, names sorted. */
export function itemsByCategory(pin) {
  const out = [];
  for (const c of Object.keys(CATEGORIES)) {
    const items = pin.items.filter((it) => it.category === c).sort((a, b) => a.name.localeCompare(b.name));
    if (items.length) out.push({ category: c, items });
  }
  return out;
}

/** The room a pin stands in (or null). */
export function pinRoom(house, pin) {
  const f = house.floors.find((x) => x.id === pin.floor);
  return f && !f.shell ? roomAt(f, pin.at, pointInPolygon) : null;
}

/** Search every item (name, note, category name, pin name; case and accents ignored). catName maps a
 * category id to the shown (translated) name. → [{ pin, item, room }] */
export function searchItems(house, query, catName = (c) => CATEGORIES[c]) {
  const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const words = fold(query).split(/\s+/).filter(Boolean);
  const out = [];
  for (const pin of house.storage || []) {
    for (const item of pin.items) {
      const hay = fold([item.name, item.note, catName(item.category), pin.name].join(" "));
      if (words.every((w) => hay.includes(w))) out.push({ pin, item, room: pinRoom(house, pin) });
    }
  }
  return out;
}

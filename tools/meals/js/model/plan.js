// Week planner: dishes per day, shared by everyone who uses the book (book.plan). An entry
// is a recipe with its servings, or free text ("Leftovers", "Eating Out"). Weeks start on
// Monday. Days are calendar dates "YYYY-MM-DD" in local time. Pure module, tested with node --test.
//
// PlanEntry { id, date, recipeId | null, title, servings | null, note, shopped, added, by }

const pad = (n) => String(n).padStart(2, "0");

/** A Date (local) → "YYYY-MM-DD". */
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "YYYY-MM-DD" → Date at local noon (safe across daylight saving changes); null when invalid. */
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

export function addDays(day, n) {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return isoDay(d);
}

/** The Monday of the week a day falls in. */
export function weekStart(day) {
  const d = parseDay(day);
  return addDays(day, -((d.getDay() + 6) % 7));
}

/** The seven days of the week that starts on a Monday. */
export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** ISO week number (for the heading "Week 49"). */
export function weekNumber(day) {
  const d = parseDay(day);
  const thursday = new Date(d); thursday.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(thursday.getFullYear(), 0, 4, 12);
  return 1 + Math.round(((thursday - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

/** Entries of the given days: Map(day → entries in the order they were added). */
export function entriesByDay(plan, days) {
  const map = new Map(days.map((d) => [d, []]));
  for (const e of Object.values(plan || {})) if (map.has(e.date)) map.get(e.date).push(e);
  for (const list of map.values()) list.sort((a, b) => String(a.added).localeCompare(String(b.added)) || a.id.localeCompare(b.id));
  return map;
}

/** Normalizes one entry from storage. */
export function normalizeEntry(e, id) {
  const servings = typeof e?.servings === "number" && e.servings > 0 ? e.servings : null;
  return {
    id, date: parseDay(e?.date) ? e.date : isoDay(new Date()), recipeId: e?.recipeId ? String(e.recipeId) : null,
    title: typeof e?.title === "string" ? e.title : "", servings, note: typeof e?.note === "string" ? e.note : "",
    shopped: !!e?.shopped, added: typeof e?.added === "string" ? e.added : "", by: typeof e?.by === "string" ? e.by : "",
  };
}

/** Entries of these days that refer to a recipe that still exists and are not on the list yet. */
export function toShop(plan, days, recipes) {
  const set = new Set(days);
  return Object.values(plan || {}).filter((e) => set.has(e.date) && e.recipeId && recipes[e.recipeId] && !e.shopped);
}

/** How often each recipe was planned (all time), for "Often Planned" in the picker. */
export function planCounts(plan) {
  const out = new Map();
  for (const e of Object.values(plan || {})) if (e.recipeId) out.set(e.recipeId, (out.get(e.recipeId) || 0) + 1);
  return out;
}

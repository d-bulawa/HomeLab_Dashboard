// Historical context from the local list in data/events.json (no external service).
//   aroundBirth(): events on the birth day, in the birth month and year; for uncertain
//                  dates and for the "times lived through", eras and big events with age.
//   spanInfo():    one short line for a span of years (the era rail at the tree's edge).

import { isDate, precision, dateParts, yearOf, range, today } from "./dates.js";

let DATA = { eras: [], events: [] };
export async function loadEvents(url = "data/events.json") {
  try { const r = await fetch(url, { cache: "force-cache" }); if (r.ok) DATA = await r.json(); } catch { /* optional */ }
  return DATA;
}
export function setEvents(d) { DATA = d; }

const evYear = (e) => Number(e.d.slice(0, 4));
const evMonth = (e) => (e.d.length >= 7 ? Number(e.d.slice(5, 7)) : null);
const evDay = (e) => (e.d.length >= 10 ? Number(e.d.slice(8, 10)) : null);

/**
 * Items: { when: { y, m?, d? } | { from, to }, text, kind: "day"|"month"|"year"|"era"|"event", age?: [lo, hi] }
 * lang picks the text; formatting of `when` is up to the caller.
 */
export function aroundBirth(birth, death, lang = "en", { max = 4 } = {}) {
  if (!isDate(birth) || !range(birth)) return { items: [], approx: false }; // no year: nothing to relate to
  const out = [];
  const txt = (e) => e[lang] || e.en;
  const exact = birth.q === "exact";
  const prec = precision(birth.v);
  const { y, m, d } = dateParts(birth.v);
  const seen = new Set();
  const add = (e, kind) => { if (seen.has(e)) return; seen.add(e); out.push({ when: { y: evYear(e), m: evMonth(e), d: evDay(e) }, text: txt(e), kind }); };
  if (exact) {
    if (prec === "day") for (const e of DATA.events) if (evYear(e) === y && evMonth(e) === m && evDay(e) === d) add(e, "day");
    if (prec !== "year") for (const e of DATA.events) if (evYear(e) === y && evMonth(e) === m) add(e, "month");
    for (const e of DATA.events.filter((e) => evYear(e) === y).sort((a, b) => b.w - a.w)) add(e, "year");
  }
  const approx = !exact;
  // Times lived through: eras and weighty events between birth and death (or today)
  const r = range(birth);
  const lo = Number.isFinite(r[0]) ? r[0] : r[1] - 1, hi = Number.isFinite(r[1]) ? r[1] : r[0] + 1;
  const end = isDate(death) ? yearOf(death) : (death ? null : yearOf(today()));
  const until = end ?? yearOf(birth) + 90;
  const mid = (lo + hi) / 2;
  const ageAt = (year) => Math.max(0, Math.round(year + 0.5 - mid));
  const life = [];
  for (const e of DATA.eras) {
    if (e.to < Math.floor(lo) || e.from > until) continue;
    if (e.to - e.from > 30 || e.to < mid) continue; // long eras say little; ended before birth
    life.push({ when: { from: e.from, to: e.to }, text: e[lang] || e.en, kind: "era", age: [ageAt(Math.max(e.from, mid)), ageAt(Math.min(e.to, until))], w: e.w ?? 2 });
  }
  for (const e of DATA.events) {
    const ey = evYear(e);
    if (e.w < 3 || ey < Math.floor(mid) || ey > until || seen.has(e)) continue;
    if (life.some((x) => x.kind === "era" && x.w >= 3 && ey >= x.when.from && ey <= x.when.to)) continue; // already told by its era
    life.push({ when: { y: ey, m: evMonth(e), d: evDay(e) }, text: txt(e), kind: "event", age: [ageAt(ey), ageAt(ey)], w: e.w });
  }
  const room = Math.max(0, max + (approx ? 1 : 0) - Math.min(out.length, max));
  const start = (x) => x.when.y ?? x.when.from;
  const pick = life.sort((a, b) => b.w - a.w || start(a) - start(b)).slice(0, room).sort((a, b) => start(a) - start(b));
  return { items: [...out.slice(0, max), ...pick], approx };
}

/** One line for a span of years: the weightiest era or event in it. */
export function spanInfo(from, to, lang = "en", { eraFirst = false } = {}) {
  const txt = (e) => e[lang] || e.en;
  const evs = DATA.events.filter((e) => evYear(e) >= from && evYear(e) <= to).sort((a, b) => b.w - a.w || evYear(a) - evYear(b));
  const overlap = (e) => Math.min(e.to, to) - Math.max(e.from, from);
  const eras = DATA.eras.filter((e) => e.from <= to && e.to >= from && e.to - e.from <= 30).sort((a, b) => overlap(b) - overlap(a) || (a.to - a.from) - (b.to - b.from));
  if (eraFirst && eras.length) return { text: txt(eras[0]), when: { from: eras[0].from, to: eras[0].to } };
  if (evs.length) return { text: txt(evs[0]), when: { y: evYear(evs[0]), m: evMonth(evs[0]), d: evDay(evs[0]) } };
  if (eras.length) return { text: txt(eras[0]), when: { from: eras[0].from, to: eras[0].to } };
  return null;
}

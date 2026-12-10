// Trainings and competitions. A session with ammunition and shots books that ammunition out automatically:
// one "use" booking per session (bookings[].sessionId), kept in step when the session changes and removed with
// it. The round count of the gun follows from the session shots (rounds.js).
import { makeBooking } from "./stock.js";

/** Sum of the series results (rings), or null without series. */
export function seriesTotal(s) {
  if (!s.series?.length) return null;
  return Math.round(s.series.reduce((a, b) => a + b, 0) * 10) / 10;
}
/** Average per series, or null. */
export function seriesAverage(s) {
  const tot = seriesTotal(s);
  return tot == null ? null : Math.round((tot / s.series.length) * 100) / 100;
}

/** The use booking that belongs to a session, or null. */
export const bookingOf = (book, sessionId) => Object.values(book.bookings || {}).find((b) => b.sessionId === sessionId) || null;

/**
 * Put session s into the (draft) book and keep its use booking in step: created when ammunition and shots are
 * set, updated on change, removed when the ammunition or the shots are taken away. newBookingId() gives an id
 * for a new booking. Returns the session.
 */
export function putSession(book, s, newBookingId) {
  book.sessions[s.id] = s;
  const linked = Object.values(book.bookings).filter((b) => b.sessionId === s.id);
  const [keep, ...extra] = linked;
  for (const b of extra) delete book.bookings[b.id];                // one booking per session, always
  if (s.ammoId && s.shots > 0) {
    const id = keep?.id || newBookingId();
    book.bookings[id] = makeBooking({ id, ammoId: s.ammoId, date: s.date, kind: "use", qty: s.shots, sessionId: s.id, note: keep?.note || "" });
  } else if (keep) delete book.bookings[keep.id];
  return s;
}

/** Entries to remove together with a session: [[section, id], …] (its booking and its targets). */
export function sessionParts(book, sessionId) {
  return [
    ...Object.values(book.bookings || {}).filter((b) => b.sessionId === sessionId).map((b) => ["bookings", b.id]),
    ...Object.values(book.targets || {}).filter((t) => t.sessionId === sessionId).map((t) => ["targets", t.id]),
    ["sessions", sessionId],
  ];
}

/** Sessions newest first. */
export const sortedSessions = (book) => Object.values(book.sessions || {}).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

/** Sensible defaults for a new session from the last one (venue, gun, ammunition, discipline). */
export function lastDefaults(book, gunId) {
  const list = sortedSessions(book);
  const last = list[0];
  const gun = gunId || last?.gunId || Object.values(book.guns || {}).find((g) => !g.archived)?.id || "";
  const lastWithGun = list.find((s) => s.gunId === gun);
  const g = book.guns?.[gun];
  const ammoOk = (id) => id && book.ammo?.[id] && !book.ammo[id].archived;
  const byCaliber = Object.values(book.ammo || {}).find((m) => !m.archived && g && m.caliber === g.caliber);
  return {
    venue: last?.venue || "",
    gunId: gun,
    discipline: lastWithGun?.discipline || g?.disciplines?.[0] || "",
    ammoId: ammoOk(lastWithGun?.ammoId) ? lastWithGun.ammoId : byCaliber?.id || "",
    shots: lastWithGun?.shots || 0,
  };
}

/** Distinct values used before (for suggestions), most recent first. */
export function usedValues(book, key) {
  return [...new Set(sortedSessions(book).map((s) => s[key]).filter(Boolean))];
}

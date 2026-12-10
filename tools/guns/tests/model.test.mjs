// Inventory model: bookings → stock, history and cost per shot; round count per gun; maintenance intervals;
// privacy helpers (storage words in notes, serial mask); UI rights mirror.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ledger, stockOf, costPerShot, makeBooking, correctionTo, ammoRows } from "../js/model/stock.js";
import { roundsOf, maintenance, lastService } from "../js/model/rounds.js";
import { mentionsStorage, maskSerial } from "../js/model/privacy.js";
import { canWrite } from "../js/model/access.js";
import { newId } from "../js/model/ids.js";
import { monthRange, addDays, daysBetween } from "../js/model/dates.js";

const bk = (id, date, kind, qty, cents = 0) => ({ id, ammoId: "m_a", date, kind, qty, cents, sessionId: "", note: "" });
const book = () => ({
  guns: { g_a: { id: "g_a", roundsBefore: 500, serviceInterval: 1000, services: [] } },
  ammo: { m_a: { id: "m_a", caliber: "9 mm Luger", maker: "X", archived: false }, m_b: { id: "m_b", caliber: ".223 Remington", maker: "Y", archived: false } },
  bookings: {
    b_1: bk("b_1", "2026-01-10", "purchase", 1000, 30000),
    b_2: bk("b_2", "2026-02-01", "use", 150),
    b_3: bk("b_3", "2026-02-01", "purchase", 500, 17500),
    b_4: bk("b_4", "2026-03-01", "correction", -5),
  },
  sessions: {},
});

test("stock is the sum of bookings, never a stored number", () => {
  const b = book();
  assert.equal(stockOf(b, "m_a"), 1000 - 150 + 500 - 5);
  assert.equal(stockOf(b, "m_b"), 0);
  const l = ledger(b, "m_a");
  assert.deepEqual(l.map((x) => x.id), ["b_1", "b_3", "b_2", "b_4"]);       // same day: purchase before use
  assert.deepEqual(l.map((x) => x.balance), [1000, 1500, 1350, 1345]);
});

test("cost per shot: weighted average of priced purchases", () => {
  const b = book();
  assert.equal(costPerShot(b, "m_a"), (30000 + 17500) / 1500);
  assert.equal(costPerShot(b, "m_b"), null);
  b.bookings.b_5 = bk("b_5", "2026-03-02", "purchase", 100, 0);              // free / unpriced: does not dilute
  assert.equal(costPerShot(b, "m_a"), (30000 + 17500) / 1500);
  const rows = ammoRows(b);
  assert.equal(rows[0].caliber, ".223 Remington");                            // sorted by caliber
});

test("bookings: kind and quantity rules, counted stock → correction", () => {
  assert.throws(() => makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "use", qty: 0 }));
  assert.throws(() => makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "purchase", qty: -10 }));
  assert.throws(() => makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "gift", qty: 10 }));
  assert.throws(() => makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "use", qty: 1.5 }));
  assert.equal(makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "use", qty: 10, cents: 99 }).cents, 0);
  assert.equal(makeBooking({ id: "b_x", ammoId: "m_a", date: "2026-01-01", kind: "correction", qty: -3 }).qty, -3);
  const b = book();
  assert.equal(correctionTo(b, "m_a", 1345), null);
  assert.equal(correctionTo(b, "m_a", 1300), -45);
  assert.equal(correctionTo(b, "m_a", 1400), 55);
});

test("round count: before tracking plus session shots", () => {
  const b = book();
  assert.equal(roundsOf(b, "g_a"), 500);
  b.sessions = { s_1: { id: "s_1", gunId: "g_a", date: "2026-01-02", shots: 60 }, s_2: { id: "s_2", gunId: "g_a", date: "2026-02-02", shots: 40 }, s_3: { id: "s_3", gunId: "g_other", date: "2026-02-02", shots: 99 } };
  assert.equal(roundsOf(b, "g_a"), 600);
  assert.equal(roundsOf(b, "g_a", { until: "2026-01-31" }), 560);
  assert.equal(roundsOf(b, "g_missing"), 0);
});

test("maintenance by rounds since the last service", () => {
  const b = book();
  b.sessions = { s_1: { id: "s_1", gunId: "g_a", date: "2026-01-02", shots: 400 } };         // 900 total
  let m = maintenance(b, "g_a");
  assert.deepEqual([m.since, m.left, m.due, m.soon], [900, 100, false, true]);             // within 10 %
  b.sessions.s_2 = { id: "s_2", gunId: "g_a", date: "2026-01-03", shots: 100 };            // 1000
  m = maintenance(b, "g_a");
  assert.equal(m.due, true); assert.equal(m.left, 0);
  b.guns.g_a.services = [{ id: "v_1", date: "2026-01-04", rounds: 1000, note: "" }, { id: "v_0", date: "2025-12-01", rounds: 300, note: "" }];
  assert.equal(lastService(b.guns.g_a).id, "v_1");
  m = maintenance(b, "g_a");
  assert.deepEqual([m.since, m.due, m.soon], [0, false, false]);
  b.guns.g_a.serviceInterval = 0;
  m = maintenance(b, "g_a");
  assert.equal(m.due, false); assert.equal(m.left, null);
});

test("privacy: storage words are caught, serials are masked with a fixed length", () => {
  for (const s of ["Liegt im Tresor", "safe code 1234", "Schlüssel im Schrank", "stored in the cellar", "Versteck hinter", "Code: 0000", "Keller links", "keys under mat"]) assert.equal(mentionsStorage(s), true, s);
  for (const s of ["Trigger tuned", "Safety checked", "Abzug 1000 g", "", "Notch 3.6 mm"]) assert.equal(mentionsStorage(s), false, s);
  assert.equal(maskSerial("AB-123"), maskSerial("A-VERY-LONG-SERIAL-0001"));
  assert.equal(maskSerial("AB-123", true), "AB-123");
  assert.equal(maskSerial(""), "");
});

test("rights mirror and helpers", () => {
  assert.equal(canWrite("write"), true); assert.equal(canWrite("read"), false); assert.equal(canWrite(undefined), false);
  assert.match(newId("g"), /^g_[a-z0-9]{10}$/);
  assert.deepEqual(monthRange("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(addDays("2026-02-27", 2), "2026-03-01");
  assert.equal(daysBetween("2026-01-01", "2026-03-01"), 59);
});

// ── stage 2: sessions ──
import { putSession, sessionParts, seriesTotal, seriesAverage, bookingOf, lastDefaults, usedValues } from "../js/model/sessions.js";

test("session books its ammunition out and counts the rounds of the gun", () => {
  const b = book();
  let n = 0; const nb = () => `b_s${++n}`;
  const s = { id: "s_1", date: "2026-03-05", kind: "training", gunId: "g_a", ammoId: "m_a", shots: 60, series: [92, 94.5, 91, 95] };
  putSession(b, s, nb);
  assert.equal(stockOf(b, "m_a"), 1345 - 60);
  assert.equal(roundsOf(b, "g_a"), 560);
  assert.equal(bookingOf(b, "s_1").qty, 60);
  putSession(b, { ...s, shots: 40 }, nb);                                     // change: same booking, new amount
  assert.equal(Object.values(b.bookings).filter((x) => x.sessionId === "s_1").length, 1);
  assert.equal(stockOf(b, "m_a"), 1345 - 40);
  putSession(b, { ...s, shots: 40, ammoId: "m_b" }, nb);                      // other ammunition: moves the booking
  assert.equal(stockOf(b, "m_a"), 1345); assert.equal(stockOf(b, "m_b"), -40);
  putSession(b, { ...s, shots: 40, ammoId: "" }, nb);                         // no ammunition: booking gone
  assert.equal(bookingOf(b, "s_1"), null);
  assert.equal(roundsOf(b, "g_a"), 540);                                      // rounds still count
  putSession(b, { ...s, shots: 0 }, nb);
  assert.equal(bookingOf(b, "s_1"), null);
  assert.equal(seriesTotal(s), 372.5); assert.equal(seriesAverage(s), 93.13);
  assert.equal(seriesTotal({ series: [] }), null);
});

test("removing a session takes its booking and targets with it", () => {
  const b = book();
  b.targets = { t_1: { id: "t_1", sessionId: "s_1" }, t_2: { id: "t_2", sessionId: "s_2" } };
  putSession(b, { id: "s_1", date: "2026-03-05", gunId: "g_a", ammoId: "m_a", shots: 10, series: [] }, () => "b_x1");
  const parts = sessionParts(b, "s_1");
  assert.deepEqual(parts, [["bookings", "b_x1"], ["targets", "t_1"], ["sessions", "s_1"]]);
});

test("defaults for a new session come from the last one with that gun", () => {
  const b = book();
  b.guns.g_a = { ...b.guns.g_a, caliber: "9 mm Luger", disciplines: ["25 m Precision"], archived: false };
  let d = lastDefaults(b);
  assert.deepEqual([d.gunId, d.discipline, d.ammoId], ["g_a", "25 m Precision", "m_a"]);      // ammo by caliber
  b.sessions = { s_1: { id: "s_1", date: "2026-03-01", gunId: "g_a", ammoId: "m_a", shots: 30, venue: "Club A", discipline: "Pistol 1" }, s_2: { id: "s_2", date: "2026-03-08", gunId: "g_a", ammoId: "m_a", shots: 40, venue: "Club B", discipline: "Pistol 1" } };
  d = lastDefaults(b, "g_a");
  assert.deepEqual([d.venue, d.discipline, d.shots], ["Club B", "Pistol 1", 40]);
  assert.deepEqual(usedValues(b, "venue"), ["Club B", "Club A"]);
});

// ── stage 3: statistics ──
import { filterSessions, resultTrend, bests, sessionCost, byMonth, byGun, ammoRange, niceTicks, stdev } from "../js/model/stats.js";

const statBook = () => {
  const b = book();
  b.guns.g_b = { id: "g_b", roundsBefore: 0, serviceInterval: 0, services: [] };
  b.sessions = {
    s_1: { id: "s_1", date: "2026-01-05", gunId: "g_a", ammoId: "m_a", discipline: "25 m", shots: 30, series: [90, 92, 94] },
    s_2: { id: "s_2", date: "2026-02-10", gunId: "g_a", ammoId: "m_a", discipline: "25 m", shots: 30, series: [95, 91, 93] },
    s_3: { id: "s_3", date: "2026-02-20", gunId: "g_b", ammoId: "m_b", discipline: "100 m", shots: 20, series: [] },
    s_4: { id: "s_4", date: "2026-03-01", gunId: "g_a", ammoId: "", discipline: "25 m", shots: 10, series: [96] },
  };
  return b;
};

test("trend, spread and best values", () => {
  const b = statBook();
  const all = filterSessions(b);
  assert.deepEqual(all.map((s) => s.id), ["s_1", "s_2", "s_3", "s_4"]);
  assert.deepEqual(filterSessions(b, { gunId: "g_a", from: "2026-02-01" }).map((s) => s.id), ["s_2", "s_4"]);
  const tr = resultTrend(filterSessions(b, { discipline: "25 m" }));
  assert.equal(tr.length, 3);
  assert.deepEqual([tr[0].avg, tr[0].min, tr[0].max, tr[0].total], [92, 90, 94, 276]);
  assert.equal(tr[0].sd, 1.63);                                           // population sd of 90, 92, 94
  assert.equal(tr[2].sd, null);                                           // one series: no spread
  assert.equal(stdev([5]), null);
  const be = bests(all);
  assert.equal(be.length, 1);                                              // only disciplines with series
  assert.equal(be[0].total.value, 279); assert.equal(be[0].total.sessionId, "s_2");
  assert.equal(be[0].series.value, 96); assert.equal(be[0].avg.value, 96);
});

test("costs per session, month and gun", () => {
  const b = statBook();
  const cps = (30000 + 17500) / 1500;
  assert.equal(sessionCost(b, b.sessions.s_1), Math.round(cps * 30));
  assert.equal(sessionCost(b, b.sessions.s_3), null);                      // m_b has no priced purchase
  assert.equal(sessionCost(b, b.sessions.s_4), null);                      // not booked out: unknown
  const months = byMonth(b, filterSessions(b), "2025-12", "2026-03");
  assert.deepEqual(months.map((m) => m.ym), ["2025-12", "2026-01", "2026-02", "2026-03"]);
  assert.deepEqual(months.map((m) => m.shots), [0, 30, 50, 10]);
  assert.equal(months[2].unpriced, 20);
  assert.equal(months[2].cents, Math.round(cps * 30));
  const g = byGun(b, filterSessions(b));
  assert.deepEqual(g.map((x) => [x.gunId, x.shots, x.sessions]), [["g_a", 70, 3], ["g_b", 20, 1]]);
});

test("ammunition range at the recent pace", () => {
  const b = book();                                                          // stock 1345, used 150 on 2026-02-01
  let r = ammoRange(b, "m_a", { today: "2026-03-01", days: 60 });
  assert.equal(r.perMonth, 75);                                              // 150 in 60 days
  assert.equal(r.months, 17.9);
  assert.equal(r.until, "2027-08-21");                                       // 1345/150*60 = 538 days
  r = ammoRange(b, "m_a", { today: "2026-12-01", days: 60 });
  assert.equal(r.months, null); assert.equal(r.until, null);                 // no recent use
  r = ammoRange(b, "m_b", { today: "2026-03-01" });
  assert.equal(r.stock, 0);
});

test("axis ticks, also with decimals", () => {
  assert.deepEqual(niceTicks(0, 100, 4), [0, 25, 50, 75, 100]);
  assert.deepEqual(niceTicks(88, 96, 4), [88, 90, 92, 94, 96]);
  assert.deepEqual(niceTicks(9.1, 9.9, 4), [9, 9.2, 9.4, 9.6, 9.8, 10]);
  assert.deepEqual(niceTicks(5, 5, 4), [4, 4.5, 5, 5.5, 6]);
});

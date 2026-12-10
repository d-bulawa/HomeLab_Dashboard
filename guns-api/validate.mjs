// Checks for everything the browser sends. The server never trusts the client's shape: every entry is
// rebuilt from a fixed list of fields, so a broken or hostile client cannot add fields. On purpose there is
// NO field for storage location, safe code, safe location or key hiding places, and unknown fields are dropped.
// Shared by the server (PUT /api/book) and the unit tests.

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
export const str = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim().slice(0, n);
const text = (s, n) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim().slice(0, n);   // keeps line breaks
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const validIso = (s) => { if (!ISO.test(s)) return false; const d = new Date(`${s}T00:00:00Z`); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const date = (s, what, { optional = false } = {}) => { if (optional && (s == null || s === "")) return ""; if (!validIso(s)) throw new Error(`${what}: bad date`); return s; };
const int = (v, lo, hi, what) => { if (!Number.isSafeInteger(v) || v < lo || v > hi) throw new Error(`${what}: must be a whole number from ${lo} to ${hi}`); return v; };
const num = (v, lo, hi, what) => { if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${what}: must be a number from ${lo} to ${hi}`); return Math.round(v * 1000) / 1000; };
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const ID = /^[a-z]{1,2}_[a-z0-9]{6,20}$/;
export const HASH = /^[a-f0-9]{64}$/;

export const GUN_KINDS = ["pistol", "revolver", "rifle", "shotgun", "air", "other"];
export const GUN_ACTIONS = ["", "semi", "bolt", "lever", "pump", "single", "other"];   // "" = not given
export const ACC_KINDS = ["sight", "optic", "magazine", "suppressor", "cleaning", "case", "other"];
export const BOOKING_KINDS = ["purchase", "use", "correction"];
export const SESSION_KINDS = ["training", "competition"];
export const LIMITS = { guns: 100, accessories: 1000, ammo: 300, bookings: 50_000, sessions: 20_000, targets: 10_000, photos: 8, services: 300, series: 60, hits: 600 };
const SECTIONS = ["guns", "accessories", "ammo", "bookings", "sessions", "targets"];

function map(input, what, limit, fn) {
  if (input == null) return {};
  if (!isObj(input)) throw new Error(`${what} must be an object`);
  const entries = Object.entries(input);
  if (entries.length > limit) throw new Error(`Too many ${what}`);
  const out = {};
  for (const [k, v] of entries) {
    if (!isObj(v) || v.id !== k || !ID.test(k)) throw new Error(`Broken entry in ${what}`);
    out[k] = fn(v);
  }
  return out;
}

export function checkGun(g) {
  const photos = Array.isArray(g.photos) ? g.photos : [];
  if (photos.length > LIMITS.photos || photos.some((p) => !HASH.test(p))) throw new Error("Gun photos: bad list");
  const services = Array.isArray(g.services) ? g.services : [];
  if (services.length > LIMITS.services) throw new Error("Too many service entries");
  const disc = Array.isArray(g.disciplines) ? g.disciplines.map((d) => str(d, 60)).filter(Boolean).slice(0, 12) : [];
  const out = {
    id: g.id, maker: str(g.maker, 60), model: str(g.model, 80), caliber: str(g.caliber, 30), kind: oneOf(g.kind, GUN_KINDS, "other"), action: oneOf(g.action ?? "", GUN_ACTIONS, ""),
    serial: str(g.serial, 40), acquired: date(g.acquired, "Acquired", { optional: true }), permit: str(g.permit, 80),
    disciplines: [...new Set(disc)], notes: text(g.notes, 2000), photos: [...new Set(photos)],
    roundsBefore: int(g.roundsBefore ?? 0, 0, 10_000_000, "Rounds before"), serviceInterval: int(g.serviceInterval ?? 0, 0, 1_000_000, "Service interval"),
    services: services.map((s) => ({ id: str(s?.id, 30), date: date(s?.date, "Service"), rounds: int(s?.rounds ?? 0, 0, 20_000_000, "Service rounds"), note: str(s?.note, 200) })),
    archived: g.archived === true,
  };
  if (!out.maker && !out.model) throw new Error("A gun needs a maker or a model");
  return out;
}

export function checkAccessory(a, guns) {
  const gunId = str(a.gunId, 30);
  if (gunId && !guns[gunId]) throw new Error("Accessory points to an unknown gun");
  const out = { id: a.id, gunId, kind: oneOf(a.kind, ACC_KINDS, "other"), name: str(a.name, 80), notes: text(a.notes, 1000) };
  if (!out.name && !out.notes) throw new Error("An accessory needs a name");
  return out;
}

export function checkAmmo(m) {
  const out = { id: m.id, caliber: str(m.caliber, 30), maker: str(m.maker, 60), bullet: str(m.bullet, 60), weight: m.weight == null || m.weight === "" ? null : num(m.weight, 0, 5000, "Bullet weight"), lot: str(m.lot, 40), notes: text(m.notes, 1000), archived: m.archived === true };
  if (!out.caliber) throw new Error("Ammunition needs a caliber");
  return out;
}

export function checkBooking(b, ammo, sessions) {
  if (!ammo[b.ammoId]) throw new Error("Booking points to unknown ammunition");
  const kind = BOOKING_KINDS.includes(b.kind) ? b.kind : null;
  if (!kind) throw new Error("Booking kind must be purchase, use or correction");
  const qty = int(b.qty, -1_000_000, 1_000_000, "Quantity");
  if (kind !== "correction" && qty <= 0) throw new Error("Purchase and use need a positive quantity");
  if (kind === "correction" && qty === 0) throw new Error("A correction cannot be zero");
  const sessionId = str(b.sessionId, 30);
  if (sessionId && !sessions[sessionId]) throw new Error("Booking points to an unknown session");
  return { id: b.id, ammoId: b.ammoId, date: date(b.date, "Booking"), kind, qty, cents: kind === "purchase" ? int(b.cents ?? 0, 0, 100_000_000, "Price") : 0, sessionId, note: str(b.note, 200) };
}

export function checkSession(s, guns, ammo) {
  if (!guns[s.gunId]) throw new Error("Session points to an unknown gun");
  const ammoId = str(s.ammoId, 30);
  if (ammoId && !ammo[ammoId]) throw new Error("Session points to unknown ammunition");
  const series = Array.isArray(s.series) ? s.series : [];
  if (series.length > LIMITS.series) throw new Error("Too many series");
  const kind = oneOf(s.kind, SESSION_KINDS, "training");
  const opt = (v, lo, hi, what) => (v == null || v === "" ? null : int(v, lo, hi, what));
  return {
    id: s.id, date: date(s.date, "Session"), kind, venue: str(s.venue, 80), gunId: s.gunId, ammoId, discipline: str(s.discipline, 60),
    shots: int(s.shots ?? 0, 0, 5000, "Shots"), series: series.map((v) => num(v, 0, 1000, "Series result")),
    weather: str(s.weather, 80), notes: text(s.notes, 2000),
    organizer: kind === "competition" ? str(s.organizer, 80) : "", event: kind === "competition" ? str(s.event, 80) : "",
    place: kind === "competition" ? opt(s.place, 1, 10_000, "Place") : null, field: kind === "competition" ? opt(s.field, 1, 10_000, "Field size") : null,
  };
}

export function checkTarget(t, sessions) {
  const sessionId = str(t.sessionId, 30);
  if (sessionId && !sessions[sessionId]) throw new Error("Target points to an unknown session");
  const hits = Array.isArray(t.hits) ? t.hits : [];
  if (hits.length > LIMITS.hits) throw new Error("Too many hits");
  return {
    id: t.id, sessionId, typeId: str(t.typeId, 40), date: date(t.date, "Target"), caliber: num(t.caliber ?? 9, 1, 30, "Caliber gauge"),
    hits: hits.map((p) => ({ x: num(p?.x, -2000, 2000, "Hit x"), y: num(p?.y, -2000, 2000, "Hit y"), s: int(p?.s ?? 0, 0, LIMITS.series, "Hit series") })),
    note: str(t.note, 200),
  };
}

/** The whole book as the browser sends it → a clean copy. Throws with a short English message. */
export function checkBook(b) {
  if (!isObj(b)) throw new Error("Bad book");
  const guns = map(b.guns, "guns", LIMITS.guns, checkGun);
  const ammo = map(b.ammo, "ammo", LIMITS.ammo, checkAmmo);
  const accessories = map(b.accessories, "accessories", LIMITS.accessories, (a) => checkAccessory(a, guns));
  const sessions = map(b.sessions, "sessions", LIMITS.sessions, (s) => checkSession(s, guns, ammo));
  const bookings = map(b.bookings, "bookings", LIMITS.bookings, (x) => checkBooking(x, ammo, sessions));
  const targets = map(b.targets, "targets", LIMITS.targets, (t) => checkTarget(t, sessions));
  return { guns, accessories, ammo, bookings, sessions, targets };
}
export const emptyBook = () => Object.fromEntries(SECTIONS.map((k) => [k, {}]));
/** Every file hash the book refers to (gun photos). */
export const fileRefs = (book) => new Set(Object.values(book.guns || {}).flatMap((g) => g.photos || []));

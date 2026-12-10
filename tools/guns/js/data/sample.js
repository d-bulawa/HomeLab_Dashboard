// Sample data for ?mock=1 and the Pages demo. The two guns are the models Dennis named (2026-12-10); serial numbers,
// permit entries, round counts and everything else are invented.
import { todayIso, addDays } from "../model/dates.js";

export function sampleBook() {
  const t = todayIso();
  const d = (n) => addDays(t, -n);
  const guns = {
    g_sample0001: { id: "g_sample0001", maker: "CZ", model: "Shadow 2 OR", caliber: "9 mm Luger", kind: "pistol", action: "semi", serial: "XX000000", acquired: d(800), permit: "WBK 0000/00, Pos. 1", disciplines: ["BDS 25 m Precision", "BDS Pistol 1"], notes: "Trigger tuned by the club armourer.", photos: [], roundsBefore: 3400, serviceInterval: 1500, services: [{ id: "v_sample0001", date: d(120), rounds: 3200, note: "Full clean, recoil spring replaced" }], archived: false },
    g_sample0002: { id: "g_sample0002", maker: "Schmeisser", model: "AR15 M5FL", caliber: ".223 Remington", kind: "rifle", action: "semi", serial: "XX111111", acquired: d(400), permit: "WBK 0000/00, Pos. 2", disciplines: ["BDS 100 m Rifle"], notes: "", photos: [], roundsBefore: 300, serviceInterval: 1000, services: [], archived: false },
  };
  const accessories = {
    a_sample0001: { id: "a_sample0001", gunId: "g_sample0001", kind: "magazine", name: "Magazine 17 rds (×3)", notes: "" },
    a_sample0002: { id: "a_sample0002", gunId: "g_sample0001", kind: "sight", name: "Adjustable rear sight", notes: "Notch 3.6 mm" },
    a_sample0003: { id: "a_sample0003", gunId: "g_sample0002", kind: "optic", name: "Scope 4–16×44", notes: "Zeroed at 100 m" },
    a_sample0004: { id: "a_sample0004", gunId: "g_sample0002", kind: "suppressor", name: "Suppressor", notes: "Status note only" },
    a_sample0005: { id: "a_sample0005", gunId: "", kind: "cleaning", name: "Cleaning kit 9 mm / .223", notes: "" },
  };
  const ammo = {
    m_sample0001: { id: "m_sample0001", caliber: "9 mm Luger", maker: "Kestrel", bullet: "FMJ", weight: 124, lot: "K-24-118", notes: "", archived: false },
    m_sample0002: { id: "m_sample0002", caliber: ".223 Remington", maker: "Brennhof", bullet: "HPBT Match", weight: 69, lot: "B-25-07", notes: "", archived: false },
  };
  const bookings = {
    b_sample0001: { id: "b_sample0001", ammoId: "m_sample0001", date: d(200), kind: "purchase", qty: 1000, cents: 31000, sessionId: "", note: "" },
    b_sample0002: { id: "b_sample0002", ammoId: "m_sample0001", date: d(60), kind: "purchase", qty: 500, cents: 16500, sessionId: "", note: "" },
    b_sample0003: { id: "b_sample0003", ammoId: "m_sample0001", date: d(30), kind: "correction", qty: -4, cents: 0, sessionId: "", note: "Counted" },
    b_sample0004: { id: "b_sample0004", ammoId: "m_sample0002", date: d(150), kind: "purchase", qty: 200, cents: 21000, sessionId: "", note: "" },
    b_sample0005: { id: "b_sample0005", ammoId: "m_sample0001", date: d(100), kind: "use", qty: 150, cents: 0, sessionId: "", note: "" },
  };
  // sessions with their use bookings (as putSession would make them)
  const sessions = {};
  const plan = [
    [3, "training", "g_sample0001", "m_sample0001", "BDS 25 m Precision", 30, [88, 91, 90], "Sample Club Range"],
    [10, "training", "g_sample0002", "m_sample0002", "BDS 100 m Rifle", 20, [92.4, 94.1], "Sample Club Range"],
    [17, "competition", "g_sample0001", "m_sample0001", "BDS Pistol 1", 40, [86, 89, 92, 90], "District Range"],
    [31, "training", "g_sample0001", "m_sample0001", "BDS 25 m Precision", 30, [85, 87, 89], "Sample Club Range"],
    [45, "training", "g_sample0002", "m_sample0002", "BDS 100 m Rifle", 20, [90.8, 91.5], "Sample Club Range"],
    [52, "training", "g_sample0001", "m_sample0001", "BDS 25 m Precision", 40, [84, 86, 88, 85], "Sample Club Range"],
  ];
  plan.forEach(([ago, kind, gunId, ammoId, discipline, shots, series, venue], i) => {
    const id = `s_sample000${i + 1}`;
    sessions[id] = { id, date: d(ago), kind, venue, gunId, ammoId, discipline, shots, series, weather: i % 2 ? "Sunny, light wind" : "", notes: "",
      organizer: kind === "competition" ? "Sample District" : "", event: kind === "competition" ? "District Championship" : "", place: kind === "competition" ? 4 : null, field: kind === "competition" ? 23 : null };
    bookings[`b_samples00${i + 1}`] = { id: `b_samples00${i + 1}`, ammoId, date: d(ago), kind: "use", qty: shots, cents: 0, sessionId: id, note: "" };
  });
  // two evaluated 25 m targets (hits in mm, invented): group a little low and left
  let seed = 42;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const targets = {};
  [["t_sample0001", "s_sample0001", 3, 26], ["t_sample0002", "s_sample0004", 31, 32]].forEach(([id, sessionId, ago, sd]) => {
    const hits = [];
    for (let i = 0; i < 30; i++) hits.push({ x: Math.round((-11 + normal() * sd) * 10) / 10, y: Math.round((-16 + normal() * sd) * 10) / 10, s: Math.floor(i / 10) });
    targets[id] = { id, sessionId, typeId: "issf-25m-precision", date: d(ago), caliber: 9.65, hits, note: "" };
  });
  return { guns, accessories, ammo, bookings, sessions, targets };
}

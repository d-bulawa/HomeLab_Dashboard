// Leaderboard for the quiz and the karaoke score, kept in this browser (localStorage
// mp-leaderboard). Entries: { name, score, max, label, date }; best share of max first.

const KEY = "mp-leaderboard";
const NAME_KEY = "mp-player-name";
const KEEP = 50;

function read() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return { quiz: v.quiz || [], karaoke: v.karaoke || [] }; } catch { return { quiz: [], karaoke: [] }; }
}
function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } }

const share = (e) => (e.max ? e.score / e.max : 0);
const order = (a, b) => share(b) - share(a) || b.score - a.score || a.date.localeCompare(b.date);

/** Entries of one board ("quiz" | "karaoke"), best first. */
export function board(kind) { return [...read()[kind]].sort(order); }

/** Add an entry; returns its rank (1 = best). */
export function addEntry(kind, { name, score, max, label }) {
  const v = read();
  const entry = { name: String(name || "").trim().slice(0, 24) || "?", score, max, label: label || "", date: new Date().toISOString() };
  v[kind] = [...v[kind], entry].sort(order).slice(0, KEEP);
  write(v);
  try { localStorage.setItem(NAME_KEY, JSON.stringify(entry.name)); } catch { /* private mode */ }
  const i = v[kind].indexOf(entry);
  return i < 0 ? null : i + 1;
}

export function clearBoard(kind) { const v = read(); v[kind] = []; write(v); }

/** Name to prefill: the first name of the Home Assistant user, else the last name used here. */
export function suggestedName(user) {
  const first = String(user?.name || "").trim().split(/\s+/)[0];
  if (first) return first;
  try { return JSON.parse(localStorage.getItem(NAME_KEY) || "\"\"") || ""; } catch { return ""; }
}

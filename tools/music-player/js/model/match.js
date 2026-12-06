// Fuzzy matching of spoken text (speech recognition) against song titles, artist names
// and lyric lines. Pure functions, no DOM.

const STOP = new Set(["the", "a", "an", "and", "of", "to", "in", "on", "my", "your", "feat", "ft",
  "der", "die", "das", "und", "ein", "eine", "von", "im", "am", "le", "la", "les", "el", "los"]);

/** Lowercase, no accents, no bracketed parts or "feat. …", only letters and digits. */
export function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s(feat|ft)\.?\s.*$/, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9ß]+/g, " ").trim();
}
export function words(s) { return norm(s).split(" ").filter(Boolean); }

function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** A word counts as heard if it is in the set or (from 4 letters) one or two edits away. */
function heard(w, said) {
  if (said.has(w)) return true;
  if (w.length < 4) return false;
  const max = w.length >= 7 ? 2 : 1;
  for (const x of said) if (Math.abs(x.length - w.length) <= max && lev(w, x) <= max) return true;
  return false;
}

/** Share (0..1) of the target's meaningful words that occur in the spoken text. */
export function wordHit(spoken, target) {
  const said = new Set(words(spoken));
  let want = words(target).filter((w) => !STOP.has(w));
  if (!want.length) want = words(target);
  if (!want.length || !said.size) return 0;
  return want.filter((w) => heard(w, said)).length / want.length;
}

/** True if any transcript names the target well enough (default: 60 % of its words). */
export function saidIt(transcripts, target, need = 0.6) {
  return (transcripts || []).some((tr) => wordHit(tr, target) >= need);
}

// Times written in step text, for the timer buttons of the cooking mode. Pure, tested with node --test.

/** Durations written in step text ("20 Minuten", "1 hour", "10–12 min" → 10, "1½ Stunden"): [{ text, minutes }]. */
export function durationsIn(text) {
  const out = [];
  const re = /(\d+(?:[.,]\d+)?|½|¼|¾)(?:\s*(?:-|–|bis|to)\s*(\d+(?:[.,]\d+)?))?\s*(?:½\s*)?(Stunden?|Std\.?|hours?|hrs?\.?|h|Minuten|minutes?|mins?\.?)(?![a-zäöüß])/gi;
  const val = (s) => (s === "½" ? 0.5 : s === "¼" ? 0.25 : s === "¾" ? 0.75 : Number(String(s).replace(",", ".")));
  for (const m of String(text || "").matchAll(re)) {
    const top = val(m[1]); // a range starts the timer at its lower end: check early
    const hours = /^(std|stunde|hour|hr|h)/i.test(m[3]);
    const half = /½/.test(m[0].slice(m[1].length)) ? 0.5 : 0;
    const minutes = Math.round((top + half) * (hours ? 60 : 1));
    if (minutes > 0 && minutes <= 24 * 60 && !out.some((x) => x.minutes === minutes)) out.push({ text: m[0].trim(), minutes });
  }
  return out;
}

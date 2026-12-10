// What must not be stored: where guns are kept, safe codes or safe locations, key hiding places. The book has
// no field for it; free-text notes are checked here and the form asks before saving such a note.
const WORDS = [
  /\btresor/i, /\bwaffenschrank/i, /\bschrank\b/i, /\bsafe\b(?!ty)/i, /\bgun ?safe/i, /\bcode\b/i, /\bpin\b/i, /\bkombination/i, /\bcombination\b/i,
  /schlüssel/i, /\bkeys?\b/i, /versteck/i, /\bhidden\b/i, /\bhiding\b/i, /lagerort/i, /aufbewahr/i, /\bstored (in|at|under)\b/i, /\bkept (in|at|under)\b/i,
  /\bkeller\b/i, /dachboden/i, /\bcellar\b/i, /\bbasement\b/i, /\battic\b/i,
];
/** true when a text looks like it names a storage place, a safe or a code. */
export const mentionsStorage = (s) => WORDS.some((re) => re.test(String(s || "")));

/** "••••••" or, revealed, the number. The length of the mask is fixed so it does not hint at the number. */
export const maskSerial = (serial, revealed = false) => (!serial ? "" : revealed ? serial : "••••••••");

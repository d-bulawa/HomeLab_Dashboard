// Round count per gun ("Laufleistung"): rounds fired before tracking (gun.roundsBefore) plus the shots of
// every session with this gun. Maintenance: rounds since the last service entry against the interval of the gun.

export function roundsOf(book, gunId, { until } = {}) {
  const g = book.guns?.[gunId];
  if (!g) return 0;
  let n = g.roundsBefore || 0;
  for (const s of Object.values(book.sessions || {})) if (s.gunId === gunId && (!until || s.date <= until)) n += s.shots || 0;
  return n;
}

/** Last service entry (highest round count, then newest date) or null. */
export function lastService(gun) {
  const list = [...(gun.services || [])].sort((a, b) => b.rounds - a.rounds || b.date.localeCompare(a.date));
  return list[0] || null;
}

/**
 * { interval, rounds, since, left, due, soon } for a gun. interval 0 = no reminder (due/soon false).
 * since = rounds since the last service (or since the start of tracking); soon = within 10 % of the interval.
 */
export function maintenance(book, gunId) {
  const g = book.guns?.[gunId];
  const rounds = roundsOf(book, gunId);
  const interval = g?.serviceInterval || 0;
  const last = g ? lastService(g) : null;
  const since = Math.max(0, rounds - (last ? last.rounds : 0));
  if (!interval) return { interval: 0, rounds, since, left: null, due: false, soon: false, last };
  const left = interval - since;
  return { interval, rounds, since, left, due: left <= 0, soon: left > 0 && left <= interval * 0.1, last };
}

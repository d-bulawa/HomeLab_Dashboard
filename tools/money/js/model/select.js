// Selecting bookings across the loaded accounts (pure, tested).
/** All bookings of the chosen accounts (ids; null = all docs), newest first. */
export function allTxns(docs, accountIds = null) {
  const out = [];
  for (const d of Object.values(docs)) {
    if (accountIds && !accountIds.has(d.id)) continue;
    for (const t of Object.values(d.txns || {})) out.push(t);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

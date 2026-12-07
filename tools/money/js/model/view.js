// The data behind the overview and the bookings list for the current filters (pure, tested).
import { allCategories, categoryContext } from "./categories.js";
import { annotate, filterRows, latestDate, periodRange, mainCurrency } from "./stats.js";

export const DEFAULT_FILTERS = { accountIds: null, period: "12m", from: "", to: "", cats: null, q: "" };

/** How many of the three filter groups differ from the default (badge on the phone's filter button). */
export function activeFilterCount(f, { period = true } = {}) {
  return (period && f.period !== DEFAULT_FILTERS.period ? 1 : 0) + (f.accountIds?.length ? 1 : 0) + (f.cats?.length ? 1 : 0);
}

/**
 * state: { docs }, filters: see DEFAULT_FILTERS.
 * Returns { docs (selected, one currency), skipped, currency, categories, ctx, all (every booking of the
 * selection, newest first), range, periodRows (period + search), rows (period + search + categories) }.
 */
export function buildView(state, filters = DEFAULT_FILTERS) {
  const every = Object.values(state.docs || {});
  const chosen = filters.accountIds?.length ? every.filter((d) => filters.accountIds.includes(d.id)) : every;
  const { currency, used, skipped } = mainCurrency(chosen);
  const ctx = categoryContext(state.docs || {});
  const all = annotate(used.flatMap((d) => Object.values(d.txns || {})), ctx).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const range = periodRange(filters.period, latestDate(all), filters);
  const periodRows = filterRows(all, { ...range, q: filters.q, transfers: !!filters.cats?.includes("transfer") });
  const cats = filters.cats?.length ? new Set(filters.cats) : null;
  const rows = cats ? periodRows.filter((r) => cats.has(r.category)) : periodRows;
  return { docs: used, skipped, currency, categories: allCategories(state.docs || {}), ctx, all, range, periodRows, rows };
}

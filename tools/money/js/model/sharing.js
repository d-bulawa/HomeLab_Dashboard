// Sharing helpers (pure, tested). The server decides who may do what (money-api/access.mjs); this only
// builds the next shares map and the list of people who can still be added.
import { ROLES } from "./access.js";

/** shares: { userId: "read" | "edit" } → a new map with userId set to role (null removes). */
export function nextShares(shares, userId, role) {
  const out = { ...(shares || {}) };
  if (role == null) delete out[userId];
  else if (ROLES.includes(role)) out[userId] = role;
  else throw new Error("Role must be read or edit");
  return out;
}

/** Users who can still be added: known users without access, never the owner. */
export const candidates = (users, shares, ownerId) => (users || []).filter((u) => u.id !== ownerId && !(u.id in (shares || {})));

/** [{ id, name, role }] of the people with access, by name; unknown ids keep the id as name. */
export function people(shares, users) {
  const names = new Map((users || []).map((u) => [u.id, u.name]));
  return Object.entries(shares || {}).map(([id, role]) => ({ id, name: names.get(id) || id, role })).sort((a, b) => a.name.localeCompare(b.name));
}

// Who may do what with an account. Pure functions, used by the server on every request and unit tested.
// Roles: owner (the creator; shares, renames, deletes, restores backups), edit (imports, corrects,
// categorises), read (sees everything of the account, changes nothing). Everyone else sees nothing,
// and not even that the account exists (404, never 403).

export const ROLES = ["read", "edit"];
const RANK = { none: 0, read: 1, edit: 2, owner: 3 };

export function roleOf(account, userKey) {
  if (!account || !userKey) return "none";
  if (account.owner === userKey) return "owner";
  const r = account.shares?.[userKey];
  return ROLES.includes(r) ? r : "none";
}

/** actions: view | write | share (owner only) | delete (owner only) */
const NEED = { view: "read", write: "edit", share: "owner", delete: "owner", restore: "owner", meta: "owner" };
export function can(role, action) { return RANK[role] >= RANK[NEED[action] || "owner"] && RANK[role] > 0; }

/** Validate a shares map { userKey: "read" | "edit" } against the known users and the owner. Returns a clean copy. */
export function checkShares(input, { owner, known }) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Shares must be an object");
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === owner) throw new Error("The owner already has full access");
    if (!ROLES.includes(v)) throw new Error("Role must be read or edit");
    if (!known.has(k)) throw new Error("Unknown user: they must sign in once first");
    out[k] = v;
  }
  if (Object.keys(out).length > 20) throw new Error("Too many shares");
  return out;
}

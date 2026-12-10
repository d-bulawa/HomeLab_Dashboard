// Who may do what. Fixed user list from GUNS_USERS ("name-or-id:write,name-or-id:read"); everyone else is
// refused. Pure functions, used by the server on every request and unit tested.
// Roles: write (everything, including restore) and read (sees everything, changes nothing).

export const ROLES = ["read", "write"];

/** "Dennis:write, anna:read" → Map(lowercase key → role). A bad entry is skipped, unknown roles count as read. */
export function parseUsers(spec) {
  const out = new Map();
  for (const part of String(spec || "").split(",")) {
    const [rawKey, rawRole] = part.split(":").map((s) => (s || "").trim());
    const key = rawKey.toLowerCase();
    if (!key) continue;
    out.set(key, (rawRole || "").toLowerCase() === "write" ? "write" : "read");
  }
  return out;
}

/** Role of a signed-in user { id, name } or "none". Matches the HA user id first, then the name. */
export function roleOf(users, user) {
  if (!user) return "none";
  return users.get(String(user.id || "").toLowerCase()) || users.get(String(user.name || "").toLowerCase()) || "none";
}

const NEED = { view: "read", files: "read", write: "write", upload: "write", restore: "write", changes: "write" };
const RANK = { none: 0, read: 1, write: 2 };
export function can(role, action) { return (RANK[role] || 0) > 0 && (RANK[role] || 0) >= RANK[NEED[action] || "write"]; }

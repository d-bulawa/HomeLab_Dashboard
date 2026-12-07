// Client mirror of money-api/access.mjs: who may do what. The SERVER enforces it; this only decides
// which buttons to show. tests/access.test.mjs checks both give the same answers.
export const ROLES = ["read", "edit"];
const RANK = { none: 0, read: 1, edit: 2, owner: 3 };
export function roleOf(account, userKey) {
  if (!account || !userKey) return "none";
  if (account.owner === userKey) return "owner";
  const r = account.shares?.[userKey];
  return ROLES.includes(r) ? r : "none";
}
const NEED = { view: "read", write: "edit", share: "owner", delete: "owner", restore: "owner", meta: "owner" };
export const can = (role, action) => RANK[role] >= RANK[NEED[action] || "owner"] && RANK[role] > 0;

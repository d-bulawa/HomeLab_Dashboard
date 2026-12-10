// UI mirror of guns-api/access.mjs: role "write" may change everything, "read" only looks. The server enforces
// it; the interface only hides what would be refused.
export const canWrite = (role) => role === "write";

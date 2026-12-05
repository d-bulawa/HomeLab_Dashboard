// Storage interface. The app talks to one of these:
//   HttpStore  (http-store.js):  the meals-api container (family-api/server.mjs, MACE_COLLECTION=meals)
//   LocalStore (local-store.js): IndexedDB in this browser (config.json "storage": "local" or ?store=local)
//   MockStore  (mock-store.js):  in memory with sample recipes, for ?mock=1 and the tests
//
// interface Store {
//   kind: "http" | "local" | "mock"
//   health(): Promise<{ ok, auth: "none"|"password"|"homeassistant", version, emergency?, webImport? }>
//   whoami(): Promise<{ name } | null>
//   load(): Promise<{ book, version }>
//   save({ book, changes: [{ summary, code, vars }], version }): Promise<{ version }>
//       throws ConflictError (err.remote = { book, version }) when someone else saved first,
//       AuthError, NetworkError, ServerError
//   uploadFile(blob, name): Promise<{ id, name, type, size }>   (JPEG, PNG, WebP; size checked)
//   fileBlob(id): Promise<Blob>
//   listBackups(): Promise<[{ id, at, size, recipes }]>
//   restoreBackup(id): Promise<{ book, version }>
//   changes({ limit }): Promise<[{ at, user, summary, code?, vars? }]>
//   importPage?(url): Promise<{ url, html }>   web import, only HttpStore (server fetches the page)
//                                                and MockStore; health().webImport says if it is on
//   importImage?(url): Promise<Blob>           a recipe photo from the web (JPEG, PNG, WebP)
// }

export class StoreError extends Error { constructor(message, code) { super(message); this.code = code; } }
export class ConflictError extends StoreError { constructor(remote) { super("Someone else saved first", "conflict"); this.remote = remote; } }
export class AuthError extends StoreError { constructor(msg = "Not Signed In") { super(msg, "auth"); } }
export class NetworkError extends StoreError { constructor(msg = "Server Unreachable") { super(msg, "network"); } }
export class ServerError extends StoreError { constructor(msg = "Server error", status = 500, reason = "") { super(msg, "server"); this.status = status; this.reason = reason; } }

export const MAX_FILE_MB = 15;
export const FILE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const ACCEPT = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";

/** Type from the file's first bytes (what the backend also checks). */
export async function sniffType(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** Check a picture before upload: { ok, type, reason: "too-big" | "type" }. */
export async function checkFile(file) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) return { ok: false, reason: "too-big" };
  const type = await sniffType(file);
  return type ? { ok: true, type } : { ok: false, reason: "type" };
}

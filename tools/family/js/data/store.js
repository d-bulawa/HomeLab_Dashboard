// Storage interface. The app talks to one of these:
//   HttpStore  (http-store.js): the family-api backend container on the NAS
//   MockStore  (mock-store.js): in memory, sample family, for ?mock=1 and the tests
//
// interface Store {
//   kind: "http" | "mock"
//   health(): Promise<{ ok, auth: "none"|"password"|"homeassistant", version, immich: boolean, emergency: boolean }>
//   whoami(): Promise<{ name } | null>
//   load(): Promise<{ tree, version }>
//   save({ tree, changes: [{ summary }], version }): Promise<{ version }>
//       throws ConflictError (err.remote = { tree, version }) when someone else saved first,
//       AuthError, NetworkError, ServerError
//   uploadFile(blob, name): Promise<{ id, name, type, size }>   (server checks type and size)
//   fileBlob(id): Promise<Blob>
//   listBackups(): Promise<[{ id, at, size, people }]>
//   restoreBackup(id): Promise<{ tree, version }>
//   changes({ limit }): Promise<[{ at, user, summary }]>
//   immich(path, { method, body, apiKey, immichUrl, binary }): Promise<json | Blob>
// }

export class StoreError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}
export class ConflictError extends StoreError { constructor(remote) { super("Someone else saved first", "conflict"); this.remote = remote; } }
export class AuthError extends StoreError { constructor(msg = "Not Signed In") { super(msg, "auth"); } }
export class NetworkError extends StoreError { constructor(msg = "Server Unreachable") { super(msg, "network"); } }
export class ServerError extends StoreError { constructor(msg = "Server error", status = 500, reason = "") { super(msg, "server"); this.status = status; this.reason = reason; } }

// File limits (also enforced by the backend).
export const MAX_FILE_MB = 20;
export const FILE_TYPES = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const ACCEPT = ".pdf,.txt,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,image/jpeg,image/png,image/webp";

/** Type from the file's first bytes (what the backend also checks). */
export async function sniffType(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  // text: no NUL bytes in the first KB and valid UTF-8
  const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  if (head.includes(0)) return null;
  try { new TextDecoder("utf-8", { fatal: true }).decode(head.length === 1024 ? head.slice(0, 1020) : head); return "text/plain"; } catch { return null; }
}

/** Check a file before upload. Returns { ok, type, reason }. */
export async function checkFile(file) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) return { ok: false, reason: "too-big" };
  const type = await sniffType(file);
  if (!type || !FILE_TYPES[type]) return { ok: false, reason: "type" };
  return { ok: true, type };
}

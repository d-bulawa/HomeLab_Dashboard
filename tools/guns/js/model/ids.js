// Ids of entries in the book: "<prefix>_<10 random base-36 characters>" (guns-api checks the shape).
// g = gun, a = accessory, m = ammunition (munition), b = booking, s = session, t = target, v = service entry.
export function newId(prefix) {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${[...bytes].map((b) => (b % 36).toString(36)).join("")}`;
}

// guns-api: rights (fixed user list, read/write), validation (fixed fields only), photo cleaning (EXIF/GPS cut),
// and the real server (spawned with GUNS_AUTH=none in a temp folder).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseUsers, roleOf, can } from "../access.mjs";
import { checkBook } from "../validate.mjs";
import { cleanImage, stripJpeg, stripPng } from "../images.mjs";

test("user list and roles", () => {
  const u = parseUsers(" Dennis:write, anna:READ, abc123:write, bad, :read, eve:admin");
  assert.equal(roleOf(u, { id: "x1", name: "Dennis" }), "write");
  assert.equal(roleOf(u, { id: "x2", name: "Anna" }), "read");
  assert.equal(roleOf(u, { id: "ABC123", name: "Someone" }), "write");   // HA id matches before name
  assert.equal(roleOf(u, { id: "x3", name: "bad" }), "read");             // no role → read, never write
  assert.equal(roleOf(u, { id: "x4", name: "eve" }), "read");
  assert.equal(roleOf(u, { id: "x5", name: "mallory" }), "none");
  assert.equal(roleOf(u, null), "none");
  for (const [role, view, write] of [["write", 1, 1], ["read", 1, 0], ["none", 0, 0]]) {
    assert.equal(can(role, "view"), !!view); assert.equal(can(role, "files"), !!view);
    assert.equal(can(role, "write"), !!write); assert.equal(can(role, "upload"), !!write); assert.equal(can(role, "restore"), !!write);
  }
  assert.equal(can("read", "unknown"), false);
});

const gun = (o = {}) => ({ id: "g_abc123", maker: "Maker", model: "P1", caliber: "9 mm Luger", kind: "pistol", serial: "SN1", acquired: "2024-05-01", photos: [], ...o });
const ammo = (o = {}) => ({ id: "m_abc123", caliber: "9 mm Luger", maker: "X", bullet: "FMJ", weight: 124, ...o });

test("validation keeps only known fields (no storage place, no safe code)", () => {
  const b = checkBook({ guns: { g_abc123: gun({ storage: "cellar", safeCode: "1234", safeLocation: "x", keyHiding: "y", notes: "ok" }) }, extra: { a: 1 } });
  assert.deepEqual(Object.keys(b), ["guns", "accessories", "ammo", "bookings", "sessions", "targets"]);
  const g = b.guns.g_abc123;
  for (const k of ["storage", "safeCode", "safeLocation", "keyHiding"]) assert.equal(k in g, false, k);
  assert.equal(g.kind, "pistol");
  assert.equal(checkBook({ guns: { g_abc123: gun({ kind: "cannon" }) } }).guns.g_abc123.kind, "other");
});

test("validation: references, quantities, dates", () => {
  const base = { guns: { g_abc123: gun() }, ammo: { m_abc123: ammo() } };
  const ok = checkBook({ ...base, bookings: { b_abc123: { id: "b_abc123", ammoId: "m_abc123", date: "2026-01-02", kind: "purchase", qty: 50, cents: 1990 } } });
  assert.equal(ok.bookings.b_abc123.cents, 1990);
  const bad = (bk) => assert.throws(() => checkBook({ ...base, bookings: { b_abc123: { id: "b_abc123", ammoId: "m_abc123", date: "2026-01-02", ...bk } } }));
  bad({ kind: "purchase", qty: -5 });
  bad({ kind: "use", qty: 0 });
  bad({ kind: "correction", qty: 0 });
  bad({ kind: "gift", qty: 5 });
  bad({ kind: "use", qty: 5, ammoId: "m_zzzzzz" });
  bad({ kind: "use", qty: 2.5 });
  bad({ kind: "use", qty: 5, date: "2026-02-30" });
  assert.equal(checkBook({ ...base, bookings: { b_abc123: { id: "b_abc123", ammoId: "m_abc123", date: "2026-01-02", kind: "correction", qty: -3, cents: 500 } } }).bookings.b_abc123.cents, 0);
  assert.throws(() => checkBook({ guns: { g_abc123: gun({ id: "g_other1" }) } }));                    // key ≠ id
  assert.throws(() => checkBook({ guns: { g_abc123: gun({ maker: "", model: "" }) } }));
  assert.throws(() => checkBook({ guns: { g_abc123: gun({ photos: ["nothex"] }) } }));
  assert.throws(() => checkBook({ ...base, accessories: { a_abc123: { id: "a_abc123", gunId: "g_nope00", name: "Scope" } } }));
  assert.throws(() => checkBook({ ...base, sessions: { s_abc123: { id: "s_abc123", date: "2026-01-02", gunId: "g_nope00", shots: 10 } } }));
  const s = checkBook({ ...base, sessions: { s_abc123: { id: "s_abc123", date: "2026-01-02", kind: "training", gunId: "g_abc123", shots: 30, series: [91.2, 88], place: 3, organizer: "Club" } } }).sessions.s_abc123;
  assert.equal(s.place, null); assert.equal(s.organizer, "");                                           // only for competitions
});

// A tiny JPEG with an EXIF/GPS block and a comment; the image data itself is fake but structurally valid.
function seg(marker, payload) { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(payload.length + 2, 2); return Buffer.concat([b, payload]); }
export function fakeJpeg() {
  const sof = Buffer.from([8, 0, 10, 0, 20, 1, 1, 0x11, 0]);       // 8 bit, height 10, width 20, 1 component
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPSLatitude 52.5 SECRET-PLACE", "latin1")),
    seg(0xfe, Buffer.from("comment SECRET-PLACE")), seg(0xc0, sof), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3, 4]), Buffer.from([0xff, 0xd9])]);
}
function chunk(type, data) { const b = Buffer.alloc(8); b.writeUInt32BE(data.length, 0); b.write(type, 4, "latin1"); return Buffer.concat([b, data, Buffer.alloc(4)]); }
function fakePng() {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(30, 0); ihdr.writeUInt32BE(15, 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("tEXt", Buffer.from("Location\0SECRET-PLACE")), chunk("eXIf", Buffer.from("SECRET-PLACE")), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);
}

test("photos: metadata is cut, type comes from the bytes", () => {
  const j = stripJpeg(fakeJpeg());
  assert.equal(j.width, 20); assert.equal(j.height, 10);
  assert.equal(j.buf.includes("SECRET-PLACE"), false);
  assert.equal(j.buf.includes("JFIF"), true);
  const p = stripPng(fakePng());
  assert.equal(p.width, 30); assert.equal(p.buf.includes("SECRET-PLACE"), false); assert.equal(p.buf.includes("IDAT"), true);
  assert.throws(() => cleanImage(Buffer.from("<svg onload=x>")));
  assert.throws(() => cleanImage(Buffer.from("GIF89a....")));
  assert.throws(() => cleanImage(fakeJpeg().subarray(0, 30)));
});

// ── the server ──
let child, base, dir;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "guns-test-"));
  const port = 18000 + Math.floor(Math.random() * 2000);
  child = spawn(process.execPath, [path.join(root, "server.mjs")], { env: { ...process.env, GUNS_PORT: String(port), GUNS_DATA_DIR: dir, GUNS_AUTH: "none", GUNS_USERS: "dennis:write,anna:read" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stderr.on("data", (d) => { out += d; });
  await new Promise((resolve, reject) => { child.stdout.on("data", (d) => { if (String(d).includes("listening")) resolve(); }); child.on("exit", () => reject(new Error(out))); });
  base = `http://127.0.0.1:${port}`;
});
after(() => { child?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
const call = (user, p, { method = "GET", body, headers = {} } = {}) => fetch(base + p, { method, headers: { "X-Guns-User": user, ...(body && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}), ...headers }, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });

test("server: rights, versions, photos", async () => {
  assert.equal((await fetch(base + "/api/health")).status, 200);
  assert.equal((await call("mallory", "/api/book")).status, 403);
  assert.equal((await call("anna", "/api/whoami").then((r) => r.json())).role, "read");
  const b0 = await (await call("anna", "/api/book")).json();
  assert.equal(b0.version, "0");
  assert.equal((await call("anna", "/api/book", { method: "PUT", body: { book: {} }, headers: { "If-Match": '"0"' } })).status, 403);
  assert.equal((await call("anna", "/api/files", { method: "POST", body: fakeJpeg() })).status, 403);
  assert.equal((await call("dennis", "/api/book", { method: "PUT", body: { book: {} } })).status, 428);
  // photo upload: cleaned and stored under its hash
  const up = await call("dennis", "/api/files", { method: "POST", body: fakeJpeg() });
  assert.equal(up.status, 201);
  const { id } = await up.json();
  assert.match(id, /^[a-f0-9]{64}$/);
  const got = Buffer.from(await (await call("anna", `/api/files/${id}`)).arrayBuffer());
  assert.equal(got.includes("SECRET-PLACE"), false);
  assert.equal((await call("dennis", "/api/files", { method: "POST", body: Buffer.from("not an image") })).status, 415);
  // save with the photo, then a stale version gets 409 with the current book
  const put = await call("dennis", "/api/book", { method: "PUT", body: { book: { guns: { g_abc123: gun({ photos: [id], safeCode: "9999" }) } }, changes: [{ summary: "Gun added" }] }, headers: { "If-Match": '"0"' } });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).version, "1");
  assert.equal((await call("dennis", "/api/book", { method: "PUT", body: { book: { guns: { g_abc123: gun({ photos: ["a".repeat(64)] }) } } }, headers: { "If-Match": '"1"' } })).status, 400);   // photo never uploaded
  const asReader = await (await call("anna", "/api/book")).json();
  assert.equal(asReader.guns.g_abc123.serial, ""); assert.equal(asReader.guns.g_abc123.restricted, true);
  assert.equal((await (await call("dennis", "/api/book")).json()).guns.g_abc123.serial, "SN1");
  const stale = await call("dennis", "/api/book", { method: "PUT", body: { book: {} }, headers: { "If-Match": '"0"' } });
  assert.equal(stale.status, 409);
  const b1 = await stale.json();
  assert.equal(b1.guns.g_abc123.safeCode, undefined);
  // nothing secret on disk outside the book, the log holds only the summary
  const log = fs.readFileSync(path.join(dir, "changes.jsonl"), "utf8");
  assert.match(log, /Gun added/); assert.doesNotMatch(log, /SN1|Maker|9999/);
  assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "book.json"), "utf8"))).includes("9999"), false);
  // backups: write only
  assert.equal((await call("anna", "/api/backups")).status, 403);
  const backups = await (await call("dennis", "/api/backups")).json();
  assert.equal(backups.length, 1);
  assert.equal((fs.statSync(path.join(dir, "book.json")).mode & 0o777), 0o600);
});

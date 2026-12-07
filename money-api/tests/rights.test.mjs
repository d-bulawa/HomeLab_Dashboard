// Rights: access.mjs unit tests and the real server (spawned, MONEY_AUTH=none, temp folder) with several users.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { roleOf, can, checkShares } from "../access.mjs";
import { checkData, checkMeta } from "../validate.mjs";

test("roles and actions", () => {
  const a = { owner: "u1", shares: { u2: "edit", u3: "read", u4: "bogus" } };
  assert.equal(roleOf(a, "u1"), "owner");
  assert.equal(roleOf(a, "u2"), "edit");
  assert.equal(roleOf(a, "u3"), "read");
  assert.equal(roleOf(a, "u4"), "none");
  assert.equal(roleOf(a, "x"), "none");
  assert.equal(roleOf(null, "u1"), "none");
  for (const [role, view, write, share] of [["owner", 1, 1, 1], ["edit", 1, 1, 0], ["read", 1, 0, 0], ["none", 0, 0, 0]]) {
    assert.equal(can(role, "view"), !!view, `${role} view`);
    assert.equal(can(role, "write"), !!write, `${role} write`);
    assert.equal(can(role, "share"), !!share, `${role} share`);
    assert.equal(can(role, "delete"), !!share, `${role} delete`);
  }
  assert.equal(can("owner", "unknown-action"), true);   // unknown actions need owner
  assert.equal(can("edit", "unknown-action"), false);
});

test("shares: only known users, no owner, only read/edit", () => {
  const known = new Set(["u2", "u3"]);
  assert.deepEqual(checkShares({ u2: "read", u3: "edit" }, { owner: "u1", known }), { u2: "read", u3: "edit" });
  assert.throws(() => checkShares({ u1: "edit" }, { owner: "u1", known }));
  assert.throws(() => checkShares({ u2: "admin" }, { owner: "u1", known }));
  assert.throws(() => checkShares({ stranger: "read" }, { owner: "u1", known }));
  assert.throws(() => checkShares([], { owner: "u1", known }));
});

const acc = { id: "a_000000000001", currency: "EUR" };
const txn = (o = {}) => ({ id: "0123456789abcdef", account: acc.id, date: "2026-03-01", amount: -500, currency: "EUR", payee: "X", purpose: "", ...o });

test("validation: whole cents, dates, account and currency must match", () => {
  const ok = checkData({ txns: { "0123456789abcdef": txn() } }, acc);
  assert.equal(ok.txns["0123456789abcdef"].amount, -500);
  for (const bad of [txn({ amount: 5.5 }), txn({ date: "2026-02-30" }), txn({ account: "a_000000000002" }), txn({ currency: "USD" }), txn({ id: "short" })]) {
    assert.throws(() => checkData({ txns: { [bad.id]: bad } }, acc));
  }
  assert.throws(() => checkData({ txns: { aaaaaaaaaaaaaaaa: txn() } }, acc));   // key differs from id
  assert.throws(() => checkMeta({ name: "  " }));
  assert.throws(() => checkMeta({ name: "x", iban: "nonsense" }));
  assert.equal(checkMeta({ name: "x", iban: "de89 3704 0044 0532 0130 00" }).iban, "DE89370400440532013000");
  assert.equal(checkMeta({ name: "x", kind: "weird" }).kind, "giro");
});

// ── the server ──
let child, base, dir;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "money-test-"));
  child = spawn(process.execPath, [path.join(root, "server.mjs")], { env: { ...process.env, MONEY_AUTH: "none", MONEY_PORT: "0", MONEY_DATA_DIR: dir, MONEY_ALLOWED_ORIGINS: "http://dash.test" }, stdio: ["ignore", "pipe", "pipe"] });
  base = await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => { const m = /listening on (\d+)/.exec(String(d)); if (m) resolve(`http://127.0.0.1:${m[1]}`); });
    child.on("exit", (c) => reject(new Error(`server exited ${c}`)));
    setTimeout(() => reject(new Error("server did not start")), 8000);
  });
});
after(() => { child?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = async (user, method, url, body, headers = {}) => {
  const r = await fetch(base + url, { method, headers: { "X-Money-User": user, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { /* none */ }
  return { status: r.status, json, etag: r.headers.get("etag") };
};

test("server: owner creates, strangers see nothing, shares are enforced per role", async () => {
  // everyone signs in once, so they are known users
  for (const u of ["alice", "bob", "carol"]) assert.equal((await call(u, "GET", "/api/whoami")).status, 200);
  const created = await call("alice", "POST", "/api/accounts", { name: "Checking", bank: "sparkasse", kind: "giro", currency: "EUR", iban: "DE89370400440532013000" });
  assert.equal(created.status, 201);
  const id = created.json.id;
  assert.equal(created.json.role, "owner");

  // a stranger: not listed, and the account is "not found", never "forbidden"
  assert.equal((await call("bob", "GET", "/api/accounts")).json.length, 0);
  assert.equal((await call("bob", "GET", `/api/accounts/${id}`)).status, 404);
  assert.equal((await call("bob", "PUT", `/api/accounts/${id}/data`, { txns: {} }, { "If-Match": '"1"' })).status, 404);
  assert.equal((await call("bob", "PUT", `/api/accounts/${id}/shares`, { shares: { bob: "edit" } })).status, 404);

  // share: bob reads, carol edits; the owner cannot share with nobody-known
  assert.equal((await call("alice", "PUT", `/api/accounts/${id}/shares`, { shares: { nobody: "read" } })).status, 400);
  const sh = await call("alice", "PUT", `/api/accounts/${id}/shares`, { shares: { bob: "read", carol: "edit" } });
  assert.equal(sh.status, 200);
  assert.deepEqual(sh.json.shares, { bob: "read", carol: "edit" });

  // reader: sees the account (without the share list), cannot write, cannot share, cannot delete or rename
  const rb = await call("bob", "GET", `/api/accounts/${id}`);
  assert.equal(rb.status, 200); assert.equal(rb.json.role, "read"); assert.equal(rb.json.shares, undefined);
  assert.equal((await call("bob", "PUT", `/api/accounts/${id}/data`, { txns: {} }, { "If-Match": rb.etag })).status, 403);
  assert.equal((await call("bob", "PUT", `/api/accounts/${id}/shares`, { shares: { bob: "edit" } })).status, 403);
  assert.equal((await call("bob", "DELETE", `/api/accounts/${id}`)).status, 403);
  assert.equal((await call("bob", "PATCH", `/api/accounts/${id}`, { name: "Mine now" })).status, 403);
  assert.equal((await call("bob", "GET", `/api/accounts/${id}/backups`)).status, 403);

  // editor: writes bookings, still cannot share, rename, delete or restore
  const rc = await call("carol", "GET", `/api/accounts/${id}`);
  assert.equal(rc.json.role, "edit");
  const t = { id: "0123456789abcdef", account: id, date: "2026-03-01", amount: -500, currency: "EUR", payee: "Shop", purpose: "x" };
  const put = await call("carol", "PUT", `/api/accounts/${id}/data`, { txns: { [t.id]: t }, statements: [], rules: [], changes: [{ summary: "Imported 1 booking" }] }, { "If-Match": rc.etag });
  assert.equal(put.status, 200);
  assert.equal((await call("carol", "PUT", `/api/accounts/${id}/shares`, { shares: { carol: "edit" } })).status, 403);
  assert.equal((await call("carol", "PATCH", `/api/accounts/${id}`, { name: "Mine" })).status, 403);
  assert.equal((await call("carol", "DELETE", `/api/accounts/${id}`)).status, 403);
  assert.equal((await call("carol", "GET", `/api/accounts/${id}/backups`)).status, 403);

  // an editor cannot smuggle ownership or shares in through the data route
  const re = await call("carol", "GET", `/api/accounts/${id}`);
  const sneaky = await call("carol", "PUT", `/api/accounts/${id}/data`, { txns: re.json.txns, owner: "carol", shares: { carol: "edit", bob: "edit" } }, { "If-Match": re.etag });
  assert.equal(sneaky.status, 200);
  const ro = await call("alice", "GET", `/api/accounts/${id}`);
  assert.equal(ro.json.owner, "alice");
  assert.deepEqual(ro.json.shares, { bob: "read", carol: "edit" });

  // the reader now sees the new booking; version conflicts return 409 with the current state
  assert.equal(Object.keys((await call("bob", "GET", `/api/accounts/${id}`)).json.txns).length, 1);
  const stale = await call("carol", "PUT", `/api/accounts/${id}/data`, { txns: {} }, { "If-Match": rc.etag });
  assert.equal(stale.status, 409);
  assert.equal((await call("carol", "PUT", `/api/accounts/${id}/data`, { txns: {} })).status, 428);

  // the share list shows in the owner's account list, not in the editor's
  assert.deepEqual((await call("alice", "GET", "/api/accounts")).json[0].shares, { bob: "read", carol: "edit" });
  assert.equal((await call("carol", "GET", "/api/accounts")).json[0].shares, undefined);

  // revoking takes effect immediately
  await call("alice", "PUT", `/api/accounts/${id}/shares`, { shares: { carol: "edit" } });
  assert.equal((await call("bob", "GET", `/api/accounts/${id}`)).status, 404);

  // owner: backups listed and restorable; the change log has no booking contents
  const backups = await call("alice", "GET", `/api/accounts/${id}/backups`);
  assert.ok(backups.json.length >= 2);
  const log = fs.readFileSync(path.join(dir, "changes.jsonl"), "utf8");
  assert.doesNotMatch(log, /Shop|DE89|-500/);
  assert.equal((await call("alice", "GET", `/api/changes?account=${id}`)).status, 200);
  assert.equal((await call("bob", "GET", `/api/changes?account=${id}`)).status, 404);

  // delete moves to trash
  assert.equal((await call("alice", "DELETE", `/api/accounts/${id}`)).status, 200);
  assert.equal((await call("alice", "GET", `/api/accounts/${id}`)).status, 404);
  assert.ok(fs.readdirSync(path.join(dir, "trash")).length === 1);
});

test("server: bad input is refused, origins are checked, files are private", async () => {
  const c = await call("dora", "POST", "/api/accounts", { name: "Cards", kind: "card", currency: "EUR" });
  const id = c.json.id;
  const g = await call("dora", "GET", `/api/accounts/${id}`);
  const bad = { id: "0123456789abcdef", account: id, date: "2026-03-01", amount: 1.5, currency: "EUR" };
  assert.equal((await call("dora", "PUT", `/api/accounts/${id}/data`, { txns: { [bad.id]: bad } }, { "If-Match": g.etag })).status, 400);
  assert.equal((await call("dora", "POST", "/api/accounts", { name: "" })).status, 400);
  assert.equal((await call("dora", "GET", "/api/accounts/../../etc/passwd")).status, 404);
  assert.equal((await call("dora", "GET", "/api/accounts/a_zzzz")).status, 404);
  const foreign = await fetch(`${base}/api/accounts`, { headers: { Origin: "http://evil.test", "X-Money-User": "dora" } });
  assert.equal(foreign.status, 403);
  const ok = await fetch(`${base}/api/health`, { headers: { Origin: "http://dash.test" } });
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://dash.test");
  for (const f of fs.readdirSync(path.join(dir, "accounts"))) assert.equal(fs.statSync(path.join(dir, "accounts", f)).mode & 0o077, 0, "account files are owner-only");
});

test("a booking may carry a document link, cut to length; a broken one is dropped", () => {
  const long = "x".repeat(500);
  const out = checkData({ txns: { "0123456789abcdef": txn({ link: { src: "paperless", id: "42", title: long, extra: "no" } }) } }, acc);
  const l = out.txns["0123456789abcdef"].link;
  assert.deepEqual(Object.keys(l).sort(), ["id", "src", "title"]);
  assert.equal(l.title.length, 120);
  assert.equal("link" in checkData({ txns: { "0123456789abcdef": txn({ link: "javascript:1" }) } }, acc).txns["0123456789abcdef"], false);
  assert.equal("link" in checkData({ txns: { "0123456789abcdef": txn({ link: { src: "paperless" } }) } }, acc).txns["0123456789abcdef"], false);
});

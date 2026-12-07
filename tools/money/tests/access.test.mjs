// The client mirror (js/model/access.js) must answer exactly like the server (money-api/access.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import * as client from "../js/model/access.js";
import * as server from "../../../money-api/access.mjs";

const accounts = [
  { owner: "anna", shares: { ben: "edit", cem: "read", dan: "bogus" } },
  { owner: "anna" },
  { owner: "anna", shares: {} },
  null,
];
const users = ["anna", "ben", "cem", "dan", "eve", "", null];
const actions = ["view", "write", "share", "delete", "restore", "meta", "unknown"];

test("roleOf and can agree for every account, user and action", () => {
  assert.deepEqual(client.ROLES, server.ROLES);
  for (const a of accounts) for (const u of users) {
    const rc = client.roleOf(a, u), rs = server.roleOf(a, u);
    assert.equal(rc, rs, `roleOf ${JSON.stringify(a)} ${u}`);
    for (const act of actions) assert.equal(client.can(rc, act), server.can(rs, act), `${rc} ${act}`);
  }
});

test("strangers can do nothing, owners everything", () => {
  const a = accounts[0];
  for (const act of actions) {
    assert.equal(server.can(server.roleOf(a, "eve"), act), false);
    assert.equal(server.can(server.roleOf(a, "anna"), act), true);
  }
  assert.equal(server.can(server.roleOf(a, "cem"), "write"), false);
  assert.equal(server.can(server.roleOf(a, "ben"), "write"), true);
  assert.equal(server.can(server.roleOf(a, "ben"), "share"), false);
});

import { nextShares, candidates, people } from "../js/model/sharing.js";

test("sharing helpers build the next shares map and the list of people to add", () => {
  const shares = { ben: "edit" };
  assert.deepEqual(nextShares(shares, "cem", "read"), { ben: "edit", cem: "read" });
  assert.deepEqual(nextShares(shares, "ben", "read"), { ben: "read" });
  assert.deepEqual(nextShares(shares, "ben", null), {});
  assert.deepEqual(shares, { ben: "edit" }, "the old map is not changed");
  assert.throws(() => nextShares(shares, "x", "owner"));
  const users = [{ id: "anna", name: "Anna" }, { id: "ben", name: "Ben" }, { id: "cem", name: "Cem" }];
  assert.deepEqual(candidates(users, shares, "anna").map((u) => u.id), ["cem"]);
  assert.deepEqual(people({ cem: "read", ghost: "edit", ben: "edit" }, users).map((p) => [p.name, p.role]), [["Ben", "edit"], ["Cem", "read"], ["ghost", "edit"]]);
  // what the client offers, the server accepts
  assert.deepEqual(server.checkShares(nextShares(shares, "cem", "read"), { owner: "anna", known: new Set(["ben", "cem"]) }), { ben: "edit", cem: "read" });
});

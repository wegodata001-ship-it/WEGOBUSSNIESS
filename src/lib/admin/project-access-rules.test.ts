import assert from "node:assert/strict";
import { MAX_ACCESS_PASSWORD, isSafeDocId, sanitizeAccessRow, toAccessRowView } from "@/lib/admin/project-access-rules";

// A complete row is kept; the password is kept exactly as typed (spaces included).
const full = sanitizeAccessRow({
  userType: " מנהל ",
  username: " admin@site.co.il ",
  password: "  p@ss word ",
  link: "https://site.co.il/admin",
  note: "רק מהמשרד",
});
assert.equal(full.ok, true);
if (full.ok) {
  assert.equal(full.row.userType, "מנהל");
  assert.equal(full.row.username, "admin@site.co.il");
  assert.equal(full.row.password, "  p@ss word ");
  assert.equal(full.row.link, "https://site.co.il/admin");
  assert.equal(full.row.clearPassword, false);
}

// Empty rows and bad links are refused.
assert.deepEqual(sanitizeAccessRow({}), { ok: false, error: "ROW_EMPTY" });
assert.deepEqual(sanitizeAccessRow({ userType: "לקוח", link: "javascript:alert(1)" }), { ok: false, error: "BAD_LINK" });
assert.deepEqual(sanitizeAccessRow({ userType: "x", password: "a".repeat(MAX_ACCESS_PASSWORD + 1) }), { ok: false, error: "PASSWORD_TOO_LONG" });

// "Remove password" only when no new password was typed.
const clear = sanitizeAccessRow({ userType: "עובד שטח", clearPassword: true });
assert.ok(clear.ok && clear.row.clearPassword);
const replace = sanitizeAccessRow({ userType: "עובד שטח", clearPassword: true, password: "new" });
assert.ok(replace.ok && !replace.row.clearPassword);

// The browser view never carries the encrypted fields or the password.
const view = toAccessRowView("r1", {
  userType: "משרד",
  username: "office",
  ciphertext: "AAAA",
  iv: "BBBB",
  authTag: "CCCC",
  link: "",
  note: "",
  updatedAt: new Date("2026-12-14T08:00:00Z"),
});
assert.deepEqual(view, {
  id: "r1",
  userType: "משרד",
  username: "office",
  link: null,
  note: "",
  hasPassword: true,
  legacy: false,
  updatedAt: "2026-12-14T08:00:00.000Z",
});
assert.equal(JSON.stringify(view).includes("AAAA"), false);
assert.equal(toAccessRowView("r2", { userType: "לקוח" }).hasPassword, false);

// Ids from URLs / bodies must be plain document ids (no path tricks).
assert.equal(isSafeDocId("aB3_x-9"), true);
assert.equal(isSafeDocId("legacy"), true);
for (const bad of ["", "a/b", "../x", "a.b", "x".repeat(129), 5, null]) assert.equal(isSafeDocId(bad), false, String(bad));

console.log("project-access-rules.test.ts: OK");

import assert from "node:assert/strict";
import {
  DRAFT_TTL_MS,
  draftStorageKey,
  isSecretField,
  mergeDraft,
  parseDraft,
  sameDraft,
  serializeDraft,
  stripSecrets,
} from "./form-draft";

// Key: per user + business + form + record; nothing without a user.
assert.equal(
  draftStorageKey({ userId: "u1", businessId: "b1", form: "project", recordId: "p/1" }),
  "wego:draft:v1:u1:b1:project:p_1",
);
assert.equal(draftStorageKey({ userId: "u1", businessId: "b1", form: "task" }), "wego:draft:v1:u1:b1:task:new");
assert.equal(draftStorageKey({ userId: null, businessId: "b1", form: "task" }), null);
assert.equal(draftStorageKey({ userId: "u1", businessId: "", form: "task" }), null);
assert.notEqual(
  draftStorageKey({ userId: "u1", businessId: "b1", form: "project", recordId: "a" }),
  draftStorageKey({ userId: "u2", businessId: "b1", form: "project", recordId: "a" }),
);

// Secrets are never stored, at any depth.
for (const name of ["password", "Password", "passwordConfigured", "passwordSecretRef", "newPassword", "apiKey", "api_key", "secret", "token", "privateKey", "credentials", "passwd"]) {
  assert.equal(isSecretField(name), true, name);
}
for (const name of ["name", "username", "systemUrl", "technicalNotes", "databaseNotes", "keywords"]) {
  assert.equal(isSecretField(name), false, name);
}
const withSecrets = { name: "מערכת", password: "hunter2", nested: { token: "t", note: "ok" }, rows: [{ apiKey: "k", label: "x" }] };
const stripped = stripSecrets(withSecrets);
assert.deepEqual(stripped, { name: "מערכת", nested: { note: "ok" }, rows: [{ label: "x" }] });
const raw = serializeDraft(withSecrets, 1_000);
assert.equal(raw.includes("hunter2"), false);
assert.equal(raw.includes("\"t\""), false);
assert.equal(withSecrets.password, "hunter2", "the original object is not changed");

// Parse: round trip, broken, expired, future.
assert.deepEqual(parseDraft(serializeDraft({ a: 1 }, 1_000), 2_000), { a: 1 });
assert.equal(parseDraft(null), null);
assert.equal(parseDraft("not json"), null);
assert.equal(parseDraft(JSON.stringify({ v: 2, savedAt: 1, data: {} }), 2), null);
assert.equal(parseDraft(JSON.stringify({ v: 1, savedAt: 1, data: [] }), 2), null);
assert.equal(parseDraft(serializeDraft({ a: 1 }, 0), DRAFT_TTL_MS + 1), null);
assert.equal(parseDraft(serializeDraft({ a: 1 }, 10_000_000), 0), null);

// Change detection ignores key order and secret fields.
assert.equal(sameDraft({ a: 1, b: "x" }, { b: "x", a: 1 }), true);
assert.equal(sameDraft({ a: 1, password: "1" }, { a: 1, password: "2" }), true);
assert.equal(sameDraft({ a: 1 }, { a: 2 }), false);
assert.equal(sameDraft({ list: ["a", "b"] }, { list: ["b", "a"] }), false);

// Merge: known fields of a compatible type only; id and secrets stay from the form.
const base = { id: "p1", name: "", dueDate: "2026-12-14", progress: 0, tags: [] as string[], owner: null as string | null, password: "" };
const merged = mergeDraft(base, { id: "other", name: "חדש", dueDate: "2026-12-31", progress: "lots", tags: ["x"], owner: "e1", password: "leak", extra: 1 });
assert.deepEqual(merged, { id: "p1", name: "חדש", dueDate: "2026-12-31", progress: 0, tags: ["x"], owner: "e1", password: "" });

console.log("FORM_DRAFT_TESTS_PASS");

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  accessRowAad,
  credentialKeys,
  decryptSecret,
  encryptSecret,
  decryptProjectPassword,
  encryptProjectPassword,
  parseProjectCredentialsKey,
  projectCredentialAad,
} from "@/lib/security/project-credentials-crypto";

const key = randomBytes(32);
assert.equal(parseProjectCredentialsKey(key.toString("base64"))?.equals(key), true);
assert.equal(parseProjectCredentialsKey(key.toString("hex"))?.equals(key), true);
assert.equal(parseProjectCredentialsKey("too-short"), null);
assert.equal(parseProjectCredentialsKey(""), null);

const encrypted = encryptProjectPassword({
  plaintext: "S3cret!Value",
  businessId: "biz-1",
  projectId: "proj-1",
  key,
});
assert.ok(!("error" in encrypted));
if (!("error" in encrypted)) {
  assert.equal(encrypted.algorithm, "aes-256-gcm");
  assert.ok(encrypted.ciphertext);
  assert.ok(encrypted.iv);
  assert.ok(encrypted.authTag);
  assert.notEqual(encrypted.ciphertext.includes("S3cret"), true);

  const ok = decryptProjectPassword({
    record: encrypted,
    businessId: "biz-1",
    projectId: "proj-1",
    key,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.password, "S3cret!Value");

  // Wrong project AAD must fail (cannot move ciphertext across projects).
  const wrongProject = decryptProjectPassword({
    record: encrypted,
    businessId: "biz-1",
    projectId: "proj-OTHER",
    key,
  });
  assert.equal(wrongProject.ok, false);

  const wrongBusiness = decryptProjectPassword({
    record: encrypted,
    businessId: "biz-OTHER",
    projectId: "proj-1",
    key,
  });
  assert.equal(wrongBusiness.ok, false);
}

const empty = encryptProjectPassword({
  plaintext: "",
  businessId: "biz-1",
  projectId: "proj-1",
  key,
});
assert.deepEqual(empty, { error: "EMPTY_PASSWORD" });

const missingKey = encryptProjectPassword({
  plaintext: "x",
  businessId: "biz-1",
  projectId: "proj-1",
  key: null,
});
assert.deepEqual(missingKey, { error: "ENCRYPTION_NOT_CONFIGURED" });

assert.ok(projectCredentialAad("a", "b").includes("a"));
assert.notEqual(
  projectCredentialAad("a", "b").toString("utf8"),
  projectCredentialAad("a", "c").toString("utf8"),
);

// ---- access rows: AES-256-GCM bound to business + project + row
const rowAad = accessRowAad("biz-1", "proj-1", "row-1");
const sealed = encryptSecret({ plaintext: "שלום-Pass#1", aad: rowAad, key });
assert.ok(!("error" in sealed));
if (!("error" in sealed)) {
  // The stored record never contains the password.
  assert.equal(JSON.stringify(sealed).includes("Pass#1"), false);
  assert.deepEqual(decryptSecret({ record: sealed, aad: rowAad, keys: [key] }), { ok: true, password: "שלום-Pass#1" });
  // Moving the ciphertext to another row / project fails.
  assert.equal(decryptSecret({ record: sealed, aad: accessRowAad("biz-1", "proj-1", "row-2"), keys: [key] }).ok, false);
  assert.equal(decryptSecret({ record: sealed, aad: accessRowAad("biz-1", "proj-2", "row-1"), keys: [key] }).ok, false);
  // Tampering is detected.
  const tampered = { ...sealed, ciphertext: Buffer.from("x".repeat(12)).toString("base64") };
  assert.equal(decryptSecret({ record: tampered, aad: rowAad, keys: [key] }).ok, false);
  // No key configured → a clear "not configured" answer, not a crash.
  assert.deepEqual(decryptSecret({ record: sealed, aad: rowAad, keys: [] }), { ok: false, error: "ENCRYPTION_NOT_CONFIGURED" });
  // Same password twice → different ciphertext (random IV).
  const again = encryptSecret({ plaintext: "שלום-Pass#1", aad: rowAad, key });
  assert.ok(!("error" in again) && again.ciphertext !== sealed.ciphertext);
}
assert.deepEqual(encryptSecret({ plaintext: "x", aad: rowAad, key: null }), { error: "ENCRYPTION_NOT_CONFIGURED" });

// ---- key names: CREDENTIALS_ENCRYPTION_KEY first, the older name still read
const newKey = randomBytes(32);
const oldKey = randomBytes(32);
assert.deepEqual(credentialKeys({}), []);
assert.deepEqual(credentialKeys({ CREDENTIALS_ENCRYPTION_KEY: "bad" }), []);
const both = credentialKeys({
  CREDENTIALS_ENCRYPTION_KEY: newKey.toString("base64"),
  PROJECT_CREDENTIALS_ENCRYPTION_KEY: oldKey.toString("hex"),
});
assert.equal(both.length, 2);
assert.ok(both[0].equals(newKey));
assert.ok(both[1].equals(oldKey));
// Same value under both names is used once.
assert.equal(credentialKeys({ CREDENTIALS_ENCRYPTION_KEY: newKey.toString("base64"), PROJECT_CREDENTIALS_ENCRYPTION_KEY: newKey.toString("hex") }).length, 1);
// A password saved with the old key still opens when both keys are configured.
const savedWithOld = encryptSecret({ plaintext: "legacy", aad: rowAad, key: oldKey });
if (!("error" in savedWithOld)) {
  assert.deepEqual(decryptSecret({ record: savedWithOld, aad: rowAad, keys: both }), { ok: true, password: "legacy" });
  assert.equal(decryptSecret({ record: savedWithOld, aad: rowAad, keys: [newKey] }).ok, false);
}

console.log("project-credentials-crypto.test.ts: OK");

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mapFieldData, normalizePlatform, parseLeadgenChanges, verifyMetaSignature } from "@/lib/crm/meta";

const secret = "app-secret";
const body = JSON.stringify({ object: "page", entry: [] });
const good = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
assert.ok(verifyMetaSignature(body, good, secret));
assert.ok(!verifyMetaSignature(body, good, "other-secret"));
assert.ok(!verifyMetaSignature(`${body} `, good, secret));
assert.ok(!verifyMetaSignature(body, null, secret));
assert.ok(!verifyMetaSignature(body, "sha1=abc", secret));
assert.ok(!verifyMetaSignature(body, good, ""));

const changes = parseLeadgenChanges({
  object: "page",
  entry: [
    {
      id: "111",
      time: 1765360000,
      changes: [
        { field: "leadgen", value: { leadgen_id: "4444", page_id: "111", form_id: "222", ad_id: "333", created_time: 1765360000 } },
        { field: "feed", value: { post_id: "x" } },
        { field: "leadgen", value: { leadgen_id: 5555 } },
      ],
    },
  ],
});
assert.equal(changes.length, 2);
assert.equal(changes[0].leadgenId, "4444");
assert.equal(changes[0].formId, "222");
assert.equal(changes[0].createdTime?.getTime(), 1765360000 * 1000);
assert.equal(changes[1].leadgenId, "5555");
assert.equal(changes[1].pageId, "111");
assert.deepEqual(parseLeadgenChanges({ object: "instagram", entry: [] }), []);
assert.deepEqual(parseLeadgenChanges(null), []);

const mapped = mapFieldData([
  { name: "full_name", values: ["Sara Cohen"] },
  { name: "phone_number", values: ["+972541234567"] },
  { name: "email", values: ["sara@example.com"] },
  { name: "איזה_שירות_מעניין_אותך?", values: ["מערכת ניהול"] },
  { name: "city", values: [""] },
]);
assert.equal(mapped.name, "Sara Cohen");
assert.equal(mapped.phone, "+972541234567");
assert.equal(mapped.email, "sara@example.com");
assert.deepEqual(mapped.extraFields, [{ name: "איזה_שירות_מעניין_אותך?", value: "מערכת ניהול" }]);

const split = mapFieldData([
  { name: "first_name", values: ["Ali"] },
  { name: "last_name", values: ["Haj"] },
  { name: "Phone", values: ["0501112222"] },
]);
assert.equal(split.name, "Ali Haj");
assert.equal(split.phone, "0501112222");

assert.equal(normalizePlatform("ig"), "instagram");
assert.equal(normalizePlatform("fb"), "facebook");
assert.equal(normalizePlatform(undefined), "");

console.log("META_LEADS_PASS");

import assert from "node:assert/strict";
import {
  applyCallOutcome,
  isStaleNewLead,
  leadBucket,
  matchesLeadSearch,
  needsCallNow,
  normalizePhone,
  toLead,
  whatsappNumber,
} from "@/lib/crm/lead-rules";

const now = new Date("2026-12-10T10:00:00Z");
const HOUR = 60 * 60 * 1000;

// No answer → back in the queue automatically, 2h later, then 1 day later.
const first = applyCallOutcome({ status: "NEW", callCount: 0, unreachedCount: 0 }, { outcome: "NO_ANSWER", now });
assert.equal(first.status, "NO_ANSWER");
assert.equal(first.callCount, 1);
assert.equal(first.unreachedCount, 1);
assert.equal(first.nextFollowUpAt?.getTime(), now.getTime() + 2 * HOUR);

const second = applyCallOutcome({ status: first.status, callCount: 1, unreachedCount: 1 }, { outcome: "BUSY", now });
assert.equal(second.unreachedCount, 2);
assert.equal(second.nextFollowUpAt?.getTime(), now.getTime() + 24 * HOUR);

// Many tries cap at 3 days.
const many = applyCallOutcome({ status: "NO_ANSWER", callCount: 9, unreachedCount: 9 }, { outcome: "VOICEMAIL", now });
assert.equal(many.nextFollowUpAt?.getTime(), now.getTime() + 72 * HOUR);

// Interested lead that did not answer keeps its status but still gets a callback.
const interested = applyCallOutcome({ status: "INTERESTED", callCount: 2, unreachedCount: 0 }, { outcome: "NO_ANSWER", now });
assert.equal(interested.status, "INTERESTED");
assert.ok(interested.nextFollowUpAt);

// Answered → resets unreached counter; default status FOLLOW_UP for a new lead.
const answered = applyCallOutcome({ status: "NO_ANSWER", callCount: 2, unreachedCount: 2 }, { outcome: "ANSWERED", now });
assert.equal(answered.status, "FOLLOW_UP");
assert.equal(answered.unreachedCount, 0);
assert.equal(answered.nextFollowUpAt, null);

const won = applyCallOutcome(
  { status: "INTERESTED", callCount: 1, unreachedCount: 0 },
  { outcome: "ANSWERED", now, nextStatus: "WON", followUpAt: new Date(now.getTime() + HOUR) },
);
assert.equal(won.status, "WON");
assert.equal(won.nextFollowUpAt, null);

const wrong = applyCallOutcome({ status: "NEW", callCount: 0, unreachedCount: 0 }, { outcome: "WRONG_NUMBER", now });
assert.equal(wrong.status, "LOST");

// Buckets / queue
assert.equal(leadBucket({ status: "NEW", callCount: 0, nextFollowUpAt: null }, now), "new");
assert.equal(leadBucket({ status: "NO_ANSWER", callCount: 1, nextFollowUpAt: new Date(now.getTime() - 1) }, now), "due");
assert.equal(leadBucket({ status: "NO_ANSWER", callCount: 1, nextFollowUpAt: new Date(now.getTime() + HOUR) }, now), "scheduled");
assert.equal(leadBucket({ status: "WON", callCount: 1, nextFollowUpAt: new Date(now.getTime() - 1) }, now), "closed");
assert.ok(needsCallNow({ status: "NEW", callCount: 0, nextFollowUpAt: null }, now));
assert.ok(!needsCallNow({ status: "FOLLOW_UP", callCount: 1, nextFollowUpAt: null }, now));
assert.ok(isStaleNewLead({ status: "NEW", callCount: 0, createdAt: new Date(now.getTime() - 2 * HOUR) }, now));
assert.ok(!isStaleNewLead({ status: "NEW", callCount: 0, createdAt: new Date(now.getTime() - 10 * 60 * 1000) }, now));

// Phones
assert.equal(normalizePhone("054-123 4567"), "0541234567");
assert.equal(normalizePhone("+972 54-123-4567"), "+972541234567");
assert.equal(whatsappNumber("054-1234567"), "972541234567");
assert.equal(whatsappNumber("+972541234567"), "972541234567");

// Search & conversion
const lead = toLead("l1", {
  name: "Ahmad",
  phone: "054-1234567",
  status: "BOGUS",
  source: "META",
  createdAt: "2026-12-10T08:00:00.000Z",
  extraFields: [{ name: "city", value: "Nazareth" }, { value: "no-name" }],
});
assert.equal(lead.status, "NEW");
assert.equal(lead.source, "META");
assert.equal(lead.createdAt?.toISOString(), "2026-12-10T08:00:00.000Z");
assert.equal(lead.extraFields.length, 1);
assert.ok(matchesLeadSearch(lead, "1234"));
assert.ok(matchesLeadSearch(lead, "ahm"));
assert.ok(!matchesLeadSearch(lead, "zzz"));

console.log("LEAD_RULES_PASS");

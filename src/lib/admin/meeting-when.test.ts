import assert from "node:assert/strict";
import { formatMeetingWhen } from "./meeting-time";

const he = formatMeetingWhen("2026-12-14", "10:00", "11:00", "he");
assert.equal(he.day, "יום שני, 14 בדצמבר");
assert.equal(he.time, "10:00–11:00");
assert.equal(he.text, "יום שני, 14 בדצמבר · 10:00–11:00");
assert.ok(!/\d{4}10:00|בדצמבר10/.test(he.text), "date and time are separated");

const ar = formatMeetingWhen("2026-12-14", "10:00", "11:00", "ar");
assert.ok(ar.day.includes("14") && ar.day.includes("الاثنين"), ar.day);
assert.ok(ar.text.endsWith(" · 10:00–11:00"), ar.text);
assert.ok(!/[٠-٩]/.test(ar.text), "Latin digits in Arabic too");

assert.equal(formatMeetingWhen("2026-12-14", "09:30", null, "he").text, "יום שני, 14 בדצמבר · 09:30");
assert.equal(formatMeetingWhen("bad", "09:30", "10:00", "he").text, "09:30–10:00");
assert.equal(formatMeetingWhen("2026-12-14", "", "", "he").text, "יום שני, 14 בדצמבר");

console.log("MEETING_WHEN_TESTS_PASS");

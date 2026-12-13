import assert from "node:assert/strict";
import { sanitizeClientTypes } from "@/lib/clients/client-types";
import { isDoneOn, isRepeating, occursOn, sanitizeOccurrenceDone, sanitizeRepeat, weekdayOf } from "./recurrence";

// Old tasks have no rule: one-time on their own date.
assert.deepEqual(sanitizeRepeat(undefined), { kind: "ONCE", weekdays: [], dates: [], until: null });
assert.equal(isRepeating(sanitizeRepeat(null)), false);
assert.equal(occursOn(null, "2026-12-13", "2026-12-13"), true);
assert.equal(occursOn(null, "2026-12-13", "2026-12-14"), false);

// 2026-12-13 is a Sunday.
assert.equal(weekdayOf("2026-12-13"), 0);

const daily = sanitizeRepeat({ kind: "DAILY", until: "2026-12-20", weekdays: [1], dates: ["2026-01-01"] });
assert.deepEqual(daily, { kind: "DAILY", weekdays: [], dates: [], until: "2026-12-20" });
assert.equal(occursOn(daily, "2026-12-13", "2026-12-12"), false, "not before the start");
assert.equal(occursOn(daily, "2026-12-13", "2026-12-16"), true);
assert.equal(occursOn(daily, "2026-12-13", "2026-12-21"), false, "not after until");

const weekly = sanitizeRepeat({ kind: "WEEKLY" });
assert.equal(occursOn(weekly, "2026-12-13", "2026-12-20"), true);
assert.equal(occursOn(weekly, "2026-12-13", "2026-12-21"), false);

const weekdays = sanitizeRepeat({ kind: "WEEKDAYS", weekdays: [4, 0, 0, 9, "1"] });
assert.deepEqual(weekdays.weekdays, [0, 4]);
assert.equal(occursOn(weekdays, "2026-12-13", "2026-12-17"), true, "Thursday");
assert.equal(occursOn(weekdays, "2026-12-13", "2026-12-15"), false, "Tuesday");
assert.equal(sanitizeRepeat({ kind: "WEEKDAYS", weekdays: [] }).kind, "ONCE", "no days → one-time");

const dates = sanitizeRepeat({ kind: "DATES", dates: ["2026-12-20", "2026-02-30", "2026-12-14", "2026-12-14"], until: "2026-12-15" });
assert.deepEqual(dates, { kind: "DATES", weekdays: [], dates: ["2026-12-14", "2026-12-20"], until: null });
assert.equal(occursOn(dates, "2026-12-13", "2026-12-20"), true);
assert.equal(occursOn(dates, "2026-12-13", "2026-12-13"), false, "only the chosen dates");
assert.equal(sanitizeRepeat({ kind: "MONTHLY" }).kind, "ONCE");

// Done is per day: yesterday done, today open again.
const done = sanitizeOccurrenceDone({ "2026-12-12": { at: "x", byUserId: "u" }, junk: true, "2026-12-13": null });
assert.deepEqual(Object.keys(done), ["2026-12-12"]);
assert.equal(isDoneOn(done, "2026-12-12"), true);
assert.equal(isDoneOn(done, "2026-12-13"), false);

assert.deepEqual(sanitizeClientTypes(["BOOKKEEPING", "X", "SYSTEMS", "SYSTEMS"]), ["SYSTEMS", "BOOKKEEPING"]);
assert.deepEqual(sanitizeClientTypes("SYSTEMS"), []);

console.log("task recurrence: ok");

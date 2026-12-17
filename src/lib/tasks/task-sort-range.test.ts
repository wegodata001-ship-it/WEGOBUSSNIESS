import assert from "node:assert/strict";
import { taskMatchesDateFilters } from "@/lib/admin/task-date-filter";
import {
  activePreset,
  presetRange,
  readDateRange,
  readDateSort,
  sortTasksByDate,
  taskInDateRange,
  taskSortKey,
} from "@/lib/tasks/task-sort-range";
import type { TaskRepeat } from "@/lib/tasks/recurrence";
import type { OccurrenceTime } from "@/lib/tasks/task-schedule";

const TODAY = "2026-12-17"; // Thursday

type T = {
  id: string;
  scheduledDate?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  startTime?: string | null;
  repeat?: TaskRepeat;
  occurrenceTimes?: Record<string, OccurrenceTime>;
};
const rule = (partial: Partial<TaskRepeat>): TaskRepeat => ({ kind: "DAILY", weekdays: [], dates: [], until: null, ...partial });
const ids = (list: Array<{ id?: string }>) => list.map((row) => row.id);

// ── Sort URL value ──
assert.equal(readDateSort(null), "desc");
assert.equal(readDateSort("asc"), "asc");
assert.equal(readDateSort("garbage"), "desc");

// ── Sort keys ──
assert.deepEqual(taskSortKey({ scheduledDate: "2026-12-01", startTime: "09:00" }, TODAY), { date: "2026-12-01", time: "09:00" });
assert.deepEqual(taskSortKey({ dueDate: "2026-12-05" }, TODAY), { date: "2026-12-05", time: null });
assert.equal(taskSortKey({}, TODAY), null);
// Daily, started in the past → today.
assert.deepEqual(taskSortKey({ scheduledDate: "2026-12-01", startTime: "08:00", repeat: rule({}) }, TODAY), { date: TODAY, time: "08:00" });
// Daily, starts in the future → its first day.
assert.equal(taskSortKey({ scheduledDate: "2026-12-25", repeat: rule({}) }, TODAY)?.date, "2026-12-25");
// Weekly on Sunday (started Sun 2026-12-06) → next Sunday 2026-12-20.
assert.equal(taskSortKey({ scheduledDate: "2026-12-06", repeat: rule({ kind: "WEEKLY" }) }, TODAY)?.date, "2026-12-20");
// Weekdays Mon+Wed → next is Mon 2026-12-21.
assert.equal(taskSortKey({ scheduledDate: "2026-12-01", repeat: rule({ kind: "WEEKDAYS", weekdays: [1, 3] }) }, TODAY)?.date, "2026-12-21");
// Specific dates → the coming one.
assert.equal(taskSortKey({ repeat: rule({ kind: "DATES", dates: ["2026-12-02", "2026-12-19", "2027-01-05"] }) }, TODAY)?.date, "2026-12-19");
// Series that ended → its last day.
assert.equal(taskSortKey({ scheduledDate: "2026-11-01", repeat: rule({ until: "2026-11-30" }) }, TODAY)?.date, "2026-11-30");
assert.equal(taskSortKey({ repeat: rule({ kind: "DATES", dates: ["2026-11-02", "2026-11-09"] }) }, TODAY)?.date, "2026-11-09");
// The day's own hours ("רק להיום") count for the time.
assert.deepEqual(
  taskSortKey({ scheduledDate: "2026-12-01", startTime: "08:00", repeat: rule({}), occurrenceTimes: { [TODAY]: { startTime: "06:30", endTime: "07:00", at: "", byUserId: "" } } }, TODAY),
  { date: TODAY, time: "06:30" },
);

// ── Sorting ──
const rows: T[] = [
  { id: "no-date" },
  { id: "dec01", scheduledDate: "2026-12-01", startTime: "10:00" },
  { id: "dec20-late", scheduledDate: "2026-12-20", startTime: "14:00" },
  { id: "dec20-early", scheduledDate: "2026-12-20", startTime: "08:30" },
  { id: "dec20-notime", scheduledDate: "2026-12-20" },
  { id: "daily", scheduledDate: "2026-11-01", startTime: "09:00", repeat: rule({}) }, // → today 09:00
  { id: "no-date-2", dueDate: null },
  { id: "nov15", dueDate: "2026-11-15" },
];
// Default: new → old; same day by start time; no date at the end.
assert.deepEqual(ids(sortTasksByDate(rows, "desc", TODAY)), [
  "dec20-early", "dec20-late", "dec20-notime", "daily", "dec01", "nov15", "no-date", "no-date-2",
]);
// Old → new: no date still at the end; same day still by start time.
assert.deepEqual(ids(sortTasksByDate(rows, "asc", TODAY)), [
  "nov15", "dec01", "daily", "dec20-early", "dec20-late", "dec20-notime", "no-date", "no-date-2",
]);
// Does not change the input.
assert.equal(rows[0]!.id, "no-date");

// ── Range state ──
assert.deepEqual(readDateRange("", ""), { from: "", to: "", invalid: false, active: false });
assert.deepEqual(readDateRange("2026-12-10", ""), { from: "2026-12-10", to: "", invalid: false, active: true });
assert.deepEqual(readDateRange("2026-12-10", "2026-12-01"), { from: "2026-12-10", to: "2026-12-01", invalid: true, active: false });
assert.equal(readDateRange("bad", "2026-12-01").from, "");

// ── Range on one-time tasks ──
const dec10 = { scheduledDate: "2026-12-10" };
assert.equal(taskInDateRange(dec10, "2026-12-10", ""), true); // only "from" → that day onward
assert.equal(taskInDateRange(dec10, "2026-12-01", ""), true);
assert.equal(taskInDateRange(dec10, "2026-12-11", ""), false);
assert.equal(taskInDateRange(dec10, "", "2026-12-10"), true); // only "to" → up to, inclusive
assert.equal(taskInDateRange(dec10, "", "2026-12-09"), false);
assert.equal(taskInDateRange(dec10, "2026-12-01", "2026-12-31"), true);
assert.equal(taskInDateRange(dec10, "2026-12-11", "2026-12-31"), false);
// "to" before "from" → not filtered at all.
assert.equal(taskInDateRange(dec10, "2026-12-20", "2026-12-01"), true);
assert.equal(taskInDateRange({}, "2026-12-20", "2026-12-01"), true);
// No date → out whenever a range is set; in when none.
assert.equal(taskInDateRange({}, "2026-12-01", ""), false);
assert.equal(taskInDateRange({}, "", "2026-12-31"), false);
assert.equal(taskInDateRange({}, "", ""), true);

// ── Range on repeating tasks: in when one of its days falls inside ──
const daily = { scheduledDate: "2026-12-01", repeat: rule({ until: "2026-12-31" }) };
assert.equal(taskInDateRange(daily, "2026-11-01", "2026-11-30"), false);
assert.equal(taskInDateRange(daily, "2026-11-25", "2026-12-01"), true);
assert.equal(taskInDateRange(daily, "2027-01-01", ""), false); // ended
assert.equal(taskInDateRange(daily, "", "2026-11-30"), false); // not started yet
assert.equal(taskInDateRange(daily, "", "2026-12-05"), true);
const openDaily = { scheduledDate: "2026-12-01", repeat: rule({}) };
assert.equal(taskInDateRange(openDaily, "2030-05-01", ""), true); // no end → always comes up again
const sundays = { scheduledDate: "2026-12-06", repeat: rule({ kind: "WEEKLY" }) };
assert.equal(taskInDateRange(sundays, "2026-12-14", "2026-12-19"), false); // Mon–Sat: no Sunday inside
assert.equal(taskInDateRange(sundays, "2026-12-14", "2026-12-20"), true);
assert.equal(taskInDateRange(sundays, "2026-12-07", "2026-12-07"), false);
const monWed = { scheduledDate: "2026-12-01", repeat: rule({ kind: "WEEKDAYS", weekdays: [1, 3] }) };
assert.equal(taskInDateRange(monWed, TODAY, TODAY), false); // Thursday
assert.equal(taskInDateRange(monWed, "2026-12-16", "2026-12-16"), true); // Wednesday
const dates = { repeat: rule({ kind: "DATES", dates: ["2026-12-02", "2026-12-19"] }) };
assert.equal(taskInDateRange(dates, "2026-12-03", "2026-12-18"), false);
assert.equal(taskInDateRange(dates, "2026-12-03", "2026-12-19"), true);
assert.equal(taskInDateRange(dates, "", "2026-12-01"), false);

// ── Quick ranges ──
assert.deepEqual(presetRange("today", TODAY), { from: TODAY, to: TODAY });
assert.deepEqual(presetRange("week", TODAY), { from: "2026-12-13", to: "2026-12-19" });
assert.deepEqual(presetRange("month", TODAY), { from: "2026-12-01", to: "2026-12-31" });
assert.deepEqual(presetRange("prevMonth", TODAY), { from: "2026-11-01", to: "2026-11-30" });
assert.deepEqual(presetRange("prevMonth", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" });
assert.deepEqual(presetRange("month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
assert.equal(activePreset("2026-12-13", "2026-12-19", TODAY), "week");
assert.equal(activePreset("2026-12-13", "2026-12-18", TODAY), null);

// ── The page's filter (with the month field) ──
assert.equal(taskMatchesDateFilters({ scheduledDate: null, startDate: null, dueDate: "2026-12-10" }, { dateFrom: "2026-12-05" }), true);
assert.equal(taskMatchesDateFilters({ scheduledDate: null, startDate: null, dueDate: "2026-12-10" }, { dateTo: "2026-12-05" }), false);
assert.equal(taskMatchesDateFilters({ scheduledDate: "2026-11-01", startDate: null, dueDate: null, repeat: rule({}) }, { monthYear: "2026-12" }), true);
assert.equal(taskMatchesDateFilters({ scheduledDate: "2026-11-01", startDate: null, dueDate: null, repeat: rule({ until: "2026-11-20" }) }, { monthYear: "2026-12" }), false);

console.log("TASK_SORT_RANGE_TEST_PASS");

import assert from "node:assert/strict";
import { taskMatchesDateFilters, taskWorkDateLabel, yearMonthOf } from "@/lib/admin/task-date-filter";

assert.equal(yearMonthOf("2026-11-15"), "2026-11");
assert.equal(yearMonthOf(null), null);

const task = { scheduledDate: "2026-11-15", startDate: null, dueDate: "2026-12-01" };
assert.equal(taskWorkDateLabel(task), "15/11/2026");

// Exact date
assert.equal(taskMatchesDateFilters(task, { dateFrom: "2026-11-15" }), true);
assert.equal(taskMatchesDateFilters(task, { dateFrom: "2026-11-16" }), false);

// Range
assert.equal(taskMatchesDateFilters(task, { dateFrom: "2026-11-01", dateTo: "2026-11-30" }), true);
assert.equal(taskMatchesDateFilters(task, { dateFrom: "2026-12-01", dateTo: "2026-12-31" }), false);

// Month
assert.equal(taskMatchesDateFilters(task, { monthYear: "2026-11" }), true);
assert.equal(taskMatchesDateFilters(task, { monthYear: "2026-12" }), false);

// Combined month + date
assert.equal(taskMatchesDateFilters(task, { monthYear: "2026-11", dateFrom: "2026-11-15" }), true);
assert.equal(taskMatchesDateFilters(task, { monthYear: "2026-11", dateFrom: "2026-11-01", dateTo: "2026-11-10" }), false);

// No work date → excluded when any date filter active
assert.equal(taskMatchesDateFilters({ scheduledDate: null, startDate: null, dueDate: null }, { monthYear: "2026-11" }), false);
assert.equal(taskMatchesDateFilters({ scheduledDate: null, startDate: null, dueDate: null }, {}), true);

console.log("TASK_DATE_FILTER_TEST_PASS");

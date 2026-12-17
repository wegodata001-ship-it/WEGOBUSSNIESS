import assert from "node:assert/strict";
import { formatRangeLabel, monthRange, previousMonthRange, rangeSummary } from "@/lib/attendance/range-summary";
import { emptyEntry } from "@/lib/work-log/rules";
import type { WorkSession } from "@/types/work-hours";
import type { WorkLogEntry } from "@/types/work-log";

const base: WorkSession = {
  id: "s", businessId: "b", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-11-03",
  startTime: "08:00", endTime: "12:00", startedAt: null, endedAt: null, durationMinutes: 240, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const row = (id: string, minutes: number): WorkLogEntry => ({ ...emptyEntry(id), clientName: "לקוח", description: "x", minutes });

const sessions: WorkSession[] = [
  // November, e1: two shifts on the same day = one work day.
  { ...base, id: "a" },
  { ...base, id: "b", startTime: "13:00", endTime: "15:00", durationMinutes: 120 },
  // An approved "completed manually" shift counts as a work day.
  { ...base, id: "m", date: "2026-11-10", durationMinutes: 300, source: "MANUAL_REQUEST", requestId: "r1" },
  // A task-timer session is not attendance.
  { ...base, id: "t", date: "2026-11-11", kind: "TASK", taskId: "task1", durationMinutes: 60 },
  // December (outside a November range).
  { ...base, id: "d", date: "2026-12-02", durationMinutes: 480 },
  // Another employee in November.
  { ...base, id: "o", employeeId: "e2", date: "2026-11-03", durationMinutes: 420 },
];
const logs = [
  { employeeId: "e1", date: "2026-11-03", entries: [row("r1aaa", 200)] },
  // Logged without any clock-in.
  { employeeId: "e1", date: "2026-11-12", entries: [row("r2aaa", 90)] },
  { employeeId: "e1", date: "2026-12-05", entries: [row("r3aaa", 60)] },
  { employeeId: "e2", date: "2026-11-20", entries: [row("r4aaa", 30)] },
];

// One employee, November: counted from the chosen range, not from the 1st of the current month.
const nov = rangeSummary({ sessions, logs, from: "2026-11-01", to: "2026-11-30", employeeId: "e1" });
assert.equal(nov.workDays, 2, "3/11 (two shifts) + 10/11 (manual)");
assert.equal(nov.minutes, 240 + 120 + 300);
assert.equal(nov.avgMinutes, 330);
assert.equal(nov.noClockInDays, 1, "12/11 has a log but no shift");
assert.equal(nov.employees, 1);

// Same employee, December range: different numbers.
const dec = rangeSummary({ sessions, logs, from: "2026-12-01", to: "2026-12-16", employeeId: "e1" });
assert.deepEqual(dec, { minutes: 480, workDays: 1, taskDays: 0, avgMinutes: 480, noClockInDays: 1, employees: 1 });

// A one-day range.
assert.equal(rangeSummary({ sessions, logs, from: "2026-11-10", to: "2026-11-10", employeeId: "e1" }).workDays, 1);
assert.equal(rangeSummary({ sessions, logs, from: "2026-11-11", to: "2026-11-11", employeeId: "e1" }).workDays, 0, "task timer only");

// Whole team, November: work days per employee and day.
const team = rangeSummary({ sessions, logs, from: "2026-11-01", to: "2026-11-30" });
assert.equal(team.workDays, 3);
assert.equal(team.minutes, 660 + 420);
assert.equal(team.noClockInDays, 2);
assert.equal(team.employees, 2);

// Nothing in range: zeros, no division by zero.
assert.deepEqual(rangeSummary({ sessions, logs: [], from: "2026-10-01", to: "2026-10-31", employeeId: "e1" }), { minutes: 0, workDays: 0, taskDays: 0, avgMinutes: 0, noClockInDays: 0, employees: 0 });

// Ranges.
assert.deepEqual(previousMonthRange("2026-12-16"), { from: "2026-11-01", to: "2026-11-30" });
assert.deepEqual(previousMonthRange("2027-01-05"), { from: "2026-12-01", to: "2026-12-31" });
assert.deepEqual(previousMonthRange("2028-03-01"), { from: "2028-02-01", to: "2028-02-29" }, "leap year");
assert.deepEqual(monthRange("2026-12", "2026-12-16"), { from: "2026-12-01", to: "2026-12-16" }, "current month ends today");
assert.deepEqual(monthRange("2026-02", "2026-12-16"), { from: "2026-02-01", to: "2026-02-28" });
assert.equal(formatRangeLabel("2026-11-01", "2026-11-30"), "01/11–30/11/2026");
assert.equal(formatRangeLabel("2026-12-16", "2026-12-16"), "16/12/2026");
assert.equal(formatRangeLabel("2026-12-20", "2027-01-05"), "20/12/2026–05/01/2027");

console.log("ATTENDANCE_RANGE_SUMMARY_TESTS_PASS");

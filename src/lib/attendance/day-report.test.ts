import assert from "node:assert/strict";
import { buildDayRows, periodTotals, requestPrefill } from "@/lib/attendance/day-report";
import { buildGapRows } from "@/lib/attendance/gap-report";
import { emptyEntry } from "@/lib/work-log/rules";
import { workTeamRows } from "@/lib/work-log/team";
import type { WorkSession } from "@/types/work-hours";
import type { WorkLogEntry } from "@/types/work-log";

const base: WorkSession = {
  id: "s", businessId: "b", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-12-14",
  startTime: "08:00", endTime: "12:00", startedAt: null, endedAt: null, durationMinutes: 240, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const row = (id: string, patch: Partial<WorkLogEntry>): WorkLogEntry => ({ ...emptyEntry(id), clientName: "לקוח", description: "x", ...patch });

const sessions: WorkSession[] = [
  { ...base, id: "a" },
  { ...base, id: "b", startTime: "13:00", endTime: "15:00", durationMinutes: 120, workplace: "HOME" },
  { ...base, id: "t", kind: "TASK", taskId: "task1", durationMinutes: 60 },
  { ...base, id: "m", date: "2026-12-12", startTime: "09:00", endTime: "10:00", durationMinutes: 60, source: "MANUAL_REQUEST", requestId: "r1" },
  { ...base, id: "x", date: "2026-12-01" },
];
const logs = [
  { employeeId: "e1", date: "2026-12-14", entries: [row("r1aaa", { minutes: 300, projectId: "p1", startTime: "08:00", endTime: "13:00", timeMode: "RANGE" }), row("r2aaa", { minutes: 30 })] },
  // Work logged without any clock-in.
  { employeeId: "e1", date: "2026-12-13", entries: [row("r3aaa", { minutes: 90, startTime: "10:00", endTime: "11:30", timeMode: "RANGE" }), emptyEntry("blank1")] },
  // Only blank rows: no day.
  { employeeId: "e1", date: "2026-12-11", entries: [emptyEntry("blank2")] },
];

const rows = buildDayRows({ sessions, logs, from: "2026-12-10", to: "2026-12-15" });
assert.deepEqual(rows.map((item) => item.date), ["2026-12-14", "2026-12-13", "2026-12-12"], "one row per day, newest first; out-of-range and blank-only days left out");

const day14 = rows[0];
assert.equal(day14.shifts.length, 2, "two shifts on one row (task timer is not attendance)");
assert.equal(day14.attendanceMinutes, 360);
assert.equal(day14.reportedMinutes, 330);
assert.deepEqual(day14.gap, { gap: 30, flagged: false }, "30 minutes is still green");
assert.equal(day14.noClockIn, false);
assert.deepEqual(day14.places.map((place) => place.workplace), ["OFFICE", "HOME"]);

const day13 = rows[1];
assert.equal(day13.noClockIn, true, "logged without clocking in");
assert.equal(day13.attendanceMinutes, 0);
assert.equal(day13.reportedMinutes, 90);
assert.equal(day13.entries.length, 1, "blank rows are not shown");
assert.deepEqual(day13.gap, { gap: -90, flagged: true });
assert.deepEqual(requestPrefill(day13), { date: "2026-12-13", startTime: "10:00", endTime: "11:30" });

assert.equal(rows[2].manual, true, "an approved request shift is marked");
assert.equal(rows[2].shifts[0].manual, true);

// Open shift counts until now.
const now = new Date("2026-12-15T10:00:00Z").getTime();
const open = buildDayRows({
  sessions: [{ ...base, id: "o", date: "2026-12-15", status: "OPEN", endTime: null, durationMinutes: null, startedAt: new Date("2026-12-15T08:00:00Z") }],
  logs: [],
  from: "2026-12-15",
  to: "2026-12-15",
  now,
});
assert.equal(open[0].open, true);
assert.equal(open[0].attendanceMinutes, 120);
assert.deepEqual(periodTotals(open), { attendance: 120, reported: 0, open: true });
assert.deepEqual(periodTotals(rows), { attendance: 420, reported: 420, open: false });

// Project filter: only that project's rows, no gap.
const byProject = buildDayRows({ sessions, logs, from: "2026-12-10", to: "2026-12-15", projectId: "p1" });
assert.deepEqual(byProject.map((item) => [item.date, item.reportedMinutes, item.gap]), [["2026-12-14", 300, null]]);

// Employee filter.
assert.equal(buildDayRows({ sessions, logs, from: "2026-12-10", to: "2026-12-15", employeeId: "e2" }).length, 0);

// ---------------------------------------------------------------- manager views show "work without clock-in"
const gapRows = buildGapRows({
  logs: [{ employeeId: "e1", date: "2026-12-13", totalMinutes: 90 }, { employeeId: "e1", date: "2026-12-14", totalMinutes: 330 }],
  attendance: { "e1_2026-12-14": { minutes: 360, open: false } },
  sessions,
});
assert.equal(gapRows.find((item) => item.date === "2026-12-13")?.noClockIn, true);
assert.equal(gapRows.find((item) => item.date === "2026-12-14")?.noClockIn, false);
assert.equal(buildGapRows({ logs: [], attendance: { "e1_2026-12-12": { minutes: 60, open: false } }, sessions }).find((item) => item.date === "2026-12-12")?.manual, true);

const team = workTeamRows({
  logs: [
    { log: { employeeId: "e1", date: "2026-12-13" }, entries: [row("r3aaa", { minutes: 90 })] },
    { log: { employeeId: "e1", date: "2026-12-14" }, entries: [row("r4aaa", { minutes: 60 })] },
  ],
  attendance: { "e1_2026-12-14": { minutes: 360, open: false, workplace: null, workplaceClientName: null } },
  from: "2026-12-13",
  to: "2026-12-14",
});
assert.deepEqual(team[0].noClockInDates, ["2026-12-13"]);

console.log("attendance day report: ok");

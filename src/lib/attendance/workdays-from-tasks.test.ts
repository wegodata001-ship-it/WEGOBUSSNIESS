import assert from "node:assert/strict";
import type { ServerActor } from "@/lib/auth/server-actor";
import {
  canSetClockStart,
  clockStartFor,
  firstShiftByEmployee,
  NO_SHIFTS_YET,
  readClockStartInput,
  sanitizeClockStart,
  sanitizeClockStarts,
  type ClockStarts,
} from "@/lib/attendance/clock-start";
import { setClockStart } from "@/lib/attendance/clock-start-server";
import { buildDayRows } from "@/lib/attendance/day-report";
import { buildGapRows } from "@/lib/attendance/gap-report";
import { rangeSummary } from "@/lib/attendance/range-summary";
import { isBeforeClockStart, mergeIntervals, taskDayHours, taskSlotsInRange, type TaskForSlots } from "@/lib/attendance/task-days";
import { emptyEntry } from "@/lib/work-log/rules";
import { workTeamRows } from "@/lib/work-log/team";
import type { WorkSession } from "@/types/work-hours";

/**
 * Work days "by the tasks" before the attendance clock start: computed when read, never stored.
 * Runs without Firestore (permission/input checks happen before any read or write).
 */
const CLOCK_START = "2026-12-15";
/** The fixtures below use one date for e1: given as the override. */
const STARTS: ClockStarts = { override: CLOCK_START, byEmployee: {} };

const task = (partial: Partial<TaskForSlots> & { id: string }): TaskForSlots => ({
  title: partial.id, status: "TODO", deletedAt: null, startTime: "09:00", endTime: "11:00", scheduledDate: "2026-12-10",
  assigneeId: "e1", collaboratorIds: [], assigneeEmployeeIds: [], participantIds: [], repeat: null, ...partial,
});

const base: WorkSession = {
  id: "s", businessId: "b", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-12-10",
  startTime: "08:00", endTime: "12:00", startedAt: null, endedAt: null, durationMinutes: 240, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const logRow = (id: string, startTime: string | null, endTime: string | null, minutes: number, timeMode: "RANGE" | "DURATION" = "RANGE") =>
  ({ ...emptyEntry(id), clientName: "לקוח", description: "עבודה", minutes, startTime, endTime, timeMode });

async function main() {
  // ── Clock start: the setting, or the first shift by default ──
  // ── Per employee: own first shift; the override applies to everyone; no shifts = all by the tasks ──
  const own: ClockStarts = { override: null, byEmployee: { e1: "2026-11-24", e2: "2026-12-13" } };
  assert.equal(clockStartFor(own, "e1"), "2026-11-24");
  assert.equal(clockStartFor(own, "e2"), "2026-12-13");
  assert.equal(clockStartFor(own, "e3"), NO_SHIFTS_YET, "no shifts at all");
  assert.equal(clockStartFor({ ...own, override: "2026-12-15" }, "e1"), "2026-12-15", "override wins");
  assert.equal(clockStartFor({ ...own, override: "2026-12-15" }, "e3"), "2026-12-15");
  assert.equal(clockStartFor(null, "e1"), null, "not loaded: nothing by the tasks");
  assert.deepEqual(
    firstShiftByEmployee([{ employeeId: "e1", date: "2026-12-02" }, { employeeId: "e1", date: "2026-11-24" }, { employeeId: "e2", date: "bad" }]),
    { e1: "2026-11-24" },
  );
  assert.deepEqual(sanitizeClockStarts({ override: "x", byEmployee: { e1: "2026-11-24", e2: 5 } }), { override: null, byEmployee: { e1: "2026-11-24" } });
  assert.equal(sanitizeClockStart("2026-02-30"), null, "not a real day");
  assert.equal(readClockStartInput(""), null, "empty = back to the default");
  assert.equal(readClockStartInput("2026-13-01"), undefined, "invalid");
  assert.equal(isBeforeClockStart("2026-12-14", CLOCK_START), true);
  assert.equal(isBeforeClockStart("2026-12-15", CLOCK_START), false, "the day itself is on the clock");
  assert.equal(isBeforeClockStart("2026-12-01", null), false, "no clock start: nothing by the tasks");

  // ── Overlapping times are joined (no double counting), gaps are not filled ──
  assert.deepEqual(mergeIntervals([[600, 720], [540, 660], [800, 860], [860, 900]]), [[540, 720], [800, 900]]);
  assert.deepEqual(
    taskDayHours({ slots: [{ startTime: "09:00", endTime: "11:00" }, { startTime: "10:00", endTime: "12:00" }], entries: [logRow("r1", "11:30", "13:00", 90)] }),
    { minutes: 240, startTime: "09:00", endTime: "13:00" },
    "09–13 joined",
  );
  assert.equal(
    taskDayHours({ slots: [{ startTime: "09:00", endTime: "10:00" }, { startTime: "14:00", endTime: "15:00" }], entries: [] }).minutes,
    120,
    "not first-to-last (would be 6h)",
  );
  assert.equal(taskDayHours({ slots: [], entries: [logRow("r2", "08:00", null, 45, "DURATION")] }).minutes, 45, "start + typed duration");
  assert.equal(taskDayHours({ slots: [], entries: [logRow("r3", null, null, 50, "DURATION")] }).minutes, 50, "duration only, nothing else on the clock");
  assert.equal(
    taskDayHours({ slots: [{ startTime: "09:00", endTime: "10:00" }], entries: [logRow("r4", null, null, 50, "DURATION")] }).minutes,
    60,
    "a loose duration is not added to timed work (might repeat it)",
  );

  // ── A task without participants counts for its creator; with doers, the creator doesn't count ──
  const creatorTasks: TaskForSlots[] = [
    task({ id: "solo", assigneeId: null, createdByEmployeeId: "e7", scheduledDate: "2026-12-11" }),
    task({ id: "given", assigneeId: "e1", createdByEmployeeId: "e7", scheduledDate: "2026-12-11" }),
  ];
  const creatorSlots = taskSlotsInRange(creatorTasks, { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(creatorSlots.map((slot) => `${slot.taskId}:${slot.employeeId}`).sort(), ["given:e1", "solo:e7"]);

  // ── Days before the clock start ──
  const tasks: TaskForSlots[] = [
    task({ id: "a", scheduledDate: "2026-12-10", startTime: "09:00", endTime: "11:00" }),
    task({ id: "b", scheduledDate: "2026-12-10", startTime: "10:00", endTime: "12:30" }),
    task({ id: "done", status: "DONE", scheduledDate: "2026-12-11", startTime: "08:00", endTime: "09:00" }),
    task({ id: "cancelled", status: "CANCELLED", scheduledDate: "2026-12-11", startTime: "13:00", endTime: "18:00" }),
    // A day that also has a real shift, and one with an approved ("completed manually") shift.
    task({ id: "c", scheduledDate: "2026-12-12", startTime: "13:00", endTime: "17:00" }),
    task({ id: "m", scheduledDate: "2026-12-13", startTime: "07:00", endTime: "15:00" }),
    // After the clock start: stays "work without clock-in".
    task({ id: "late", scheduledDate: "2026-12-16", startTime: "09:00", endTime: "12:00" }),
  ];
  const slots = taskSlotsInRange(tasks, { from: "2026-12-01", to: "2026-12-31" });
  const sessions: WorkSession[] = [
    { ...base, id: "real", date: "2026-12-12", startTime: "08:00", endTime: "12:00", durationMinutes: 240 },
    { ...base, id: "manual", date: "2026-12-13", startTime: "08:00", endTime: "10:00", durationMinutes: 120, source: "MANUAL_REQUEST" },
  ];
  const logs = [
    { employeeId: "e1", date: "2026-12-10", entries: [logRow("x1", "12:00", "13:00", 60)] },
    { employeeId: "e1", date: "2026-12-14", entries: [logRow("x2", "16:00", "17:30", 90)] },
  ];
  const rows = buildDayRows({ sessions, logs, taskSlots: slots, from: "2026-12-01", to: "2026-12-31", employeeId: "e1", clockStarts: STARTS, now: 0 });
  const day = (date: string) => rows.find((row) => row.date === date)!;

  // Counted by the tasks: union 09:00–13:00 (task a, task b, log row) = 4h, not 2+2.5+1.
  assert.equal(day("2026-12-10").fromTasks, true);
  assert.equal(day("2026-12-10").source, "TASKS");
  assert.equal(day("2026-12-10").attendanceMinutes, 240);
  assert.equal(day("2026-12-10").noClockIn, false, "not 'work without clock-in'");
  assert.equal(day("2026-12-10").gap, null);
  assert.deepEqual([day("2026-12-10").taskDayStart, day("2026-12-10").taskDayEnd], ["09:00", "13:00"]);
  assert.equal(day("2026-12-11").attendanceMinutes, 60, "done task counts, cancelled doesn't");
  assert.equal(day("2026-12-14").attendanceMinutes, 90, "log rows alone count");
  // A shift decides the day — never counted twice.
  assert.equal(day("2026-12-12").fromTasks, false);
  assert.equal(day("2026-12-12").source, "CLOCK");
  assert.equal(day("2026-12-12").attendanceMinutes, 240, "shift hours only");
  assert.equal(day("2026-12-13").source, "MANUAL");
  assert.equal(day("2026-12-13").attendanceMinutes, 120);
  // From the clock start on: nothing from the tasks.
  assert.equal(day("2026-12-16").fromTasks, false);
  assert.equal(day("2026-12-16").noClockIn, true);
  assert.equal(day("2026-12-16").source, null);
  assert.equal(day("2026-12-16").attendanceMinutes, 0);

  // Cards: 3 task days + 2 shift days; hours 4h + 1h + 1.5h + 4h + 2h.
  const summary = rangeSummary({ sessions, logs, taskSlots: slots, from: "2026-12-01", to: "2026-12-31", employeeId: "e1", clockStarts: STARTS, now: 0 });
  assert.deepEqual(
    { workDays: summary.workDays, taskDays: summary.taskDays, minutes: summary.minutes, noClockInDays: summary.noClockInDays },
    { workDays: 5, taskDays: 3, minutes: 240 + 60 + 90 + 240 + 120, noClockInDays: 1 },
  );
  // Without a clock start everything is as before.
  const before = rangeSummary({ sessions, logs, taskSlots: slots, from: "2026-12-01", to: "2026-12-31", employeeId: "e1", now: 0 });
  assert.deepEqual({ workDays: before.workDays, taskDays: before.taskDays, noClockInDays: before.noClockInDays }, { workDays: 2, taskDays: 0, noClockInDays: 4 });

  // "Complete attendance from tasks" offers only days from the clock start on.
  assert.deepEqual(rows.filter((row) => row.noClockIn).map((row) => row.date), ["2026-12-16"]);

  // Gap report and team table: not "without clock-in", no flag.
  const gap = buildGapRows({
    logs: logs.map((log) => ({ employeeId: log.employeeId, date: log.date, totalMinutes: 60 })),
    attendance: { "e1_2026-12-12": { minutes: 240, open: false } },
    sessions,
    taskSlots: slots,
    clockStarts: STARTS,
  });
  const gapDay = (date: string) => gap.find((row) => row.date === date)!;
  assert.equal(gapDay("2026-12-10").fromTasks, true);
  assert.equal(gapDay("2026-12-10").noClockIn, false);
  assert.equal(gapDay("2026-12-10").flagged, false);
  assert.equal(gapDay("2026-12-16").noClockIn, true);
  const team = workTeamRows({
    logs: logs.map((log) => ({ log, entries: log.entries })),
    attendance: {
      "e1_2026-12-12": { minutes: 240, open: false, workplace: "OFFICE", workplaceClientName: null },
      "e1_2026-12-13": { minutes: 120, open: false, workplace: "OFFICE", workplaceClientName: null },
    },
    from: "2026-12-01",
    to: "2026-12-31",
    taskSlots: slots,
    clockStarts: STARTS,
  })[0]!;
  assert.deepEqual(team.noClockInDates, ["2026-12-16"]);
  assert.deepEqual(team.taskDayDates, ["2026-12-10", "2026-12-11", "2026-12-14"]);
  assert.equal(team.attendance, 240 + 120 + 240 + 60 + 90, "shifts + task days' hours");

  // ── Two employees, different first shifts: each counted by their own ──
  const twoTasks: TaskForSlots[] = [
    task({ id: "d1", assigneeId: "e1", scheduledDate: "2026-12-05", startTime: "09:00", endTime: "12:00" }),
    task({ id: "d2", assigneeId: "e2", scheduledDate: "2026-12-05", startTime: "09:00", endTime: "12:00" }),
    task({ id: "d3", assigneeId: "e1", scheduledDate: "2026-12-10", startTime: "09:00", endTime: "12:00" }),
    task({ id: "d4", assigneeId: "e2", scheduledDate: "2026-12-10", startTime: "09:00", endTime: "12:00" }),
    task({ id: "d5", assigneeId: "e3", scheduledDate: "2026-12-16", startTime: "09:00", endTime: "11:00" }),
  ];
  const twoSlots = taskSlotsInRange(twoTasks, { from: "2026-12-01", to: "2026-12-31" });
  const twoSessions: WorkSession[] = [
    { ...base, id: "f1", employeeId: "e1", date: "2026-11-24" },
    { ...base, id: "f2", employeeId: "e2", date: "2026-12-13" },
  ];
  const perEmployee: ClockStarts = { override: null, byEmployee: firstShiftByEmployee(twoSessions) };
  const twoRows = buildDayRows({ sessions: twoSessions, logs: [], taskSlots: twoSlots, from: "2026-12-01", to: "2026-12-31", clockStarts: perEmployee, now: 0 });
  const twoDay = (employeeId: string, date: string) => twoRows.find((row) => row.employeeId === employeeId && row.date === date)!;
  // e1 has clocked in since 24/11: 05/12 and 10/12 are "work without clock-in".
  assert.equal(twoDay("e1", "2026-12-05").fromTasks, false);
  assert.equal(twoDay("e1", "2026-12-05").noClockIn, true);
  assert.equal(twoDay("e1", "2026-12-10").noClockIn, true);
  // e2 only from 13/12: both days count by the tasks.
  assert.equal(twoDay("e2", "2026-12-05").fromTasks, true);
  assert.equal(twoDay("e2", "2026-12-10").fromTasks, true);
  assert.equal(twoDay("e2", "2026-12-10").attendanceMinutes, 180);
  // e3 never clocked in: every day by the tasks.
  assert.equal(twoDay("e3", "2026-12-16").fromTasks, true);
  assert.equal(twoDay("e3", "2026-12-16").noClockIn, false);
  // The override applies to both (and to e3).
  const overridden = buildDayRows({ sessions: twoSessions, logs: [], taskSlots: twoSlots, from: "2026-12-01", to: "2026-12-31", clockStarts: { ...perEmployee, override: "2026-12-08" }, now: 0 });
  const overDay = (employeeId: string, date: string) => overridden.find((row) => row.employeeId === employeeId && row.date === date)!;
  assert.equal(overDay("e1", "2026-12-05").fromTasks, true, "override moves e1's start later");
  assert.equal(overDay("e2", "2026-12-05").fromTasks, true);
  assert.equal(overDay("e1", "2026-12-10").noClockIn, true, "after the override: on the clock");
  assert.equal(overDay("e2", "2026-12-10").noClockIn, true, "override moves e2's start earlier");
  assert.equal(overDay("e3", "2026-12-16").noClockIn, true);
  // Team table and gap report follow the same per-employee starts.
  const twoTeam = workTeamRows({ logs: [], attendance: {}, from: "2026-12-01", to: "2026-12-31", taskSlots: twoSlots, clockStarts: perEmployee });
  assert.deepEqual(twoTeam.find((row) => row.employeeId === "e1")?.noClockInDates, ["2026-12-05", "2026-12-10"]);
  assert.deepEqual(twoTeam.find((row) => row.employeeId === "e2")?.taskDayDates, ["2026-12-05", "2026-12-10"]);
  assert.deepEqual(twoTeam.find((row) => row.employeeId === "e3")?.taskDayDates, ["2026-12-16"]);
  const twoGap = buildGapRows({ logs: [], attendance: {}, sessions: twoSessions, taskSlots: twoSlots, clockStarts: perEmployee });
  assert.equal(twoGap.find((row) => row.key === "e1_2026-12-10")?.noClockIn, true);
  assert.equal(twoGap.find((row) => row.key === "e2_2026-12-10")?.fromTasks, true);

  // ── Who may change the date ──
  const actor = (partial: Partial<ServerActor>): ServerActor => ({
    uid: "u1", businessId: "b-test", employeeId: "e1", role: "EMPLOYEE", permissions: ["workHours.viewOwn", "settings.manage"],
    isOwnerOrManager: false, isSuperAdmin: false, ...partial,
  });
  assert.equal(canSetClockStart(actor({})), false, "an employee — even with settings.manage");
  assert.equal(canSetClockStart(actor({ role: "MANAGER", isOwnerOrManager: true })), true);
  assert.equal(canSetClockStart(actor({ role: "BUSINESS_OWNER", isOwnerOrManager: true })), true);
  assert.equal(canSetClockStart(actor({ isSuperAdmin: true })), true);
  assert.deepEqual(await setClockStart(actor({}), { clockStart: "2026-12-15" }), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.deepEqual(
    await setClockStart(actor({ role: "MANAGER", isOwnerOrManager: true }), { clockStart: "15/12/2026" }),
    { ok: false, error: "BAD_DATE", status: 400 },
  );

  console.log("WORKDAYS_FROM_TASKS_TESTS_PASS");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});

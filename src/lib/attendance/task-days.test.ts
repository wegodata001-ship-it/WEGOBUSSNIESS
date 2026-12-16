import assert from "node:assert/strict";
import { bulkDraftError, bulkDrafts, bulkPayload } from "@/lib/attendance/bulk-completion";
import { buildDayRows, requestPrefill } from "@/lib/attendance/day-report";
import { buildGapRows } from "@/lib/attendance/gap-report";
import { rangeSummary } from "@/lib/attendance/range-summary";
import { suggestedShift, taskSlotsInRange, type TaskForSlots } from "@/lib/attendance/task-days";
import { emptyEntry } from "@/lib/work-log/rules";
import { workTeamRows } from "@/lib/work-log/team";
import type { WorkSession } from "@/types/work-hours";

const task = (partial: Partial<TaskForSlots> & { id: string }): TaskForSlots => ({
  title: partial.id, status: "TODO", deletedAt: null, startTime: "09:00", endTime: "11:00", scheduledDate: "2026-12-10",
  assigneeId: "e1", collaboratorIds: [], assigneeEmployeeIds: [], participantIds: [], repeat: null, ...partial,
});

const tasks: TaskForSlots[] = [
  // One-time, e1 doing it, done — still counts.
  task({ id: "done", status: "DONE", startTime: "08:30", endTime: "10:00" }),
  // e2 is a participant only.
  task({ id: "shared", assigneeId: "e1", participantIds: ["e2"], startTime: "13:00", endTime: "16:15" }),
  // Not counted: cancelled, deleted, no end time, end before start, outside the range.
  task({ id: "cancelled", status: "CANCELLED" }),
  task({ id: "deleted", deletedAt: new Date() }),
  task({ id: "no-end", endTime: null }),
  task({ id: "backwards", startTime: "12:00", endTime: "11:00" }),
  task({ id: "later", scheduledDate: "2026-12-20" }),
  // Repeating every day from 08/12; on 11/12 the hours changed for that day only.
  task({
    id: "daily", assigneeId: "e3", scheduledDate: "2026-12-08", startTime: "07:00", endTime: "08:00",
    repeat: { kind: "DAILY", weekdays: [], dates: [], until: "2026-12-11" },
    occurrenceTimes: { "2026-12-11": { startTime: "06:30", endTime: "09:45", at: "", byUserId: "u" } },
  }),
];

// ── Task slots ──
const slots = taskSlotsInRange(tasks, { from: "2026-12-09", to: "2026-12-12" });
assert.deepEqual(
  slots.map((slot) => `${slot.employeeId} ${slot.date} ${slot.taskId} ${slot.startTime}-${slot.endTime}`).sort(),
  [
    "e1 2026-12-10 done 08:30-10:00",
    "e1 2026-12-10 shared 13:00-16:15",
    "e2 2026-12-10 shared 13:00-16:15",
    "e3 2026-12-09 daily 07:00-08:00",
    "e3 2026-12-10 daily 07:00-08:00",
    "e3 2026-12-11 daily 06:30-09:45",
  ],
);
assert.equal(taskSlotsInRange(tasks, { from: "2026-12-09", to: "2026-12-12", employeeId: "e2" }).length, 1, "only e2's");
assert.equal(slots.find((slot) => slot.taskId === "shared")!.minutes, 195);
assert.deepEqual(taskSlotsInRange(tasks, { from: "2026-12-12", to: "2026-12-09" }), [], "bad range");

// ── "Work without clock-in" from tasks alone (no shift, no work log) ──
const base: WorkSession = {
  id: "s", businessId: "b", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-12-09",
  startTime: "08:00", endTime: "12:00", startedAt: null, endedAt: null, durationMinutes: 240, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const sessions: WorkSession[] = [{ ...base, id: "a", employeeId: "e3", date: "2026-12-10" }];
const logRow = { ...emptyEntry("r1aaa"), clientName: "לקוח", description: "x", minutes: 60, startTime: "17:00", endTime: "18:00", timeMode: "RANGE" as const };
const logs = [{ employeeId: "e1", date: "2026-12-10", entries: [logRow] }];

const rows = buildDayRows({ sessions, logs: [], taskSlots: slots, from: "2026-12-09", to: "2026-12-12" });
const key = (employeeId: string, date: string) => rows.find((row) => row.employeeId === employeeId && row.date === date);
assert.equal(key("e1", "2026-12-10")?.noClockIn, true, "tasks only, no shift");
assert.equal(key("e1", "2026-12-10")?.taskSlots.length, 2);
assert.equal(key("e2", "2026-12-10")?.noClockIn, true, "participant counts");
assert.equal(key("e3", "2026-12-10")?.noClockIn, false, "has a shift");
assert.equal(key("e3", "2026-12-11")?.noClockIn, true, "repeating task's day");
assert.equal(rows.filter((row) => row.noClockIn).length, 4);
// Project filter keeps only that project's tasks.
assert.equal(buildDayRows({ sessions, logs: [], taskSlots: slots, from: "2026-12-09", to: "2026-12-12", projectId: "p9" }).length, 0);

// ── Suggested in/out: earliest start, latest end — tasks and log rows together ──
const withLog = buildDayRows({ sessions, logs, taskSlots: slots, from: "2026-12-10", to: "2026-12-10", employeeId: "e1" })[0]!;
assert.deepEqual(requestPrefill(withLog), { date: "2026-12-10", startTime: "08:30", endTime: "18:00" });
assert.deepEqual(requestPrefill(key("e3", "2026-12-11")!), { date: "2026-12-11", startTime: "06:30", endTime: "09:45" }, "that day's hours");
assert.deepEqual(suggestedShift({ slots: [], entries: [{ startTime: null, endTime: null }] }), { startTime: "", endTime: "" });

// ── Gap report, team table, attendance cards ──
const gap = buildGapRows({ logs: [], attendance: { "e3_2026-12-10": { minutes: 240, open: false } }, sessions, taskSlots: slots });
assert.equal(gap.find((row) => row.key === "e1_2026-12-10")?.noClockIn, true);
assert.equal(gap.find((row) => row.key === "e1_2026-12-10")?.taskCount, 2);
assert.equal(gap.find((row) => row.key === "e3_2026-12-10")?.noClockIn, false);
const team = workTeamRows({ logs: [], attendance: { "e3_2026-12-10": { minutes: 240, open: false, workplace: "OFFICE", workplaceClientName: null } }, from: "2026-12-09", to: "2026-12-12", taskSlots: slots });
assert.deepEqual(team.find((row) => row.employeeId === "e3")?.noClockInDates, ["2026-12-09", "2026-12-11"]);
assert.deepEqual(team.find((row) => row.employeeId === "e2")?.noClockInDates, ["2026-12-10"]);
assert.deepEqual(workTeamRows({ logs: [], attendance: {}, from: "2026-12-09", to: "2026-12-12", taskSlots: slots, filtered: true }), [], "client/project filter: not counted");
assert.equal(rangeSummary({ sessions, logs, taskSlots: slots, from: "2026-12-09", to: "2026-12-12", employeeId: "e1" }).noClockInDays, 1);
assert.equal(rangeSummary({ sessions, logs: [], taskSlots: slots, from: "2026-12-09", to: "2026-12-12" }).noClockInDays, 4);

// ── Bulk drafts: suggested hours, "from home", tasks listed; checks before sending ──
const drafts = bulkDrafts(rows.filter((row) => row.noClockIn && row.employeeId === "e3"));
assert.deepEqual(drafts.map((draft) => [draft.date, draft.startTime, draft.endTime, draft.workplace, draft.include]), [
  ["2026-12-09", "07:00", "08:00", "HOME", true],
  ["2026-12-11", "06:30", "09:45", "HOME", true],
]);
assert.deepEqual(drafts[0]!.tasks.map((item) => item.title), ["daily"]);
assert.equal(bulkPayload(drafts, "  ").ok, false, "reason required");
assert.deepEqual(bulkPayload(drafts, "  ").ok === false && bulkPayload(drafts, "").error, "REASON_REQUIRED");
const payload = bulkPayload([drafts[0]!, { ...drafts[1]!, include: false }], " עבודה לפני הפעלת השעון ");
assert.ok(payload.ok);
assert.deepEqual(payload.ok && payload.days, [{ date: "2026-12-09", startTime: "07:00", endTime: "08:00", workplace: "HOME" }]);
assert.equal(payload.ok && payload.reason, "עבודה לפני הפעלת השעון");
assert.deepEqual(bulkPayload(drafts.map((draft) => ({ ...draft, include: false })), "x"), { ok: false, error: "NO_DAYS" });
const edited = bulkPayload([{ ...drafts[0]!, endTime: "06:00" }], "x");
assert.deepEqual(edited, { ok: false, error: "END_BEFORE_START", date: "2026-12-09" });
assert.equal(bulkDraftError({ startTime: "", endTime: "10:00" }), "INVALID_TIME");

console.log("TASK_DAYS_TESTS_PASS");

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOverdue, isTaskWorkDone, missedTaskDays, overdueSince } from "@/lib/admin/time";
import { buildDashboardSummaryCounts } from "@/lib/admin/dashboard-summary";
import { dayLoad, lateOnDate } from "@/lib/admin/work-date";
import type { Task } from "@/types/task";

function task(partial: Partial<Task>): Task {
  return {
    id: "t1",
    businessId: "b1",
    seedKey: null,
    title: "x",
    description: "",
    status: "TODO",
    statusId: null,
    priority: "NORMAL",
    color: "BLUE",
    taskType: "GENERAL",
    templateId: null,
    assigneeId: null,
    collaboratorIds: [],
    assigneeEmployeeId: null,
    assigneeEmployeeIds: [],
    departmentId: null,
    projectId: null,
    estimatedHours: null,
    actualHours: null,
    startDate: null,
    dueDate: "2020-01-01",
    scheduledDate: null,
    startTime: null,
    endTime: null,
    startAt: null,
    endAt: null,
    createdByUserId: "u1",
    createdByEmployeeId: null,
    approvedByUserId: null,
    approvedAt: null,
    rejectedByUserId: null,
    rejectedAt: null,
    rejectionReason: null,
    completedAt: null,
    completedByUserId: null,
    completedDate: null,
    commentCount: 0,
    billingMode: "INCLUDED",
    priceBeforeVat: null,
    vatRate: null,
    vatAmount: null,
    priceIncludingVat: null,
    priceVatMode: "EXCLUDING_VAT",
    paidAmount: 0,
    balanceDue: null,
    paymentStatus: null,
    paymentIds: [],
    createdAt: null,
    updatedAt: null,
    ...partial,
  } as Task;
}

const today = "2026-11-30";

// Late + open → overdue
assert.equal(isOverdue(task({ status: "TODO", dueDate: "2020-01-01" }), today), true);
assert.equal(isOverdue(task({ status: "IN_PROGRESS", dueDate: "2020-01-01" }), today), true);

// Completed work never overdue (status field)
assert.equal(isTaskWorkDone(task({ status: "COMPLETED" })), true);
assert.equal(isOverdue(task({ status: "COMPLETED", dueDate: "2020-01-01" }), today), false);
assert.equal(isOverdue(task({ status: "DONE", dueDate: "2020-01-01" }), today), false);

// statusId COMPLETED while status still open (root cause of badge/dropdown mismatch)
assert.equal(isTaskWorkDone(task({ status: "TODO", statusId: "COMPLETED" })), true);
assert.equal(isOverdue(task({ status: "TODO", statusId: "COMPLETED", dueDate: "2020-01-01" }), today), false);
assert.equal(isOverdue(task({ status: "IN_PROGRESS", statusId: "DONE", dueDate: "2020-01-01" }), today), false);

// Custom catalog status with type COMPLETED
const custom = [{ id: "custom-done", type: "COMPLETED" as const }];
assert.equal(isTaskWorkDone(task({ status: "TODO", statusId: "custom-done" }), custom), true);
assert.equal(isOverdue(task({ status: "TODO", statusId: "custom-done", dueDate: "2020-01-01" }), today, custom), false);

// Re-opened after due → overdue again
assert.equal(isOverdue(task({ status: "TODO", statusId: "TODO", dueDate: "2020-01-01" }), today), true);

// Not past due
assert.equal(isOverdue(task({ status: "TODO", dueDate: today }), today), false);
assert.equal(isOverdue(task({ status: "TODO", dueDate: "2099-01-01" }), today), false);

// ---------------------------------------------------------------- repeating tasks (Dec 2026)
// The first day's deadline never makes a repeating task late; each past day is checked on its own.
const TODAY = "2026-12-15"; // Tuesday
const mark = { at: "", byUserId: "u1" };
const DAILY = { kind: "DAILY" as const, weekdays: [], dates: [], until: null };
const allDone = Object.fromEntries(["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"].map((date) => [date, mark]));
const daily = (patch: Partial<Task>) => task({
  repeat: DAILY,
  scheduledDate: "2026-11-01",
  startDate: "2026-11-01",
  dueDate: "2026-11-01", // the first day's deadline — long past
  createdAt: new Date("2026-11-01T08:00:00Z"),
  occurrenceDone: allDone,
  ...patch,
});

// Every past day marked "בוצע" → not late, even though dueDate is weeks ago.
assert.equal(isOverdue(daily({}), TODAY), false);
// Today not done yet → still not late (the day is not over).
assert.equal(isOverdue(daily({}), TODAY), false);
// Yesterday not marked → late, from yesterday.
const { "2026-12-14": _yesterday, ...missingYesterday } = allDone;
void _yesterday;
assert.equal(isOverdue(daily({ occurrenceDone: missingYesterday }), TODAY), true);
assert.equal(overdueSince(daily({ occurrenceDone: missingYesterday }), TODAY), "2026-12-14");
assert.deepEqual(missedTaskDays(daily({ occurrenceDone: missingYesterday }), TODAY), ["2026-12-14"]);
// Days before the task was added never count.
assert.equal(isOverdue(daily({ occurrenceDone: {}, createdAt: new Date("2026-12-15T07:00:00Z") }), TODAY), false);
// Days before its first day never count.
assert.equal(isOverdue(daily({ occurrenceDone: {}, scheduledDate: "2026-12-15", startDate: "2026-12-15", dueDate: "2026-12-15" }), TODAY), false);
// Sun–Thu task: Fri/Sat are not its days. Marked Thu 10, Sun 13, Mon 14 → not late.
const sunThu = (done: Record<string, typeof mark>) => daily({
  repeat: { kind: "WEEKDAYS", weekdays: [0, 1, 2, 3, 4], dates: [], until: null },
  occurrenceDone: done,
});
assert.equal(isOverdue(sunThu({ "2026-12-08": mark, "2026-12-09": mark, "2026-12-10": mark, "2026-12-13": mark, "2026-12-14": mark }), TODAY), false);
assert.equal(isOverdue(sunThu({ "2026-12-08": mark, "2026-12-09": mark, "2026-12-13": mark, "2026-12-14": mark }), TODAY), true, "Thu 10 missed");
// Ended series: days after its last day do not count.
assert.equal(isOverdue(daily({ repeat: { ...DAILY, until: "2026-12-11" }, occurrenceDone: { "2026-12-08": mark, "2026-12-09": mark, "2026-12-10": mark, "2026-12-11": mark } }), TODAY), false);
// Archived / cancelled never late.
assert.equal(isOverdue(daily({ occurrenceDone: {}, status: "CANCELLED" }), TODAY), false);
// One missed day long ago stops counting after the look-back window.
assert.equal(isOverdue(daily({ occurrenceDone: { ...allDone, "2026-11-20": undefined as never } }), TODAY), false);

// The "באיחור" counters (tasks page / dashboard / "העבודה שלי" all use isOverdue).
const counts = buildDashboardSummaryCounts([
  daily({ id: "r-ok" }),
  daily({ id: "r-late", occurrenceDone: missingYesterday }),
  task({ id: "once-late", dueDate: "2026-12-01" }),
  task({ id: "once-ok", dueDate: "2026-12-20" }),
], [], TODAY);
assert.equal(counts.overdue, 2);

// The calendar: a repeating task is late only on its missed day, not on every day.
const lateDaily = daily({ occurrenceDone: missingYesterday });
assert.equal(lateOnDate(lateDaily, "2026-12-14", TODAY), true);
assert.equal(lateOnDate(lateDaily, "2026-12-13", TODAY), false);
assert.equal(lateOnDate(lateDaily, TODAY, TODAY), false);
assert.equal(dayLoad("2026-12-13", TODAY, [lateDaily], []), "done");
assert.equal(dayLoad("2026-12-14", TODAY, [lateDaily], []), "overdue");

// The code paths that used the first day's deadline now use the same rule.
const dashboardData = readFileSync("src/lib/data/dashboard.ts", "utf8");
assert.ok(dashboardData.includes("tasks.data.filter((task) => isOverdue(task, today))"));
const manageView = readFileSync("src/components/admin/tasks-manage-view.tsx", "utf8");
// The "זמן" column shows hours only ("08:00–15:30 · 7:30") — no "days left" countdown for any task.
assert.ok(!manageView.includes("daysBetween(today, task.dueDate)") && !manageView.includes("work.daysShort"));

console.log("TIME_OVERDUE_TEST_PASS");

import assert from "node:assert/strict";
import {
  buildDashboardSummaryCounts,
  isDashboardTaskEligible,
  taskMatchesCompletedMonthFilter,
  taskMatchesTodayFilter,
  taskMatchesTodoFilter,
  taskMatchesInProgressFilter,
} from "@/lib/admin/dashboard-summary";
import { taskMatchesDateFilters } from "@/lib/admin/task-date-filter";
import { isOverdue } from "@/lib/admin/time";
import { isActiveProject } from "@/lib/admin/dashboard-summary";
import type { Project } from "@/types/department";
import type { Task } from "@/types/task";

function task(partial: Partial<Task> & Pick<Task, "id" | "status">): Task {
  return {
    businessId: "b1",
    seedKey: null,
    title: partial.title ?? partial.id,
    description: "",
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
    dueDate: null,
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
    legacyId: null,
    legacyProjectId: null,
    legacyAssignee: null,
    legacyCreatorEmail: null,
    legacyApprovalStatus: null,
    legacyStatus: null,
    legacyPriority: null,
    legacyCategory: null,
    completedDate: null,
    completedAt: null,
    completedByUserId: null,
    recurrence: null,
    isSent: null,
    deletedAt: null,
    deletedByUserId: null,
    createdAt: null,
    updatedAt: null,
    ...partial,
  };
}

const today = "2026-11-30";
const month = "2026-11";

const tasks = [
  task({ id: "today", status: "TODO", scheduledDate: today }),
  task({ id: "tomorrow", status: "TODO", scheduledDate: "2026-12-01" }),
  task({ id: "yesterday-open", status: "TODO", dueDate: "2026-11-29" }),
  task({ id: "progress", status: "IN_PROGRESS", dueDate: today }),
  task({ id: "waiting", status: "WAITING", dueDate: today }),
  task({ id: "done-month", status: "COMPLETED", completedDate: "2026-11-10", statusId: "COMPLETED" }),
  task({ id: "done-old", status: "DONE", completedDate: "2026-10-01" }),
  task({ id: "done-overdue-date", status: "COMPLETED", dueDate: "2026-11-01", completedDate: "2026-11-05", statusId: "COMPLETED" }),
];

// 1) Today card: exact day via dateFrom=dateTo — not today-and-after
const todayRows = tasks.filter((item) =>
  isDashboardTaskEligible(item)
  && taskMatchesDateFilters(item, { dateFrom: today, dateTo: today }),
);
assert.deepEqual(todayRows.map((item) => item.id).sort(), ["progress", "today", "waiting"]);
assert.equal(todayRows.some((item) => item.id === "tomorrow"), false);
assert.equal(taskMatchesTodayFilter(tasks[0]!, today), true);
assert.equal(taskMatchesTodayFilter(tasks[1]!, today), false);

// 2) Todo card: not started only
const todoRows = tasks.filter((item) => isDashboardTaskEligible(item) && taskMatchesTodoFilter(item));
assert.deepEqual(todoRows.map((item) => item.id).sort(), ["today", "tomorrow", "yesterday-open"]);
assert.equal(todoRows.some((item) => item.status === "IN_PROGRESS" || item.status === "WAITING"), false);

// 3) In progress
const progressRows = tasks.filter((item) => isDashboardTaskEligible(item) && taskMatchesInProgressFilter(item));
assert.deepEqual(progressRows.map((item) => item.id), ["progress"]);

// 4) Overdue: incomplete past due only (completed with old due date excluded)
const overdueRows = tasks.filter((item) => !item.deletedAt && isOverdue(item, today));
assert.deepEqual(overdueRows.map((item) => item.id), ["yesterday-open"]);
assert.equal(overdueRows.some((item) => item.id === "done-overdue-date"), false);

// 5) Completed this month
const doneMonthRows = tasks.filter((item) => taskMatchesCompletedMonthFilter(item, month));
assert.deepEqual(doneMonthRows.map((item) => item.id).sort(), ["done-month", "done-overdue-date"]);
assert.equal(doneMonthRows.some((item) => item.id === "done-old"), false);

// Counts stay aligned with the same matchers
const counts = buildDashboardSummaryCounts(tasks, [], today);
assert.equal(counts.tasksToday, todayRows.filter((item) => taskMatchesTodayFilter(item, today)).length);
assert.equal(counts.todo, todoRows.length);
assert.equal(counts.inProgress, progressRows.length);
assert.equal(counts.overdue, overdueRows.length);
assert.equal(counts.completedThisMonth, doneMonthRows.length);

// 6) Active projects filter
const projects = [
  { id: "a", status: "ACTIVE", isActive: true },
  { id: "b", status: "ON_HOLD", isActive: true },
  { id: "c", status: "ACTIVE", isActive: false },
] as Project[];
assert.equal(projects.filter(isActiveProject).map((item) => item.id).join(","), "a");

console.log("DASHBOARD_DEEPLINK_PASS");

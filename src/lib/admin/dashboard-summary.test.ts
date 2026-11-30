import assert from "node:assert/strict";
import {
  buildDashboardSummaryCounts,
  isDashboardTaskEligible,
  isNotStartedTask,
  taskCompletedDateOnly,
} from "@/lib/admin/dashboard-summary";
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

function project(partial: Partial<Project> & Pick<Project, "id" | "name">): Project {
  return {
    businessId: "b1",
    clientName: "",
    description: "",
    status: "ACTIVE",
    departmentId: null,
    managerEmployeeId: null,
    categoryId: null,
    categoryName: null,
    category: null,
    location: null,
    projectNumber: null,
    startDate: null,
    dueDate: null,
    progress: 0,
    isActive: true,
    color: "BLUE",
    seedKey: null,
    createdBy: null,
    createdByUserId: null,
    createdAt: null,
    updatedAt: null,
    ...partial,
  } as Project;
}

const today = "2026-11-30";

const tasks = [
  task({ id: "today-todo", status: "TODO", scheduledDate: today }),
  task({ id: "todo-other", status: "OPEN", dueDate: "2026-12-01" }),
  task({ id: "progress", status: "IN_PROGRESS", dueDate: today }),
  task({ id: "overdue", status: "TODO", dueDate: "2026-11-01" }),
  task({ id: "done-overdue-date", status: "COMPLETED", dueDate: "2026-11-01", completedDate: "2026-11-15", statusId: "COMPLETED" }),
  task({ id: "done-month", status: "DONE", completedDate: "2026-11-20" }),
  task({ id: "done-prev", status: "COMPLETED", completedDate: "2026-10-01" }),
  task({ id: "pending", status: "PENDING_APPROVAL", dueDate: today }),
  task({ id: "cancelled", status: "CANCELLED", dueDate: today }),
  task({ id: "deleted", status: "TODO", dueDate: today, deletedAt: new Date("2026-11-29") }),
];

const projects = [
  project({ id: "p1", name: "A", status: "ACTIVE", isActive: true, progress: 40 }),
  project({ id: "p2", name: "B", status: "ON_HOLD", isActive: true, progress: 10 }),
  project({ id: "p3", name: "C", status: "ACTIVE", isActive: false, progress: 90 }),
];

assert.equal(isNotStartedTask({ status: "TODO" }), true);
assert.equal(isNotStartedTask({ status: "IN_PROGRESS" }), false);
assert.equal(isDashboardTaskEligible(tasks[0]!), true);
assert.equal(isDashboardTaskEligible(tasks.find((item) => item.id === "pending")!), false);
assert.equal(taskCompletedDateOnly(tasks.find((item) => item.id === "done-month")!), "2026-11-20");

const counts = buildDashboardSummaryCounts(tasks, projects, today);
assert.equal(counts.tasksToday, 2); // today-todo + progress (pending/cancelled/deleted excluded)
assert.equal(counts.todo, 3); // today-todo, todo-other, overdue
assert.equal(counts.inProgress, 1);
assert.equal(counts.overdue, 1); // overdue only — completed with old due date excluded
assert.equal(counts.completedThisMonth, 2); // done-overdue-date + done-month
assert.equal(counts.activeProjects, 1);

console.log("DASHBOARD_SUMMARY_PASS");

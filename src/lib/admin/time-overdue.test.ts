import assert from "node:assert/strict";
import { isOverdue, isTaskWorkDone } from "@/lib/admin/time";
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

console.log("TIME_OVERDUE_TEST_PASS");

import assert from "node:assert/strict";
import { canCreateTask, canEditTaskDoc, canManageTasks } from "@/lib/admin/task-write-rules";
import { permissionsForRole } from "@/lib/permissions/engine";

const employee = {
  uid: "u-emp",
  businessId: "b1",
  employeeId: "e-emp",
  role: "EMPLOYEE" as const,
  permissions: permissionsForRole("EMPLOYEE"),
  isOwnerOrManager: false,
  isSuperAdmin: false,
};

const manager = {
  uid: "u-mgr",
  businessId: "b1",
  employeeId: "e-mgr",
  role: "MANAGER" as const,
  permissions: permissionsForRole("MANAGER"),
  isOwnerOrManager: true,
  isSuperAdmin: false,
};

assert.equal(canCreateTask(employee), true);
assert.equal(canManageTasks(employee), false);
assert.equal(canManageTasks(manager), true);

assert.equal(canEditTaskDoc(employee, { createdByUserId: "u-emp", status: "PENDING_APPROVAL" }), true);
assert.equal(canEditTaskDoc(employee, { createdByUserId: "u-emp", status: "TODO" }), true);
assert.equal(canEditTaskDoc(employee, { createdByUserId: "u-emp", status: "IN_PROGRESS" }), true);
assert.equal(canEditTaskDoc(employee, { createdByUserId: "u-other", status: "TODO" }), false);
assert.equal(canEditTaskDoc(manager, { createdByUserId: "u-other", status: "TODO" }), true);

console.log("TASK_EDIT_OWN_PASS");

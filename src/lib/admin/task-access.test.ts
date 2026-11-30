import assert from "node:assert/strict";
import { canChangeWorkStatus, canSeeTaskDoc } from "@/lib/admin/task-access";
import { employeeCanChangeWorkStatus } from "@/lib/admin/task-status-access";
import { permissionsForRole } from "@/lib/permissions/engine";

const employeeA = {
  uid: "u-a",
  businessId: "b1",
  employeeId: "e-a",
  role: "EMPLOYEE" as const,
  permissions: permissionsForRole("EMPLOYEE"),
  isOwnerOrManager: false,
  isSuperAdmin: false,
};

const employeeB = {
  ...employeeA,
  uid: "u-b",
  employeeId: "e-b",
};

const manager = {
  uid: "u-m",
  businessId: "b1",
  employeeId: "e-m",
  role: "MANAGER" as const,
  permissions: permissionsForRole("MANAGER"),
  isOwnerOrManager: true,
  isSuperAdmin: false,
};

const mine = {
  status: "TODO" as const,
  createdByUserId: "u-other",
  assigneeId: "e-a",
  collaboratorIds: [] as string[],
};

const theirs = {
  status: "TODO" as const,
  createdByUserId: "u-other",
  assigneeId: "e-b",
  collaboratorIds: [] as string[],
};

const pendingMine = {
  status: "PENDING_APPROVAL" as const,
  createdByUserId: "u-a",
  assigneeId: null,
  collaboratorIds: [] as string[],
};

assert.equal(canSeeTaskDoc(employeeA, mine), true);
assert.equal(canSeeTaskDoc(employeeA, theirs), false);
assert.equal(canSeeTaskDoc(employeeB, mine), false);
assert.equal(canSeeTaskDoc(manager, theirs), true);
assert.equal(canSeeTaskDoc(employeeA, pendingMine), true);
assert.equal(canSeeTaskDoc(employeeB, pendingMine), false);

// Primary assignee (manager-assigned) may change status.
assert.equal(canChangeWorkStatus(employeeA, mine), true);
assert.equal(canChangeWorkStatus(employeeA, theirs), false);
assert.equal(canChangeWorkStatus(manager, theirs), true);

// Creator may change status even when not assigned as participant.
const createdByMe = {
  status: "TODO" as const,
  createdByUserId: "u-a",
  assigneeId: null as string | null,
  collaboratorIds: [] as string[],
};
assert.equal(canChangeWorkStatus(employeeA, createdByMe), true);
assert.equal(canChangeWorkStatus(employeeB, createdByMe), false);

// Collaborator / other participant — read may apply via team helpers elsewhere,
// but status dropdown must stay disabled (no expanded rights).
const collaboratorOnly = {
  status: "TODO" as const,
  createdByUserId: "u-a",
  assigneeId: "e-a" as string | null,
  collaboratorIds: ["e-b"],
};
assert.equal(canChangeWorkStatus(employeeB, collaboratorOnly), false);
assert.equal(employeeCanChangeWorkStatus(collaboratorOnly, "u-b", "e-b"), false);
assert.equal(employeeCanChangeWorkStatus(collaboratorOnly, "u-a", "e-a"), true);

// UI ↔ server alignment: same pure helper the client uses must match API actor check.
function uiCanChangeStatus(task: typeof collaboratorOnly, userId: string, employeeId: string, isManager: boolean) {
  if (isManager) return true;
  return employeeCanChangeWorkStatus(task, userId, employeeId);
}
assert.equal(uiCanChangeStatus(collaboratorOnly, "u-a", "e-a", false), canChangeWorkStatus(employeeA, collaboratorOnly));
assert.equal(uiCanChangeStatus(collaboratorOnly, "u-b", "e-b", false), canChangeWorkStatus(employeeB, collaboratorOnly));
assert.equal(uiCanChangeStatus(createdByMe, "u-a", "e-a", false), canChangeWorkStatus(employeeA, createdByMe));
assert.equal(uiCanChangeStatus(mine, "u-a", "e-a", false), canChangeWorkStatus(employeeA, mine));
assert.equal(uiCanChangeStatus(theirs, "u-a", "e-a", false), canChangeWorkStatus(employeeA, theirs));

// Guessing another employee's id must not grant access.
assert.equal(canSeeTaskDoc({ ...employeeA, employeeId: "e-b" }, mine), false);

console.log("TASK_ACCESS_PASS");

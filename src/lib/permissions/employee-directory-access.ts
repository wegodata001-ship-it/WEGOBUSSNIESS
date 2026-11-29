import { taskParticipantIds } from "@/lib/admin/task-team";
import { canSeeTaskDoc } from "@/lib/admin/task-access";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import type { Employee } from "@/types/employee";
import type { Task } from "@/types/task";

/** Full employee directory (HR roster): managers/owners and employees.view only. */
export function canViewEmployeeDirectory(actor: ServerActor) {
  return actor.isSuperAdmin
    || actor.isOwnerOrManager
    || actorCan(actor, "employees.view")
    || actorCan(actor, "employees.manage");
}

/** Task participant picker: create/edit may list peer names without full HR directory. */
export function canPickTaskAssignees(actor: ServerActor) {
  return canViewEmployeeDirectory(actor)
    || actorCan(actor, "tasks.create")
    || actorCan(actor, "tasks.edit");
}

/** Strip contact/HR fields when the actor only needs names for task assignment. */
export function toPublicEmployeePicker(employee: Employee): Employee {
  return {
    ...employee,
    email: null,
    phone: null,
    jobTitle: null,
    startDate: null,
  };
}

/**
 * Active workers for the task participant select (names only for non-directory roles).
 * Callers should exclude the signed-in employee in the UI when desired.
 */
export function filterEmployeesForTaskAssigneePicker(actor: ServerActor, employees: Employee[]) {
  if (canViewEmployeeDirectory(actor)) return employees;
  if (!canPickTaskAssignees(actor)) return [];
  return employees
    .filter((employee) => employee.active && employee.status !== "INACTIVE")
    .map(toPublicEmployeePicker);
}

/**
 * Employees an actor may receive from the records API.
 * Non-directory roles only get themselves plus people on tasks they can already see
 * (needed for assignee chips) — never the full roster via tasks.view alone.
 */
export function filterEmployeesForActor(
  actor: ServerActor,
  employees: Employee[],
  tasks: Array<Pick<Task, "status" | "createdByUserId"> & Parameters<typeof canSeeTaskDoc>[1]> = [],
) {
  if (canViewEmployeeDirectory(actor)) return employees;

  const allowed = new Set<string>();
  if (actor.employeeId) allowed.add(actor.employeeId);

  for (const task of tasks) {
    if (!canSeeTaskDoc(actor, task)) continue;
    for (const id of taskParticipantIds(task)) allowed.add(id);
  }

  return employees.filter((employee) => allowed.has(employee.id));
}

/** Sessions for non–viewAll actors: self only; empty if membership has no employeeId. */
export function filterSessionsForActor<T extends { employeeId: string }>(
  actor: ServerActor,
  sessions: T[],
  viewAll: boolean,
) {
  if (viewAll) return sessions;
  if (!actor.employeeId) return [];
  return sessions.filter((session) => session.employeeId === actor.employeeId);
}

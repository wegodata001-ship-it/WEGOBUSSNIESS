import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import type { TaskStatus } from "@/types/task";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/** Work statuses an employee may set on self-created tasks (never approval states). */
export const EMPLOYEE_SELF_TASK_STATUSES = new Set([
  "TODO",
  "IN_PROGRESS",
  "WAITING",
  "COMPLETED",
  "DONE",
]);

export function canCreateTask(actor: ServerActor) {
  return actorCan(actor, "tasks.create") || actorCan(actor, "tasks.edit") || actor.isOwnerOrManager;
}

export function canManageTasks(actor: ServerActor) {
  return actorCan(actor, "tasks.edit") || actor.isOwnerOrManager;
}

export function canEditTaskDoc(actor: ServerActor, existing: { createdByUserId?: unknown; status?: unknown }) {
  if (canManageTasks(actor)) return true;
  if (text(existing.createdByUserId) !== actor.uid) return false;
  // Creator may edit own tasks when they still have create (or edit) permission.
  return canCreateTask(actor);
}

/**
 * Resolve status on task create. Self-created employee tasks skip PENDING_APPROVAL
 * and may pick a work status; default is TODO.
 */
export function resolveTaskCreateStatus(input: {
  canManage: boolean;
  requestedStatus?: string | null;
}): TaskStatus {
  const raw = text(input.requestedStatus);
  const next = raw === "DONE" ? "COMPLETED" : raw;
  if (!next) return "TODO";
  if (next === "PENDING_APPROVAL" || next === "REJECTED") return "TODO";
  if (input.canManage) {
    if (EMPLOYEE_SELF_TASK_STATUSES.has(next) || next === "CANCELLED" || next === "ARCHIVED") {
      return next as TaskStatus;
    }
    return "TODO";
  }
  if (EMPLOYEE_SELF_TASK_STATUSES.has(next)) {
    return next as TaskStatus;
  }
  return "TODO";
}

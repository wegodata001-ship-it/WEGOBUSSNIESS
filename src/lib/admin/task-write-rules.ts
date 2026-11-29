import { actorCan, type ServerActor } from "@/lib/auth/server-actor";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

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

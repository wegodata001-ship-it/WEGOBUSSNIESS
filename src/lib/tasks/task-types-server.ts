import { randomUUID } from "node:crypto";
import { writeActivity } from "@/lib/admin/activity";
import type { ServerActor } from "@/lib/auth/server-actor";
import { getAdminDb } from "@/lib/firebase/admin";
import { businessSettingsDocPath, tasksPath } from "@/lib/firebase/paths";
import { translate, type MessageKey } from "@/lib/i18n";
import {
  applyTaskTypeChange,
  canManageTaskTypes,
  isBuiltInTaskType,
  readTaskTypeChange,
  resolveTaskTypes,
  type TaskTypeDef,
} from "@/lib/tasks/task-types";

/** One settings document holds the whole list. Missing = the starting list from the code. */
export const TASK_TYPES_DOC = "taskTypes";

function builtInName(id: string) {
  if (!isBuiltInTaskType(id)) return "";
  return translate("he", `taskType.${id}` as MessageKey);
}

function shownName(def: TaskTypeDef) {
  return def.name || builtInName(def.id) || def.id;
}

/** Read only: never writes, also when nothing was saved yet. */
export async function listTaskTypes(businessId: string) {
  const snap = await getAdminDb().doc(businessSettingsDocPath(businessId, TASK_TYPES_DOC)).get();
  const items = snap.exists ? snap.data()?.items : null;
  return { types: resolveTaskTypes(items), stored: Boolean(snap.exists && Array.isArray(items) && items.length) };
}

async function typeInUse(businessId: string, id: string) {
  const snap = await getAdminDb().collection(tasksPath(businessId)).where("taskType", "==", id).limit(1).get();
  return !snap.empty;
}

export async function changeTaskTypes(actor: ServerActor, body: Record<string, unknown>) {
  if (!canManageTaskTypes(actor)) return { ok: false as const, error: "FORBIDDEN", status: 403 };
  const change = readTaskTypeChange(body, () => `T_${randomUUID().replace(/-/g, "").slice(0, 10)}`);
  if (!change) return { ok: false as const, error: "BAD_REQUEST", status: 400 };
  const db = getAdminDb();
  const ref = db.doc(businessSettingsDocPath(actor.businessId, TASK_TYPES_DOC));
  const inUse = change.action === "remove" ? await typeInUse(actor.businessId, change.id) : false;
  const result = await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const current = resolveTaskTypes(snap.exists ? snap.data()?.items : null);
    const next = applyTaskTypeChange(current, change, shownName, inUse);
    if (!next.ok) return next;
    transaction.set(ref, {
      businessId: actor.businessId,
      items: next.types,
      updatedAt: new Date(),
      updatedByUserId: actor.uid,
    }, { merge: true });
    return next;
  });
  if (!result.ok) {
    const status = result.error === "NOT_FOUND" ? 404 : result.error === "IN_USE" ? 409 : 400;
    return { ok: false as const, error: result.error, status };
  }
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: `taskType.${change.action}`,
    entityType: "taskType",
    entityId: result.id,
    message: "עדכון סוגי משימות",
  });
  return { ok: true as const, id: result.id, types: result.types };
}

import { writeActivity } from "@/lib/admin/activity";
import { notifyManagers } from "@/lib/admin/notify";
import { canCreateTask, canManageTasks } from "@/lib/admin/task-write-rules";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { sanitizeClientTypes } from "@/lib/clients/client-types";
import { getAdminDb } from "@/lib/firebase/admin";
import { clientDocPath, clientsPath, projectDocPath, projectsPath, taskDocPath } from "@/lib/firebase/paths";

/**
 * Small writes the task window and the work log need, open to anyone who may create
 * tasks: add a client, set its types, add a project in place. Managers' OK on what
 * employees added is a review flag only — nothing waits for it.
 */

type Result = { ok: true; id: string; [key: string]: unknown } | { ok: false; error: string; status: number };

function text(value: unknown, max = 120) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function canManageProjects(actor: ServerActor) {
  return actorCan(actor, "projects.manage") || actor.isOwnerOrManager || actor.isSuperAdmin;
}

const same = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

export async function createClient(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  if (!canCreateTask(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const name = text(data.name);
  if (!name) return { ok: false, error: "NAME_REQUIRED", status: 400 };
  const db = getAdminDb();
  const existing = await db.collection(clientsPath(actor.businessId)).select("name").get();
  const match = existing.docs.find((docSnap) => same(String(docSnap.get("name") ?? ""), name));
  // Same name again just picks the existing client.
  if (match) return { ok: true, id: match.id, name: String(match.get("name")), existed: true };
  const ref = db.collection(clientsPath(actor.businessId)).doc();
  const now = new Date();
  await ref.set({
    businessId: actor.businessId,
    name,
    phone: null,
    email: null,
    taxId: null,
    address: null,
    clientTypes: sanitizeClientTypes(data.clientTypes),
    createdByEmployee: !canManageTasks(actor),
    createdByUserId: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  await writeActivity({ businessId: actor.businessId, actorUserId: actor.uid, action: "createClient", entityType: "client", entityId: ref.id, message: `נוסף לקוח: ${name}` });
  return { ok: true, id: ref.id, name };
}

export async function setClientTypes(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  if (!canCreateTask(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const clientId = text(data.clientId, 128);
  if (!clientId) return { ok: false, error: "MISSING_ID", status: 400 };
  const ref = getAdminDb().doc(clientDocPath(actor.businessId, clientId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const clientTypes = sanitizeClientTypes(data.clientTypes);
  await ref.set({ clientTypes, updatedAt: new Date() }, { merge: true });
  return { ok: true, id: clientId, clientTypes };
}

export async function createProjectInline(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  if (!canCreateTask(actor) && !canManageProjects(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const name = text(data.name);
  if (!name) return { ok: false, error: "NAME_REQUIRED", status: 400 };
  const db = getAdminDb();
  const projects = await db.collection(projectsPath(actor.businessId)).select("name").get();
  if (projects.docs.some((docSnap) => same(String(docSnap.get("name") ?? ""), name))) {
    return { ok: false, error: "DUPLICATE_PROJECT", status: 409 };
  }
  let clientId = text(data.clientId, 128) || null;
  let clientName = text(data.clientName);
  if (clientId) {
    const client = await db.doc(clientDocPath(actor.businessId, clientId)).get();
    if (client.exists) clientName = text(client.data()?.name) || clientName;
    else clientId = null;
  }
  const needsManagerReview = !canManageProjects(actor);
  const ref = db.collection(projectsPath(actor.businessId)).doc();
  const now = new Date();
  await ref.set({
    businessId: actor.businessId,
    name,
    clientName,
    clientId,
    description: "",
    status: "ACTIVE",
    isActive: true,
    departmentId: null,
    managerEmployeeId: null,
    categoryId: null,
    categoryName: null,
    category: null,
    startDate: null,
    dueDate: null,
    progress: 0,
    color: "BLUE",
    seedKey: null,
    needsManagerReview,
    createdByEmployeeId: actor.employeeId ?? null,
    createdBy: actor.uid,
    createdByUserId: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  await writeActivity({ businessId: actor.businessId, actorUserId: actor.uid, action: "createProject", entityType: "project", entityId: ref.id, message: `נוצר פרויקט: ${name}` });
  if (needsManagerReview) {
    await notifyManagers({
      businessId: actor.businessId,
      skipUserIds: [actor.uid],
      title: "פרויקט חדש ממתין לאישור מנהל",
      body: name,
      href: `/projects/${ref.id}`,
      type: "project.review",
      entityType: "project",
      entityId: ref.id,
      channels: { inApp: true, email: false },
      dedupeKey: `PROJECT_REVIEW:${ref.id}`,
    });
  }
  return { ok: true, id: ref.id, name, clientId, clientName, needsManagerReview };
}

export async function approveProject(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  if (!canManageProjects(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const id = text(data.projectId, 128);
  if (!id) return { ok: false, error: "MISSING_ID", status: 400 };
  const ref = getAdminDb().doc(projectDocPath(actor.businessId, id));
  if (!(await ref.get()).exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  await ref.set({ needsManagerReview: false, reviewedByUserId: actor.uid, reviewedAt: new Date(), updatedAt: new Date() }, { merge: true });
  return { ok: true, id };
}

export async function approveTaskReview(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  if (!canManageTasks(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const id = text(data.taskId, 128);
  if (!id) return { ok: false, error: "MISSING_ID", status: 400 };
  const ref = getAdminDb().doc(taskDocPath(actor.businessId, id));
  if (!(await ref.get()).exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  // Review only: status, team and dates are left exactly as they are.
  await ref.set({ needsManagerReview: false, reviewedByUserId: actor.uid, reviewedAt: new Date(), updatedAt: new Date() }, { merge: true });
  return { ok: true, id };
}

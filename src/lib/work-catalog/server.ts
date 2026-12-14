import { writeActivity } from "@/lib/admin/activity";
import { notifyManagers } from "@/lib/admin/notify";
import { canCreateTask, canManageTasks } from "@/lib/admin/task-write-rules";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { sanitizeClientTypes } from "@/lib/clients/client-types";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  businessDocsPath,
  clientDocPath,
  clientsPath,
  documentsPath,
  movementsPath,
  paymentsPath,
  projectDocPath,
  projectsPath,
  taskDocPath,
  tasksPath,
  workLogsPath,
} from "@/lib/firebase/paths";
import {
  canEditClient,
  countClientUsage,
  isDuplicateClientName,
  isRename,
  usedBy,
  type ClientUsageSources,
  type ClientUseKind,
} from "@/lib/clients/client-usage";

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

// ── Fixing / deleting a client added by mistake ─────────────────────────────

function isClientManager(actor: ServerActor) {
  return actor.isOwnerOrManager || actor.isSuperAdmin;
}

/** Everything that may point at a client, read fresh (only the linking fields). */
async function readClientUsageSources(businessId: string): Promise<ClientUsageSources> {
  const db = getAdminDb();
  const linked = (path: string) => db.collection(path).select("clientId", "clientName").get()
    .then((snap) => snap.docs.map((docSnap) => ({ clientId: docSnap.get("clientId"), clientName: docSnap.get("clientName") })));
  const [tasks, projects, businessDocs, archive, movements, payments, logs] = await Promise.all([
    linked(tasksPath(businessId)),
    linked(projectsPath(businessId)),
    linked(businessDocsPath(businessId)),
    linked(documentsPath(businessId)),
    linked(movementsPath(businessId)),
    linked(paymentsPath(businessId)),
    db.collection(workLogsPath(businessId)).select("entries").get()
      .then((snap) => snap.docs.map((docSnap) => ({ entries: docSnap.get("entries") }))),
  ]);
  return { tasks, projects, workLogs: logs, documents: [...businessDocs, ...archive], movements: [...movements, ...payments] };
}

/**
 * For the client list in the task window: which clients this person may fix or delete,
 * and what still uses each of them (then the buttons are greyed out with the reason).
 */
export async function clientUsage(actor: ServerActor): Promise<Result> {
  if (!canCreateTask(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  const db = getAdminDb();
  const clientsSnap = await db.collection(clientsPath(actor.businessId)).select("name", "createdByUserId").get();
  const editable = clientsSnap.docs.filter((docSnap) => canEditClient({
    isManager: isClientManager(actor),
    actorUid: actor.uid,
    createdByUserId: docSnap.get("createdByUserId"),
  }));
  if (!editable.length) return { ok: true, id: actor.businessId, clients: [] };
  const sources = await readClientUsageSources(actor.businessId);
  const clients = editable.map((docSnap) => {
    const name = String(docSnap.get("name") ?? "");
    return { clientId: docSnap.id, name, usedBy: usedBy(countClientUsage({ id: docSnap.id, name }, sources)) };
  });
  return { ok: true, id: actor.businessId, clients };
}

type ClientGuard =
  | { ok: true; ref: FirebaseFirestore.DocumentReference; name: string }
  | { ok: false; error: string; status: number; name?: string; usedBy?: ClientUseKind[] };

/** Permission + "nothing uses it" — checked right before the write. */
async function guardClientChange(actor: ServerActor, clientId: string, checkUsage: boolean): Promise<ClientGuard> {
  if (!canCreateTask(actor)) return { ok: false, error: "FORBIDDEN", status: 403 };
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(clientId)) return { ok: false, error: "MISSING_ID", status: 400 };
  const ref = getAdminDb().doc(clientDocPath(actor.businessId, clientId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const name = String(snap.get("name") ?? "");
  if (!canEditClient({ isManager: isClientManager(actor), actorUid: actor.uid, createdByUserId: snap.get("createdByUserId") })) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  if (checkUsage) {
    const uses = usedBy(countClientUsage({ id: clientId, name }, await readClientUsageSources(actor.businessId)));
    if (uses.length) return { ok: false, error: "CLIENT_IN_USE", status: 409, name, usedBy: uses };
  }
  return { ok: true, ref, name };
}

function guardFailure(guard: Extract<ClientGuard, { ok: false }>): Result {
  return { ok: false, error: guard.error, status: guard.status, ...(guard.usedBy ? { name: guard.name, usedBy: guard.usedBy } : {}) } as Result;
}

/** Fix a client's name and types. A real rename is allowed only while nothing uses the client. */
export async function updateClient(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  const clientId = text(data.clientId, 128);
  const name = text(data.name);
  if (!name) return { ok: false, error: "NAME_REQUIRED", status: 400 };
  const first = await guardClientChange(actor, clientId, false);
  if (!first.ok) return guardFailure(first);
  const renaming = isRename(first.name, name);
  if (renaming) {
    const all = await getAdminDb().collection(clientsPath(actor.businessId)).select("name").get();
    if (isDuplicateClientName(name, clientId, all.docs.map((docSnap) => ({ id: docSnap.id, name: docSnap.get("name") })))) {
      return { ok: false, error: "DUPLICATE_NAME", status: 409 };
    }
  }
  const guard = renaming ? await guardClientChange(actor, clientId, true) : first;
  if (!guard.ok) return guardFailure(guard);
  const clientTypes = sanitizeClientTypes(data.clientTypes);
  await guard.ref.set({ name, clientTypes, updatedAt: new Date(), updatedByUserId: actor.uid }, { merge: true });
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "updateClient",
    entityType: "client",
    entityId: clientId,
    message: renaming ? `שם לקוח תוקן: ${guard.name} ← ${name}` : `עודכן סוג לקוח: ${name}`,
  });
  return { ok: true, id: clientId, name, clientTypes };
}

/** Delete a client added by mistake — only while nothing uses it. */
export async function deleteClient(actor: ServerActor, data: Record<string, unknown>): Promise<Result> {
  const clientId = text(data.clientId, 128);
  const guard = await guardClientChange(actor, clientId, true);
  if (!guard.ok) return guardFailure(guard);
  await guard.ref.delete();
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "deleteClient",
    entityType: "client",
    entityId: clientId,
    message: `נמחק לקוח: ${guard.name}`,
  });
  return { ok: true, id: clientId };
}

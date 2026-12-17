/**
 * "הפיכה ללקוח": turns a lead into a client (or links it to an existing one), and optionally
 * stores a quote, opens a project with starting tasks and sets who handles the client.
 * Everything is checked before anything is written.
 */
import { writeActivity } from "@/lib/admin/activity";
import { dateTimeInZone } from "@/lib/admin/meeting-time";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { notifyManagers } from "@/lib/admin/notify";
import { upsertTask } from "@/lib/admin/task-write";
import { canCreateTask } from "@/lib/admin/task-write-rules";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { isMeetingKind } from "@/lib/crm/lead-actions";
import {
  fillEmptyClientFields,
  findSimilarClients,
  mergeAssigned,
  readConvertInput,
  type ConvertInput,
} from "@/lib/crm/lead-convert";
import { toLead } from "@/lib/crm/lead-rules";
import { actorName, addLeadActivity, canManageLeads, listActionsOfLead, refreshLeadNextStep } from "@/lib/crm/lead-store";
import { getAdminDb } from "@/lib/firebase/admin";
import { getAdminBucket } from "@/lib/firebase/admin-storage";
import {
  businessDocPath,
  businessDocumentDocPath,
  clientDocPath,
  clientsPath,
  departmentCategoryDocPath,
  documentDocPath,
  documentsPath,
  employeeDocPath,
  leadActionDocPath,
  leadDocPath,
  meetingDocPath,
  projectsPath,
} from "@/lib/firebase/paths";
import type { Lead, LeadAction } from "@/types/lead";

type Failure = { ok: false; error: string; status: number; [key: string]: unknown };
const fail = (error: string, status: number, extra: Record<string, unknown> = {}): Failure => ({ ok: false, error, status, ...extra });

/** Max size of an uploaded quote (PDF / Word / image). */
export const MAX_QUOTE_BYTES = 15 * 1024 * 1024;
const QUOTE_TYPES = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/(png|jpe?g|webp|heic|heif|gif))$/i;

export function isAllowedQuoteFile(file: { type: string; name: string }) {
  return QUOTE_TYPES.test(file.type) || /\.(pdf|docx?|png|jpe?g|webp|heic|gif)$/i.test(file.name);
}

function canManageProjects(actor: ServerActor) {
  return actorCan(actor, "projects.manage") || actor.isOwnerOrManager || actor.isSuperAdmin;
}

function canSeeDocuments(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "documents.view") || actorCan(actor, "documents.manage");
}

function safeName(name: string) {
  return name.replace(/[^\w.֐-׿؀-ۿ-]+/g, "-").slice(0, 80) || "file";
}

/** Similar clients, for the wizard's duplicate check (by phone / ח.פ / name). */
export async function similarClientsForLead(actor: ServerActor, input: { name?: string; phone?: string; taxId?: string }) {
  if (!canManageLeads(actor)) return fail("FORBIDDEN", 403);
  const snap = await getAdminDb().collection(clientsPath(actor.businessId)).select("name", "phone", "taxId", "email").get();
  const clients = snap.docs.map((doc) => ({
    id: doc.id,
    name: String(doc.get("name") ?? ""),
    phone: (doc.get("phone") as string | null) ?? null,
    taxId: (doc.get("taxId") as string | null) ?? null,
    email: (doc.get("email") as string | null) ?? null,
  }));
  const matches = findSimilarClients(clients, input).slice(0, 10);
  return { ok: true as const, matches: matches.map((match) => ({ ...match.client, reasons: match.reasons })) };
}

type Prepared = {
  lead: Lead;
  input: ConvertInput;
  existingClient: Record<string, unknown> | null;
  category: { name: string; departmentId: string | null } | null;
  needsReview: boolean;
};

async function prepare(actor: ServerActor, leadId: string, raw: unknown, file: File | null): Promise<{ ok: true; value: Prepared } | Failure> {
  if (!canManageLeads(actor)) return fail("FORBIDDEN", 403);
  const parsed = readConvertInput(raw);
  if (!parsed.ok) return fail(parsed.error, 400);
  const input = parsed.input;
  const db = getAdminDb();

  const leadSnap = await db.doc(leadDocPath(actor.businessId, leadId)).get();
  if (!leadSnap.exists) return fail("NOT_FOUND", 404);
  const lead = toLead(leadSnap.id, leadSnap.data()!);
  if (lead.clientId) return fail("ALREADY_CONVERTED", 409, { clientId: lead.clientId });

  let existingClient: Record<string, unknown> | null = null;
  if (input.client.existingId) {
    const snap = await db.doc(clientDocPath(actor.businessId, input.client.existingId)).get();
    if (!snap.exists) return fail("CLIENT_NOT_FOUND", 404);
    existingClient = snap.data() ?? {};
  } else if (!input.ignoreDuplicates) {
    const similar = await similarClientsForLead(actor, { name: input.client.name, phone: input.client.phone, taxId: input.client.taxId });
    if (similar.ok && similar.matches.length) return fail("SIMILAR_CLIENTS", 409, { matches: similar.matches });
  }

  if (input.quote?.kind === "upload") {
    if (!file || file.size === 0) return fail("FILE_REQUIRED", 400);
    if (file.size > MAX_QUOTE_BYTES) return fail("FILE_TOO_LARGE", 400);
    if (!isAllowedQuoteFile(file)) return fail("FILE_TYPE", 400);
  } else if (input.quote) {
    if (!canSeeDocuments(actor)) return fail("FORBIDDEN", 403);
    const path = input.quote.kind === "document" ? documentDocPath(actor.businessId, input.quote.id) : businessDocumentDocPath(actor.businessId, input.quote.id);
    if (!(await db.doc(path).get()).exists) return fail("QUOTE_NOT_FOUND", 404);
  }

  let category: Prepared["category"] = null;
  let needsReview = false;
  if (input.project) {
    if (!canCreateTask(actor) && !canManageProjects(actor)) return fail("FORBIDDEN_PROJECT", 403);
    needsReview = !canManageProjects(actor);
    const projects = await db.collection(projectsPath(actor.businessId)).select("name").get();
    const name = input.project.name.toLowerCase();
    if (projects.docs.some((doc) => String(doc.get("name") ?? "").trim().toLowerCase() === name)) return fail("DUPLICATE_PROJECT", 409);
    if (input.project.categoryId) {
      const snap = await db.doc(departmentCategoryDocPath(actor.businessId, input.project.categoryId)).get();
      if (!snap.exists || snap.data()?.isActive === false) return fail("INVALID_CATEGORY", 400);
      category = { name: String(snap.data()?.name ?? ""), departmentId: (snap.data()?.departmentId as string | undefined) || null };
    }
  }
  if (input.tasks.length && !canCreateTask(actor)) return fail("FORBIDDEN_TASKS", 403);
  if (input.tasks.length && !input.project) return fail("TASKS_NEED_PROJECT", 400);

  // Employees named on the client / project / tasks must exist.
  const employeeIds = new Set([
    ...input.assignedEmployeeIds,
    ...(input.project?.managerEmployeeId ? [input.project.managerEmployeeId] : []),
    ...input.tasks.map((task) => task.assigneeId).filter((id): id is string => Boolean(id)),
  ]);
  for (const id of employeeIds) {
    if (!(await db.doc(employeeDocPath(actor.businessId, id)).get()).exists) return fail("EMPLOYEE_NOT_FOUND", 400);
  }
  return { ok: true, value: { lead, input, existingClient, category, needsReview } };
}

function planStepTitle(action: LeadAction, typeLabel: string) {
  return [typeLabel, action.note.replace(/\s+/g, " ").slice(0, 120)].filter(Boolean).join(" · ");
}

/**
 * Turns the lead into a client. `file` is the uploaded quote (when quote.kind = "upload").
 * `typeLabel` names an action type for the tasks made from open steps.
 */
export async function convertLeadToClient(
  actor: ServerActor,
  leadId: string,
  raw: unknown,
  file: File | null,
  typeLabel: (typeId: string) => string = (id) => id,
) {
  const prepared = await prepare(actor, leadId, raw, file);
  if (!prepared.ok) return prepared;
  const { lead, input, existingClient, category, needsReview } = prepared.value;
  const db = getAdminDb();
  const now = new Date();
  const byName = await actorName(actor);

  // ---- client
  let clientId: string;
  let clientName: string;
  if (input.client.existingId && existingClient) {
    clientId = input.client.existingId;
    clientName = String(existingClient.name ?? input.client.name);
    await db.doc(clientDocPath(actor.businessId, clientId)).set({
      ...fillEmptyClientFields(existingClient, input.client),
      ...(existingClient.leadId ? {} : { leadId: lead.id }),
      assignedEmployeeIds: mergeAssigned(existingClient.assignedEmployeeIds, input.assignedEmployeeIds),
      ...(input.client.clientTypes.length ? { clientTypes: [...new Set([...(Array.isArray(existingClient.clientTypes) ? existingClient.clientTypes as string[] : []), ...input.client.clientTypes])] } : {}),
      updatedAt: now,
    }, { merge: true });
  } else {
    const ref = db.collection(clientsPath(actor.businessId)).doc();
    clientId = ref.id;
    clientName = input.client.name;
    await ref.set({
      businessId: actor.businessId,
      name: input.client.name,
      phone: input.client.phone || null,
      email: input.client.email || null,
      taxId: input.client.taxId || null,
      address: input.client.address || null,
      contactName: input.client.contactName || null,
      category: input.client.category || null,
      industry: input.client.industry || null,
      notes: input.client.notes || null,
      clientTypes: input.client.clientTypes,
      assignedEmployeeIds: input.assignedEmployeeIds,
      leadId: lead.id,
      createdByEmployee: !(actor.isOwnerOrManager || actor.isSuperAdmin),
      createdByUserId: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
    await writeActivity({ businessId: actor.businessId, actorUserId: actor.uid, action: "createClient", entityType: "client", entityId: clientId, message: `נוסף לקוח מליד: ${clientName}`, meta: { leadId: lead.id } });
  }

  // ---- project
  let projectId: string | null = null;
  if (input.project) {
    const ref = db.collection(projectsPath(actor.businessId)).doc();
    projectId = ref.id;
    await ref.set({
      businessId: actor.businessId,
      name: input.project.name,
      clientName,
      clientId,
      leadId: lead.id,
      description: input.project.description,
      status: "ACTIVE",
      isActive: true,
      departmentId: category?.departmentId ?? null,
      managerEmployeeId: input.project.managerEmployeeId,
      categoryId: input.project.categoryId || null,
      categoryName: category?.name || null,
      category: category?.name || null,
      startDate: input.project.startDate,
      dueDate: null,
      progress: 0,
      color: "BLUE",
      seedKey: null,
      needsManagerReview: needsReview,
      createdByEmployeeId: actor.employeeId ?? null,
      createdBy: actor.uid,
      createdByUserId: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
    await writeActivity({ businessId: actor.businessId, actorUserId: actor.uid, action: "createProject", entityType: "project", entityId: projectId, message: `נוצר פרויקט מליד: ${input.project.name}`, meta: { leadId: lead.id, clientId } });
    if (needsReview) {
      await notifyManagers({
        businessId: actor.businessId,
        skipUserIds: [actor.uid],
        title: "פרויקט חדש ממתין לאישור מנהל",
        body: input.project.name,
        href: `/projects/${projectId}`,
        type: "project.review",
        entityType: "project",
        entityId: projectId,
        channels: { inApp: true, email: false },
        dedupeKey: `PROJECT_REVIEW:${projectId}`,
      }).catch(() => undefined);
    }
  }

  // ---- starting tasks (through the normal task write: same rules and notifications)
  const taskIds: string[] = [];
  const taskErrors: string[] = [];
  for (const task of input.tasks) {
    const result = await upsertTask({
      actor,
      businessId: actor.businessId,
      data: {
        title: task.title,
        taskType: task.taskType,
        projectId,
        clientId,
        clientName,
        assigneeId: task.assigneeId,
        startDate: task.date,
        scheduledDate: task.date,
        startTime: task.startTime,
        endTime: task.endTime,
        estimatedHours: task.estimatedHours,
      },
    });
    if (result.ok) taskIds.push(result.id);
    else taskErrors.push(result.error);
  }

  // ---- quote
  let documentId: string | null = null;
  const quote = input.quote;
  if (quote?.kind === "upload") {
    if (!file) throw new Error("FILE_REQUIRED");
    const ref = db.collection(documentsPath(actor.businessId)).doc();
    const storagePath = `businesses/${actor.businessId}/documents/${ref.id}/${safeName(file.name)}`;
    await getAdminBucket().file(storagePath).save(Buffer.from(await file.arrayBuffer()), {
      contentType: file.type || "application/octet-stream",
      resumable: false,
    });
    await ref.set({
      businessId: actor.businessId,
      name: file.name,
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      size: file.size,
      storagePath,
      url: null,
      projectId,
      clientId,
      clientName,
      leadId: lead.id,
      category: "QUOTE",
      note: "",
      uploadedByUserId: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
    documentId = ref.id;
    await writeActivity({ businessId: actor.businessId, actorUserId: actor.uid, action: "uploadDocument", entityType: "document", entityId: ref.id, message: `הועלתה הצעת מחיר: ${file.name}` });
  } else if (quote) {
    const path = quote.kind === "document" ? documentDocPath(actor.businessId, quote.id) : businessDocumentDocPath(actor.businessId, quote.id);
    const snap = await db.doc(path).get();
    const data = snap.data() ?? {};
    await db.doc(path).set({
      clientId,
      clientName,
      leadId: lead.id,
      ...(projectId && !data.projectId ? { projectId } : {}),
      updatedAt: now,
    }, { merge: true });
    documentId = quote.id;
  }

  // ---- open follow-up steps: cancelled, or handed to the client
  const businessSnap = await db.doc(businessDocPath(actor.businessId)).get();
  const timezone = typeof businessSnap.data()?.timezone === "string" && businessSnap.data()!.timezone ? String(businessSnap.data()!.timezone) : DEFAULT_TIMEZONE;
  const planned = (await listActionsOfLead(actor.businessId, lead.id)).filter((action) => action.status === "PLANNED");
  for (const action of planned) {
    const ref = db.doc(leadActionDocPath(actor.businessId, action.id));
    if (input.openSteps === "transfer") {
      if (isMeetingKind(action.kind) && action.meetingId) {
        // The meeting stays in the calendar, now the client's (and the project's).
        await db.doc(meetingDocPath(actor.businessId, action.meetingId)).set({ clientId, clientName, ...(projectId ? { projectId } : {}), updatedAt: now }, { merge: true });
      } else if (canCreateTask(actor)) {
        const when = action.at ? dateTimeInZone(action.at, timezone) : null;
        const task = await upsertTask({
          actor,
          businessId: actor.businessId,
          data: {
            title: planStepTitle(action, typeLabel(action.typeId)) || typeLabel(action.typeId),
            projectId,
            clientId,
            clientName,
            assigneeId: action.assigneeEmployeeId,
            startDate: when?.date ?? null,
            scheduledDate: when?.date ?? null,
            startTime: when?.time ?? null,
            description: action.note,
          },
        });
        if (task.ok) taskIds.push(task.id);
      }
      await ref.set({ status: "DONE", doneAt: now, doneNote: "הועבר ללקוח", clientId, updatedAt: now }, { merge: true });
    } else {
      await ref.set({ status: "CANCELLED", updatedAt: now }, { merge: true });
      if (action.meetingId) {
        await db.doc(meetingDocPath(actor.businessId, action.meetingId)).set({ status: "CANCELLED", updatedAt: now }, { merge: true });
      }
    }
  }

  // ---- the lead: won + linked
  await db.doc(leadDocPath(actor.businessId, lead.id)).set({
    status: "WON",
    clientId,
    convertedAt: now,
    nextFollowUpAt: null,
    updatedAt: now,
  }, { merge: true });
  if (lead.status !== "WON") {
    await addLeadActivity(actor.businessId, lead.id, { type: "STATUS", status: "WON", byUserId: actor.uid, byName, at: now });
  }
  await addLeadActivity(actor.businessId, lead.id, { type: "CONVERTED", note: clientName, byUserId: actor.uid, byName, at: now });
  await refreshLeadNextStep(actor.businessId, lead.id, now);
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "convertLead",
    entityType: "lead",
    entityId: lead.id,
    message: `ליד הפך ללקוח: ${lead.name || lead.phone} → ${clientName}`,
    meta: { clientId, projectId, documentId, taskCount: taskIds.length },
  });

  return { ok: true as const, clientId, clientName, projectId, taskIds, taskErrors, documentId, needsManagerReview: needsReview };
}

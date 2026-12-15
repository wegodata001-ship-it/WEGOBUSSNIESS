import { notifyEmployees, notifyManagers, notifyUnpaidOnComplete, notifyUsers, taskHref } from "@/lib/admin/notify";
import { canSetTaskPrice } from "@/lib/finance/access";
import { parseMoney } from "@/lib/finance/money";
import { readBusinessVatRate } from "@/lib/admin/payment-write";
import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import {
  calculateEnteredPriceWithVat,
  paymentStatusFor,
  remainingBalance,
  resolveProjectBaseVatMode,
} from "@/lib/finance/vat";
import { writeTaskActivity } from "@/lib/admin/task-activity";
import { canChangeWorkStatus } from "@/lib/admin/task-access";
import { normalizeTaskTeam, taskParticipantIds } from "@/lib/admin/task-team";
import { isWorkStatusBlockedByApproval } from "@/lib/admin/task-status-access";
import type { ServerActor } from "@/lib/auth/server-actor";
import { isDateOnly, isTimeOnly } from "@/lib/dates/format";
import { getAdminDb } from "@/lib/firebase/admin";
import { repeatingStatusPatch } from "@/lib/tasks/occurrence-server";
import { ensureTaskTemplate } from "@/lib/admin/task-template-write";
import { isCompletedTaskStatus } from "@/lib/admin/project-progress";
import { syncProjectProgressFromTasks } from "@/lib/admin/project-progress-sync";
import { canonicalTaskStatus, taskCompletionPatch } from "@/lib/admin/task-completion";
import { canCreateTask, canEditTaskDoc, canManageTasks, resolveTaskCreateStatus } from "@/lib/admin/task-write-rules";
import { clientDocPath, departmentDocPath, employeeDocPath, projectDocPath, taskDocPath, tasksPath } from "@/lib/firebase/paths";
import { sanitizeRepeat } from "@/lib/tasks/recurrence";
import { sanitizeTaskTypeId } from "@/lib/tasks/task-types";
import { beforeDoneFields, undoDonePlan } from "@/lib/tasks/undo-done";
import { businessToday } from "@/lib/tasks/occurrence-server";
import { canEditTaskTimes, readTimesEdit, timesEditPatch, type TimesEditError } from "@/lib/tasks/task-schedule";
import { FieldValue } from "firebase-admin/firestore";
import { isPendingApproval, type TaskStatus } from "@/types/task";

export type TaskWriteError = "FORBIDDEN" | "TASK_FIELDS" | "MISSING_ID" | "NOT_FOUND" | "INVALID_PROJECT" | "INVALID_DEPARTMENT";

export type TaskWriteResult =
  | { ok: true; id: string }
  | { ok: false; error: TaskWriteError; status: number };

export { canCreateTask, canEditTaskDoc, canManageTasks } from "@/lib/admin/task-write-rules";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function nullable(value: unknown) {
  const next = text(value);
  return next || null;
}

function numberOrNull(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function dateOrNull(value: unknown) {
  const next = nullable(value);
  return next && isDateOnly(next) ? next : null;
}

function timeOrNull(value: unknown) {
  const next = nullable(value);
  return next && isTimeOnly(next) ? next : null;
}

export async function upsertTask(input: {
  actor: ServerActor;
  businessId: string;
  taskId?: string;
  data: Record<string, unknown>;
}): Promise<TaskWriteResult> {
  const { actor, businessId, data } = input;
  const isUpdate = Boolean(input.taskId);
  const db = getAdminDb();
  const now = new Date();

  if (!isUpdate && !canCreateTask(actor)) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }

  const existingSnap = isUpdate ? await db.doc(taskDocPath(businessId, input.taskId!)).get() : null;
  if (isUpdate && !existingSnap?.exists) {
    return { ok: false, error: "NOT_FOUND", status: 404 };
  }
  const existing = existingSnap?.data() ?? {};
  if (isUpdate && isTaskSoftDeleted(existing)) {
    return { ok: false, error: "NOT_FOUND", status: 404 };
  }
  if (isUpdate && !canEditTaskDoc(actor, existing)) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }

  const projectId = nullable(data.projectId);
  let projectData: Record<string, unknown> | null = null;
  if (projectId) {
    const project = await db.doc(projectDocPath(businessId, projectId)).get();
    if (!project.exists) return { ok: false, error: "INVALID_PROJECT", status: 400 };
    projectData = project.data() ?? {};
  }

  // "למי?" — the client. Sent by the new task window; older callers send none, and then
  // the stored value is kept (or taken from the project on create).
  const clientPatch: Record<string, unknown> = {};
  if (data.clientId !== undefined || data.clientName !== undefined || !isUpdate) {
    let clientId = nullable(data.clientId);
    let clientName = nullable(data.clientName);
    if (clientId) {
      const client = await db.doc(clientDocPath(businessId, clientId)).get();
      if (client.exists) clientName = text(client.data()?.name) || clientName;
      else clientId = null;
    }
    if (!clientId && !clientName && projectData) {
      clientId = nullable(projectData.clientId);
      clientName = nullable(projectData.clientName);
    }
    clientPatch.clientId = clientId;
    clientPatch.clientName = clientName;
  }
  const repeatPatch = data.repeat !== undefined ? { repeat: sanitizeRepeat(data.repeat) } : {};
  const departmentId = nullable(data.departmentId);
  if (departmentId) {
    const department = await db.doc(departmentDocPath(businessId, departmentId)).get();
    if (!department.exists) return { ok: false, error: "INVALID_DEPARTMENT", status: 400 };
  }

  const isCreator = isUpdate && text(existing.createdByUserId) === actor.uid;
  const canAssignTeam = canManageTasks(actor) || !isUpdate || isCreator;
  const existingTeam = normalizeTaskTeam(existing);
  const incomingTeam = normalizeTaskTeam({
    assigneeId: data.assigneeId,
    collaboratorIds: data.collaboratorIds,
    assigneeEmployeeId: data.assigneeEmployeeId,
    assigneeEmployeeIds: data.assigneeEmployeeIds,
    participantIds: data.participantIds,
  });
  // Managers/owners: empty team stays empty (no auto-assign).
  // Employees creating a task: empty team means the creator alone.
  let team = canAssignTeam ? incomingTeam : existingTeam;
  if (
    !isUpdate
    && !canManageTasks(actor)
    && !team.assigneeId
    && team.collaboratorIds.length === 0
    && actor.employeeId
  ) {
    team = normalizeTaskTeam({ assigneeId: actor.employeeId, collaboratorIds: [] });
  }

  const participantIds = team.assigneeId ? [team.assigneeId, ...team.collaboratorIds] : team.collaboratorIds;
  for (const employeeId of participantIds) {
    const employee = await db.doc(employeeDocPath(businessId, employeeId)).get();
    if (!employee.exists) return { ok: false, error: "TASK_FIELDS", status: 400 };
  }

  const title = text(data.title);
  if (!title) return { ok: false, error: "TASK_FIELDS", status: 400 };

  let templateId = nullable(data.templateId);
  if (data.saveToLibrary === true) {
    templateId = await ensureTaskTemplate({
      businessId,
      title,
      description: text(data.libraryDescription ?? data.description),
      taskType: sanitizeTaskTypeId(text(data.taskType) || text(data.type)),
      departmentId,
    });
  }

  const requestedStatus = text(data.status);
  const existingStatus = text(existing.status);
  let status: TaskStatus;
  if (!isUpdate) {
    // Self-created tasks (employees) save as work status directly — no manager approval gate.
    status = resolveTaskCreateStatus({
      canManage: canManageTasks(actor),
      requestedStatus,
    });
  } else if (!canManageTasks(actor) && isPendingApproval(existingStatus as TaskStatus)) {
    // Preserve legacy pending rows; do not silently clear them on unrelated edits.
    status = "PENDING_APPROVAL";
  } else if (requestedStatus && canManageTasks(actor)) {
    status = (requestedStatus === "DONE" ? "COMPLETED" : requestedStatus) as TaskStatus;
  } else {
    status = (existingStatus || "TODO") as TaskStatus;
  }

  const completion = {
    ...taskCompletionPatch({
      previousStatus: existingStatus,
      nextStatus: status,
      actorUserId: actor.uid,
      now,
    }),
    ...(isUpdate ? beforeDoneFields(existing, status) : {}),
  };

  let billingPatch: Record<string, unknown> = {};
  if (canSetTaskPrice(actor) && (data.billingMode !== undefined || data.priceBeforeVat !== undefined || data.priceVatMode !== undefined || data.vatMode !== undefined)) {
    const mode = data.billingMode !== undefined
      ? (text(data.billingMode) === "BILLABLE" ? "BILLABLE" as const : "INCLUDED" as const)
      : (text(existing.billingMode) === "BILLABLE" || typeof existing.priceIncludingVat === "number" ? "BILLABLE" as const : "INCLUDED" as const);

    if (mode === "INCLUDED") {
      billingPatch = {
        billingMode: "INCLUDED",
        priceBeforeVat: null,
        vatRate: null,
        vatAmount: null,
        priceIncludingVat: null,
        priceVatMode: "EXCLUDING_VAT",
        balanceDue: null,
        paymentStatus: null,
        // Keep paidAmount history if any payments existed; balance cleared.
      };
    } else {
      const vatMode = data.priceVatMode !== undefined || data.vatMode !== undefined
        ? resolveProjectBaseVatMode(data.priceVatMode ?? data.vatMode)
        : resolveProjectBaseVatMode(existing.priceVatMode);
      const enteredRaw = data.priceBeforeVat !== undefined
        ? parseMoney(data.priceBeforeVat)
        : (() => {
          // Re-open legacy / stored amount for recalc when only vatMode changes.
          const storedMode = resolveProjectBaseVatMode(existing.priceVatMode);
          if (storedMode === "INCLUDING_VAT" && typeof existing.priceIncludingVat === "number") {
            return existing.priceIncludingVat;
          }
          return typeof existing.priceBeforeVat === "number" ? existing.priceBeforeVat : null;
        })();
      if (enteredRaw !== null && enteredRaw >= 0) {
        const vatRate = await readBusinessVatRate(businessId);
        const calc = calculateEnteredPriceWithVat(enteredRaw, vatRate, vatMode);
        const paidAmount = typeof existing.paidAmount === "number" ? existing.paidAmount : 0;
        billingPatch = {
          billingMode: "BILLABLE",
          priceBeforeVat: calc.priceBeforeVat,
          vatRate: calc.vatRate,
          vatAmount: calc.vatAmount,
          priceIncludingVat: calc.priceIncludingVat,
          priceVatMode: calc.vatMode,
          paidAmount,
          balanceDue: remainingBalance(calc.priceIncludingVat, paidAmount),
          paymentStatus: paymentStatusFor(paidAmount, calc.priceIncludingVat),
        };
      } else {
        billingPatch = {
          billingMode: "BILLABLE",
          priceVatMode: vatMode,
        };
      }
    }
  }

  const payload = {
    businessId,
    title,
    description: text(data.description),
    ...completion,
    priority: text(data.priority) === "MEDIUM" ? "NORMAL" : text(data.priority) || "NORMAL",
    assigneeId: team.assigneeId,
    collaboratorIds: team.collaboratorIds,
    assigneeEmployeeId: team.assigneeId,
    assigneeEmployeeIds: participantIds,
    participantIds,
    departmentId,
    projectId,
    estimatedHours: numberOrNull(data.estimatedHours),
    startDate: dateOrNull(data.startDate),
    dueDate: dateOrNull(data.dueDate),
    scheduledDate: dateOrNull(data.scheduledDate) ?? dateOrNull(data.startDate),
    startTime: timeOrNull(data.startTime),
    endTime: timeOrNull(data.endTime),
    color: text(data.color) || "BLUE",
    // An update that sends no type keeps the stored one (older callers send none).
    taskType: data.taskType === undefined && data.type === undefined && isUpdate
      ? sanitizeTaskTypeId(existing.taskType ?? existing.type)
      : sanitizeTaskTypeId(text(data.taskType) || text(data.type)),
    statusId: nullable(data.statusId) ?? (typeof existing.statusId === "string" ? existing.statusId : status),
    templateId,
    createdByEmployeeId: isUpdate
      ? (typeof existing.createdByEmployeeId === "string" ? existing.createdByEmployeeId : actor.employeeId)
      : actor.employeeId,
    updatedAt: now,
    ...clientPatch,
    ...repeatPatch,
    ...billingPatch,
  };

  const ref = isUpdate
    ? db.doc(taskDocPath(businessId, input.taskId!))
    : db.collection(tasksPath(businessId)).doc();

  const createExtras = payload as Record<string, unknown>;
  await ref.set(isUpdate
    ? payload
    : {
      ...payload,
      seedKey: null,
      actualHours: null,
      commentCount: 0,
      billingMode: createExtras.billingMode ?? "INCLUDED",
      priceVatMode: createExtras.priceVatMode ?? "EXCLUDING_VAT",
      paidAmount: typeof createExtras.paidAmount === "number" ? createExtras.paidAmount : 0,
      paymentIds: [],
      createdByUserId: actor.uid,
      // Employees' tasks are active right away; managers just get to look them over.
      needsManagerReview: !canManageTasks(actor),
      reviewedByUserId: null,
      reviewedAt: null,
      approvedByUserId: null,
      approvedAt: null,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      createdAt: now,
    }, { merge: true });

  const previousProjectId = typeof existing.projectId === "string" ? existing.projectId : null;
  await syncProjectProgressFromTasks(businessId, projectId);
  if (previousProjectId && previousProjectId !== projectId) {
    await syncProjectProgressFromTasks(businessId, previousProjectId);
  }

  const previousIds = new Set(taskParticipantIds({
    assigneeId: existingTeam.assigneeId,
    collaboratorIds: existingTeam.collaboratorIds,
  }));
  const addedIds = participantIds.filter((id) => !previousIds.has(id));
  const removedIds = [...previousIds].filter((id) => !participantIds.includes(id));
  const href = taskHref(ref.id);

  const projectName = projectId
    ? text((await db.doc(projectDocPath(businessId, projectId)).get()).data()?.name)
    : "";
  const taskRows = [
    { label: "משימה", value: title },
    { label: "פרויקט", value: projectName },
    { label: "דדליין", value: dateOrNull(data.dueDate) || dateOrNull(data.scheduledDate) || "" },
    { label: "שעה", value: timeOrNull(data.startTime) || "" },
    { label: "עדיפות", value: text(data.priority) || "NORMAL" },
  ];

  if (!isUpdate && canManageTasks(actor)) {
    if (participantIds.length) {
      // Assignment notice goes only to selected employees — not to owner/managers by role.
      await notifyEmployees({
        businessId,
        employeeIds: participantIds,
        skipUserIds: [actor.uid],
        title: "הוקצתה לך משימה חדשה",
        body: title,
        href,
        type: "task.assigned",
        entityType: "task",
        entityId: ref.id,
        subject: "WEGO BIZ — משימה חדשה הוקצתה לך",
        rows: taskRows,
        dedupeKey: `TASK_ASSIGNED:${ref.id}:${participantIds.join(",")}`,
      });
    }
    await writeTaskActivity({
      businessId,
      taskId: ref.id,
      actorUserId: actor.uid,
      actorEmployeeId: actor.employeeId,
      type: "created",
      message: "יצר/ה את המשימה",
    });
  } else if (!isUpdate) {
    await writeTaskActivity({
      businessId,
      taskId: ref.id,
      actorUserId: actor.uid,
      actorEmployeeId: actor.employeeId,
      type: "created",
      message: "יצר/ה את המשימה",
    });
    // Only legacy/explicit pending submissions notify managers for approval.
    if (isPendingApproval(status)) {
      await notifyManagers({
        businessId,
        skipUserIds: [actor.uid],
        title: "משימה ממתינה לאישור",
        body: title,
        href,
        type: "task.submitted",
        entityType: "task",
        entityId: ref.id,
      });
      await writeTaskActivity({
        businessId,
        taskId: ref.id,
        actorUserId: actor.uid,
        actorEmployeeId: actor.employeeId,
        type: "submitted",
        message: "המשימה נשלחה לאישור",
      });
    }
  } else {
    if (addedIds.length && !isPendingApproval(status)) {
      await notifyEmployees({
        businessId,
        employeeIds: addedIds,
        skipUserIds: [actor.uid],
        title: "משימה חדשה הוקצתה לך",
        body: title,
        href,
        type: "task.assigned",
        entityType: "task",
        entityId: ref.id,
        subject: "WEGO BIZ — משימה חדשה הוקצתה לך",
        rows: taskRows,
        dedupeKey: `TASK_ASSIGNED:${ref.id}:${addedIds.join(",")}`,
      });
    }
    if (removedIds.length) {
      await notifyEmployees({
        businessId,
        employeeIds: removedIds,
        skipUserIds: [actor.uid],
        title: "המשימה הוסרה מהעבודה שלך",
        body: title,
        href,
        type: "task.removed",
        entityType: "task",
        entityId: ref.id,
        dedupeKey: `TASK_REMOVED:${ref.id}:${removedIds.join(",")}`,
      });
    }
    const significant = dateOrNull(data.dueDate) !== (typeof existing.dueDate === "string" ? existing.dueDate : null)
      || timeOrNull(data.startTime) !== (typeof existing.startTime === "string" ? existing.startTime : null)
      || projectId !== (typeof existing.projectId === "string" ? existing.projectId : null)
      || (text(data.priority) || "NORMAL") !== (text(existing.priority) || "NORMAL");
    const remaining = participantIds.filter((id) => !addedIds.includes(id));
    if (significant && remaining.length && canManageTasks(actor)) {
      await notifyEmployees({
        businessId,
        employeeIds: remaining,
        skipUserIds: [actor.uid],
        title: "המשימה שלך עודכנה",
        body: title,
        href,
        type: "task.updated",
        entityType: "task",
        entityId: ref.id,
        rows: taskRows,
        dedupeKey: `TASK_UPDATED:${ref.id}:${now.toISOString().slice(0, 13)}`,
      });
    }
    await writeTaskActivity({
      businessId,
      taskId: ref.id,
      actorUserId: actor.uid,
      actorEmployeeId: actor.employeeId,
      type: "updated",
      message: "עודכנה המשימה",
    });
  }

  return { ok: true, id: ref.id };
}

export async function decideTask(input: {
  actor: ServerActor;
  businessId: string;
  taskId: string;
  action: "approve" | "reject";
  reason?: string;
  data?: Record<string, unknown>;
}): Promise<TaskWriteResult> {
  if (!canManageTasks(input.actor)) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  if (input.action === "approve" && input.data) {
    const updated = await upsertTask({
      actor: input.actor,
      businessId: input.businessId,
      taskId: input.taskId,
      data: { ...input.data, status: "TODO" },
    });
    if (!updated.ok) return updated;
  }

  const db = getAdminDb();
  const ref = db.doc(taskDocPath(input.businessId, input.taskId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const existing = snap.data() ?? {};
  const now = new Date();
  const title = text(existing.title);
  const creatorUserId = text(existing.createdByUserId);
  const participants = taskParticipantIds(existing);

  if (input.action === "approve") {
    await ref.set({
      status: "TODO",
      approvedByUserId: input.actor.uid,
      approvedAt: now,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      updatedAt: now,
    }, { merge: true });
    await writeTaskActivity({
      businessId: input.businessId,
      taskId: input.taskId,
      actorUserId: input.actor.uid,
      actorEmployeeId: input.actor.employeeId,
      type: "approved",
      message: "אישר/ה את המשימה",
    });
    await notifyEmployees({
      businessId: input.businessId,
      employeeIds: participants,
      skipUserIds: [input.actor.uid],
      title: "המשימה אושרה",
      body: title,
      href: taskHref(input.taskId),
      type: "task.approved",
      entityType: "task",
      entityId: input.taskId,
      channels: { inApp: true, email: false },
      dedupeKey: `TASK_APPROVED:${input.taskId}`,
    });
    if (creatorUserId && creatorUserId !== input.actor.uid) {
      await notifyUsers({
        businessId: input.businessId,
        userIds: [creatorUserId],
        skipUserIds: [input.actor.uid],
        title: "המשימה אושרה",
        body: title,
        href: taskHref(input.taskId),
        type: "task.approved",
        entityType: "task",
        entityId: input.taskId,
        channels: { inApp: true, email: false },
      });
    }
  } else {
    await ref.set({
      status: "REJECTED",
      rejectedByUserId: input.actor.uid,
      rejectedAt: now,
      rejectionReason: text(input.reason) || null,
      approvedByUserId: null,
      approvedAt: null,
      updatedAt: now,
    }, { merge: true });
    await writeTaskActivity({
      businessId: input.businessId,
      taskId: input.taskId,
      actorUserId: input.actor.uid,
      actorEmployeeId: input.actor.employeeId,
      type: "rejected",
      message: text(input.reason) ? `דחה/תה את המשימה: ${text(input.reason)}` : "דחה/תה את המשימה",
    });
    if (creatorUserId) {
      await notifyUsers({
        businessId: input.businessId,
        userIds: [creatorUserId],
        skipUserIds: [input.actor.uid],
        title: "המשימה הוחזרה לתיקון",
        body: text(input.reason) ? `${title}\n${text(input.reason)}` : title,
        href: taskHref(input.taskId),
        type: "task.rejected",
        entityType: "task",
        entityId: input.taskId,
        channels: { inApp: true, email: true },
        dedupeKey: `TASK_REJECTED:${input.taskId}`,
      });
    }
  }

  return { ok: true, id: input.taskId };
}

const EMPLOYEE_STATUSES = new Set(["TODO", "IN_PROGRESS", "WAITING", "COMPLETED", "DONE"]);

export async function changeTaskWorkStatus(input: {
  actor: ServerActor;
  businessId: string;
  taskId: string;
  status: string;
  statusId?: string | null;
}): Promise<TaskWriteResult> {
  const db = getAdminDb();
  const ref = db.doc(taskDocPath(input.businessId, input.taskId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const existing = snap.data() ?? {};
  if (!canChangeWorkStatus(input.actor, {
    createdByUserId: text(existing.createdByUserId),
    assigneeId: typeof existing.assigneeId === "string" ? existing.assigneeId : null,
    assigneeEmployeeId: typeof existing.assigneeEmployeeId === "string" ? existing.assigneeEmployeeId : null,
  })) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  const existingStatus = text(existing.status) as TaskStatus;
  // Managers/owners may set work status even while pending approval.
  // Employees cannot bypass PENDING_APPROVAL / REJECTED via this path.
  if (isWorkStatusBlockedByApproval(existingStatus, canManageTasks(input.actor))) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  const next = canonicalTaskStatus(input.status);
  if (!canManageTasks(input.actor) && !EMPLOYEE_STATUSES.has(next)) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  if (next === "CANCELLED" && !canManageTasks(input.actor)) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  const now = new Date();
  const completion = await repeatingStatusPatch({
    db,
    businessId: input.businessId,
    existing,
    nextStatus: next,
    actorUserId: input.actor.uid,
    now,
  }) ?? taskCompletionPatch({
    previousStatus: text(existing.status),
    nextStatus: next,
    actorUserId: input.actor.uid,
    now,
  });
  // Work status only — do not auto-approve finance/hours or mutate legacy approval audit fields.
  await ref.set({
    ...completion,
    ...beforeDoneFields(existing, next),
    statusId: input.statusId === undefined ? (typeof existing.statusId === "string" ? existing.statusId : next) : (input.statusId || next),
    updatedAt: now,
  }, { merge: true });
  await syncProjectProgressFromTasks(input.businessId, typeof existing.projectId === "string" ? existing.projectId : null);
  const wasDone = isCompletedTaskStatus(text(existing.status));
  if (!wasDone && isCompletedTaskStatus(next)) {
    await notifyManagers({
      businessId: input.businessId,
      skipUserIds: [input.actor.uid],
      title: `✓ הושלמה: ${text(existing.title)}`,
      body: text(existing.title),
      href: taskHref(input.taskId),
      type: "task.completed",
      entityType: "task",
      entityId: input.taskId,
      channels: { inApp: true, email: false },
      dedupeKey: `TASK_COMPLETED:${input.taskId}`,
    });
    const priceIncludingVat = typeof existing.priceIncludingVat === "number" ? existing.priceIncludingVat : null;
    const paidAmount = typeof existing.paidAmount === "number" ? existing.paidAmount : 0;
    await notifyUnpaidOnComplete({
      businessId: input.businessId,
      taskId: input.taskId,
      title: text(existing.title),
      balanceDue: remainingBalance(priceIncludingVat, paidAmount),
      skipUserId: input.actor.uid,
    });
  }
  await writeTaskActivity({
    businessId: input.businessId,
    taskId: input.taskId,
    actorUserId: input.actor.uid,
    actorEmployeeId: input.actor.employeeId,
    type: "status",
    message: `שינה/תה סטטוס ל"${next === "COMPLETED" ? "הושלמה" : next === "IN_PROGRESS" ? "בביצוע" : next === "WAITING" ? "בהמתנה" : "לביצוע"}"`,
  });
  return { ok: true, id: input.taskId };
}

export async function updateTaskWork(input: {
  actor: ServerActor;
  businessId: string;
  taskId: string;
  data: {
    scheduledDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    description?: string;
    status?: string;
    /** "עריכת שעות": "day" = only this day of a repeating task, "series" = from this day on. */
    scope?: string;
    date?: string;
  };
}): Promise<TaskWriteResult | { ok: false; error: TimesEditError; status: number }> {
  const db = getAdminDb();
  const ref = db.doc(taskDocPath(input.businessId, input.taskId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const existing = snap.data() ?? {};
  if (isTaskSoftDeleted(existing)) return { ok: false, error: "NOT_FOUND", status: 404 };
  // Hours and notes only: also the participants (not just the main doer), the creator and managers.
  // Moving the day or changing the status keeps the stricter rule.
  const hoursAndNotesOnly = input.data.status === undefined && input.data.scheduledDate === undefined;
  const allowed = hoursAndNotesOnly
    ? canEditTaskTimes({
      uid: input.actor.uid,
      employeeId: input.actor.employeeId,
      canManage: canManageTasks(input.actor) || input.actor.isSuperAdmin,
    }, {
      createdByUserId: text(existing.createdByUserId),
      assigneeId: typeof existing.assigneeId === "string" ? existing.assigneeId : null,
      assigneeEmployeeId: typeof existing.assigneeEmployeeId === "string" ? existing.assigneeEmployeeId : null,
      collaboratorIds: Array.isArray(existing.collaboratorIds) ? existing.collaboratorIds : [],
      assigneeEmployeeIds: Array.isArray(existing.assigneeEmployeeIds) ? existing.assigneeEmployeeIds : [],
      participantIds: Array.isArray(existing.participantIds) ? existing.participantIds : [],
    })
    : canChangeWorkStatus(input.actor, {
      createdByUserId: text(existing.createdByUserId),
      assigneeId: typeof existing.assigneeId === "string" ? existing.assigneeId : null,
      assigneeEmployeeId: typeof existing.assigneeEmployeeId === "string" ? existing.assigneeEmployeeId : null,
    });
  if (!allowed) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }
  const existingWorkStatus = text(existing.status) as TaskStatus;
  if (isWorkStatusBlockedByApproval(existingWorkStatus, canManageTasks(input.actor))) {
    return { ok: false, error: "FORBIDDEN", status: 403 };
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  let timesMessage = "";
  if (input.data.scope !== undefined) {
    // From the task details: both hours, checked; a repeating task asks "רק להיום" or "לכל הימים הבאים".
    const read = readTimesEdit(input.data, existing);
    if (!read.ok) return { ok: false, error: read.error, status: 400 };
    Object.assign(patch, timesEditPatch(read.edit, existing, {
      byUserId: input.actor.uid,
      at: new Date().toISOString(),
      remove: FieldValue.delete(),
    }));
    const range = `${read.edit.startTime}–${read.edit.endTime}`;
    timesMessage = read.edit.scope === "day" ? `שינה/תה שעות ל-${read.edit.date} בלבד: ${range}` : `שינה/תה שעות: ${range}`;
  } else {
    if (input.data.startTime !== undefined) patch.startTime = timeOrNull(input.data.startTime);
    if (input.data.endTime !== undefined) patch.endTime = timeOrNull(input.data.endTime);
  }
  if (input.data.scheduledDate !== undefined) patch.scheduledDate = dateOrNull(input.data.scheduledDate);
  if (input.data.description !== undefined) patch.description = text(input.data.description);
  if (input.data.status) {
    const next = canonicalTaskStatus(input.data.status);
    if (!canManageTasks(input.actor) && !EMPLOYEE_STATUSES.has(next)) {
      return { ok: false, error: "FORBIDDEN", status: 403 };
    }
    const now = new Date();
    Object.assign(patch, await repeatingStatusPatch({
      db,
      businessId: input.businessId,
      existing,
      nextStatus: next,
      actorUserId: input.actor.uid,
      now,
    }) ?? taskCompletionPatch({
      previousStatus: text(existing.status),
      nextStatus: next,
      actorUserId: input.actor.uid,
      now,
    }), beforeDoneFields(existing, next));
  }

  await ref.set(patch, { merge: true });
  if (input.data.status) {
    await syncProjectProgressFromTasks(input.businessId, typeof existing.projectId === "string" ? existing.projectId : null);
  }
  await writeTaskActivity({
    businessId: input.businessId,
    taskId: input.taskId,
    actorUserId: input.actor.uid,
    actorEmployeeId: input.actor.employeeId,
    type: input.data.status ? "status" : "update",
    message: input.data.scheduledDate
      ? `העביר/ה משימה ל-${input.data.scheduledDate}`
      : timesMessage || (input.data.description !== undefined ? "עדכן/ה הערות" : "עדכן/ה את יום העבודה"),
  });
  return { ok: true, id: input.taskId };
}

/**
 * "ביטול סימון 'בוצע'": a repeating task loses only that day's mark; a one-time task goes back to the
 * status it had before. Allowed to whoever may mark it: managers/owners, the creator, the doers.
 */
export async function undoTaskDone(input: {
  actor: ServerActor;
  businessId: string;
  taskId: string;
  date?: string;
}): Promise<TaskWriteResult | { ok: false; error: "NOT_DONE" | "INVALID_DATE"; status: number }> {
  const db = getAdminDb();
  const ref = db.doc(taskDocPath(input.businessId, input.taskId));
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: "NOT_FOUND", status: 404 };
  const existing = snap.data() ?? {};
  if (isTaskSoftDeleted(existing)) return { ok: false, error: "NOT_FOUND", status: 404 };
  const allowed = canEditTaskTimes({
    uid: input.actor.uid,
    employeeId: input.actor.employeeId,
    canManage: canManageTasks(input.actor) || input.actor.isSuperAdmin,
  }, {
    createdByUserId: text(existing.createdByUserId),
    assigneeId: typeof existing.assigneeId === "string" ? existing.assigneeId : null,
    assigneeEmployeeId: typeof existing.assigneeEmployeeId === "string" ? existing.assigneeEmployeeId : null,
    collaboratorIds: Array.isArray(existing.collaboratorIds) ? existing.collaboratorIds : [],
    assigneeEmployeeIds: Array.isArray(existing.assigneeEmployeeIds) ? existing.assigneeEmployeeIds : [],
    participantIds: Array.isArray(existing.participantIds) ? existing.participantIds : [],
  });
  if (!allowed) return { ok: false, error: "FORBIDDEN", status: 403 };
  const date = input.date && isDateOnly(input.date) ? input.date : await businessToday(db, input.businessId);
  const plan = undoDonePlan(existing, { date, remove: FieldValue.delete() });
  if (!plan.ok) return { ok: false, error: plan.error, status: 409 };
  await ref.set({ ...plan.patch, updatedAt: new Date() }, { merge: true });
  await syncProjectProgressFromTasks(input.businessId, typeof existing.projectId === "string" ? existing.projectId : null);
  await writeTaskActivity({
    businessId: input.businessId,
    taskId: input.taskId,
    actorUserId: input.actor.uid,
    actorEmployeeId: input.actor.employeeId,
    type: "status",
    message: plan.kind === "day" ? `סימון "בוצע" בוטל (${plan.date})` : `סימון "בוצע" בוטל`,
  });
  return { ok: true, id: input.taskId };
}

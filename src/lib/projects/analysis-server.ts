/**
 * Project / client analysis for "בינה עסקית" and the analysis tabs. Reads only, and only
 * what the viewer may see already: tasks by the task rules, other people's hours only with
 * workHours.viewAll, money only with finance.view.
 */
import { isSafeDocId } from "@/lib/admin/project-access-rules";
import { listProjectUpdates } from "@/lib/admin/project-updates";
import { canViewProjectSystem } from "@/lib/admin/project-system-write";
import { canSeeTaskDoc } from "@/lib/admin/task-access";
import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { todayInTimeZone } from "@/lib/dates/format";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { pricedTaskFinance } from "@/lib/finance/summary";
import { getAdminDb } from "@/lib/firebase/admin";
import { toBusinessClient, toBusinessDocument, toBusinessDocumentRecord, toProject, toTask } from "@/lib/firebase/converters";
import {
  businessDocPath,
  businessDocsPath,
  clientDocPath,
  documentsPath,
  leadDocPath,
  projectDocPath,
  projectSystemFilesPath,
  projectsPath,
  tasksPath,
  workLogsPath,
} from "@/lib/firebase/paths";
import { filterProjectsForActor } from "@/lib/permissions/project-access";
import { buildClientAnalysis, buildProjectAnalysis, type AnalysisTask, type HoursLog } from "@/lib/projects/project-analysis";
import { canViewAllWorkLogs } from "@/lib/work-log/server";
import { monthOf } from "@/lib/work-log/project-hours";
import { sanitizeEntries } from "@/lib/work-log/rules";
import type { Task } from "@/types/task";

type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status: number): Fail => ({ ok: false, error, status });

export function canViewFinance(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "finance.view");
}

function canSeeDocuments(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "documents.view") || actorCan(actor, "documents.manage");
}

async function businessToday(businessId: string) {
  const snap = await getAdminDb().doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  const today = todayInTimeZone(typeof zone === "string" && zone.trim() ? zone : DEFAULT_TIMEZONE);
  return { today, month: monthOf(today) };
}

async function readAllTasks(businessId: string) {
  const snap = await getAdminDb().collection(tasksPath(businessId)).get();
  return snap.docs.map((doc) => toTask(doc.id, doc.data())).filter((task) => !isTaskSoftDeleted(task));
}

async function readLogs(businessId: string): Promise<HoursLog[]> {
  const snap = await getAdminDb().collection(workLogsPath(businessId)).select("employeeId", "date", "entries").get();
  return snap.docs.map((doc) => {
    const data = doc.data();
    return { employeeId: typeof data.employeeId === "string" ? data.employeeId : "", date: typeof data.date === "string" ? data.date : "", entries: sanitizeEntries(data.entries) };
  });
}

/** Without workHours.viewAll only the viewer's own log rows count. */
function visibleLogs(actor: ServerActor, logs: HoursLog[]) {
  if (canViewAllWorkLogs(actor)) return logs;
  return logs.filter((log) => Boolean(actor.employeeId) && log.employeeId === actor.employeeId);
}

function toAnalysisTask(task: Task): AnalysisTask {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? "",
    taskType: task.taskType ?? "",
    status: String(task.status),
    dueDate: task.dueDate,
    completedDate: task.completedDate,
    completedAt: task.completedAt,
    estimatedHours: task.estimatedHours,
    actualHours: task.actualHours,
    assigneeId: task.assigneeId ?? null,
    projectId: task.projectId ?? null,
    clientId: task.clientId ?? null,
    createdAt: task.createdAt,
  };
}

function taskProjectMap(tasks: Task[]) {
  return new Map(tasks.filter((task) => task.projectId).map((task) => [task.id, task.projectId!]));
}

export async function getProjectAnalysis(actor: ServerActor, projectId: string) {
  if (!canViewProjectSystem(actor)) return fail("FORBIDDEN", 403);
  if (!isSafeDocId(projectId)) return fail("NOT_FOUND", 404);
  const db = getAdminDb();
  const snap = await db.doc(projectDocPath(actor.businessId, projectId)).get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const project = toProject(snap.id, snap.data()!);
  const [allTasks, logs, { today, month }, updates] = await Promise.all([
    readAllTasks(actor.businessId),
    readLogs(actor.businessId),
    businessToday(actor.businessId),
    listProjectUpdates(actor, projectId),
  ]);
  if (!filterProjectsForActor(actor, [project], allTasks).length) return fail("FORBIDDEN", 403);

  const tasks = allTasks.filter((task) => task.projectId === projectId && canSeeTaskDoc(actor, task));
  const analysis = buildProjectAnalysis({
    projectId,
    tasks: tasks.map(toAnalysisTask),
    logs: visibleLogs(actor, logs),
    taskProject: taskProjectMap(allTasks),
    fixes: updates.ok ? updates.fixes.map((fix) => ({ id: fix.id, date: fix.date, description: fix.description, minutes: fix.minutes, doerEmployeeId: fix.doerEmployeeId })) : [],
    releases: updates.ok ? updates.releases.map((release) => ({ id: release.id, date: release.date, name: release.name, notes: release.notes })) : [],
    today,
    month,
    showEmployees: canViewAllWorkLogs(actor),
  });

  let documents: { archive: number; quotes: number; systemFiles: number } | null = null;
  if (canSeeDocuments(actor)) {
    const [archive, built, system] = await Promise.all([
      db.collection(documentsPath(actor.businessId)).where("projectId", "==", projectId).select().get(),
      db.collection(businessDocsPath(actor.businessId)).where("projectId", "==", projectId).select().get(),
      db.collection(projectSystemFilesPath(actor.businessId, projectId)).select().get(),
    ]);
    documents = { archive: archive.size, quotes: built.size, systemFiles: system.size };
  }

  return {
    ok: true as const,
    project: {
      id: project.id,
      name: project.name,
      status: project.status,
      clientId: project.clientId ?? null,
      clientName: project.clientName,
      managerEmployeeId: project.managerEmployeeId,
      startDate: project.startDate,
      dueDate: project.dueDate,
      needsManagerReview: Boolean(project.needsManagerReview),
    },
    today,
    month,
    analysis,
    documents,
    finance: canViewFinance(actor) ? pricedTaskFinance(tasks) : null,
  };
}

export async function getClientAnalysis(actor: ServerActor, clientId: string) {
  if (!canViewProjectSystem(actor)) return fail("FORBIDDEN", 403);
  if (!isSafeDocId(clientId)) return fail("NOT_FOUND", 404);
  const db = getAdminDb();
  const snap = await db.doc(clientDocPath(actor.businessId, clientId)).get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const client = toBusinessClient(snap.id, snap.data()!);
  const [allTasks, logs, { today, month }, projectsSnap] = await Promise.all([
    readAllTasks(actor.businessId),
    readLogs(actor.businessId),
    businessToday(actor.businessId),
    db.collection(projectsPath(actor.businessId)).get(),
  ]);
  const name = client.name.trim();
  const ofClient = projectsSnap.docs
    .map((doc) => toProject(doc.id, doc.data()))
    .filter((project) => project.clientId === clientId || (!project.clientId && name && project.clientName.trim() === name));
  const projects = filterProjectsForActor(actor, ofClient, allTasks);
  const projectIds = new Set(projects.map((project) => project.id));
  const tasks = allTasks.filter((task) => ((task.projectId && projectIds.has(task.projectId)) || task.clientId === clientId) && canSeeTaskDoc(actor, task));

  let archiveDocs: Array<{ id: string; name: string; createdAt: Date | null }> = [];
  let documents: { archive: number; quotes: number } | null = null;
  if (canSeeDocuments(actor)) {
    const [archive, built] = await Promise.all([
      db.collection(documentsPath(actor.businessId)).get(),
      db.collection(businessDocsPath(actor.businessId)).where("clientId", "==", clientId).get(),
    ]);
    archiveDocs = archive.docs
      .map((doc) => ({ raw: doc.data(), doc: toBusinessDocument(doc.id, doc.data()) }))
      .filter(({ raw, doc }) => raw.clientId === clientId || (name && doc.clientName.trim() === name) || (doc.projectId && projectIds.has(doc.projectId)))
      .map(({ doc }) => ({ id: doc.id, name: doc.name, createdAt: doc.createdAt }));
    const quotes = built.docs.map((doc) => toBusinessDocumentRecord(doc.id, doc.data()));
    documents = { archive: archiveDocs.length, quotes: quotes.length };
  }

  const leadId = typeof snap.data()?.leadId === "string" ? String(snap.data()!.leadId) : null;
  let lead: { id: string; name: string; source: string; createdAt: string | null; convertedAt: string | null } | null = null;
  if (leadId) {
    const leadSnap = await db.doc(leadDocPath(actor.businessId, leadId)).get();
    if (leadSnap.exists) {
      const data = leadSnap.data() ?? {};
      const iso = (value: unknown) => (value && typeof value === "object" && "toDate" in value ? (value as { toDate: () => Date }).toDate().toISOString() : null);
      lead = { id: leadId, name: String(data.name ?? ""), source: String(data.source ?? ""), createdAt: iso(data.createdAt), convertedAt: iso(data.convertedAt) };
    }
  }

  const analysis = buildClientAnalysis({
    clientId,
    projects: projects.map((project) => ({ id: project.id, name: project.name, status: project.status, needsManagerReview: project.needsManagerReview, createdAt: project.createdAt })),
    tasks: tasks.map(toAnalysisTask),
    logs: visibleLogs(actor, logs),
    taskProject: taskProjectMap(allTasks),
    documents: archiveDocs,
    today,
    month,
  });

  const assigned = Array.isArray(snap.data()?.assignedEmployeeIds) ? (snap.data()!.assignedEmployeeIds as unknown[]).filter((id): id is string => typeof id === "string") : [];
  return {
    ok: true as const,
    client: { id: client.id, name: client.name, assignedEmployeeIds: assigned, leadId },
    lead,
    today,
    month,
    analysis,
    documents,
    finance: canViewFinance(actor) ? pricedTaskFinance(tasks) : null,
  };
}

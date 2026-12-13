import { NextResponse } from "next/server";
import type { DocumentData, Firestore, QueryDocumentSnapshot, Transaction } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { writeActivity } from "@/lib/admin/activity";
import { isAttendanceSession, sessionMinutes } from "@/lib/admin/attendance";
import { notifyEmployees } from "@/lib/admin/notify";
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { actorCan, requireActor, type ServerActor } from "@/lib/auth/server-actor";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { toWorkSession } from "@/lib/firebase/converters";
import {
  businessDocPath,
  clientsPath,
  collections,
  employeeDocPath,
  projectDocPath,
  projectsPath,
  taskDocPath,
  tasksPath,
  workLogDocPath,
  workLogsPath,
  workSessionsPath,
} from "@/lib/firebase/paths";
import {
  isDateOnlyValue,
  isLogEditable,
  mergeDeletedIds,
  mergeEntries,
  pendingReminder,
  sanitizeEntries,
  sanitizeIdList,
  serializeWorkLog,
  shouldAutoClose,
  summarizeEntries,
  toWorkLog,
  unusedTimerSessions,
  validateForSave,
  workLogDocId,
  type EntryProblem,
} from "@/lib/work-log/rules";
import { ACTIVE_TASK_STATUSES, type TaskStatus } from "@/types/task";
import type { WorkLog, WorkLogEntry } from "@/types/work-log";

type Failure = { ok: false; error: string; status: number; log?: WorkLog | null; problems?: Array<{ id: string; problem: EntryProblem }> };
const fail = (error: string, status: number, extra: Partial<Failure> = {}): Failure => ({ ok: false, error, status, ...extra });

/** Longest range the manager view loads at once. */
export const MAX_RANGE_DAYS = 93;

// ---------------------------------------------------------------- access

export function canUseOwnWorkLog(actor: ServerActor) {
  if (!actor.employeeId) return false;
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "workHours.viewOwn");
}

export function canViewAllWorkLogs(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "workHours.viewAll");
}

export function canReopenWorkLogs(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "workHours.manage");
}

// ---------------------------------------------------------------- route helpers

type Resolved =
  | { error: NextResponse; actor?: undefined; body: Record<string, unknown> }
  | { error?: undefined; actor: ServerActor; body: Record<string, unknown> };

/** businessId comes from the JSON body (writes) or the query string (reads). */
export async function resolveWorkLogActor(request: Request, withBody: boolean): Promise<Resolved> {
  const body = withBody
    ? ((await request.json().catch(() => ({}))) as Record<string, unknown>)
    : {};
  const fromBody = typeof body.businessId === "string" ? body.businessId.trim() : "";
  const businessId = fromBody || (new URL(request.url).searchParams.get("businessId") ?? "").trim();
  if (!businessId) {
    return { error: NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 }), body };
  }
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return { error: resolved.error, body };
  return { actor: resolved.actor!, body };
}

export function failureResponse(result: Failure) {
  return NextResponse.json(
    {
      error: result.error,
      log: result.log ? serializeForClient(result.log) : undefined,
      problems: result.problems,
    },
    { status: result.status },
  );
}

export const serializeForClient = serializeWorkLog;

// ---------------------------------------------------------------- shared reads

async function businessTimeZone(db: Firestore, businessId: string) {
  const snap = await db.doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  return typeof zone === "string" && zone.trim() ? zone : DEFAULT_TIMEZONE;
}

/** Status-only change: rows are never touched by the automatic close. */
function autoClosePatch(now: Date) {
  return {
    status: "AUTO_SAVED",
    autoSavedAt: now,
    updatedAt: now,
    version: FieldValue.increment(1),
  };
}

/** Closes finished drafts among already-loaded docs. Returns the logs as they are after the close. */
async function closeFinishedDrafts(db: Firestore, docs: QueryDocumentSnapshot<DocumentData>[], today: string) {
  const now = new Date();
  const batch = db.batch();
  let writes = 0;
  const logs = docs.map((docSnap) => {
    const log = toWorkLog(docSnap.id, docSnap.data());
    if (!shouldAutoClose(log, today)) return log;
    batch.update(docSnap.ref, autoClosePatch(now));
    writes += 1;
    return { ...log, status: "AUTO_SAVED" as const, autoSavedAt: now, updatedAt: now, version: log.version + 1 };
  });
  if (writes) await batch.commit();
  return logs;
}

export type DayAttendance = { minutes: number; open: boolean; firstStart: string | null; lastEnd: string | null };

export function attendanceFromSessions(sessions: ReturnType<typeof toWorkSession>[], now = Date.now()): DayAttendance {
  const attendance = sessions.filter(isAttendanceSession);
  const sorted = [...attendance].sort((left, right) => left.startTime.localeCompare(right.startTime));
  return {
    minutes: attendance.reduce((sum, session) => sum + sessionMinutes(session, now), 0),
    open: attendance.some((session) => session.status === "OPEN"),
    firstStart: sorted[0]?.startTime || null,
    lastEnd: sorted.length && sorted.every((session) => session.status === "CLOSED")
      ? sorted.map((session) => session.endTime ?? "").sort().at(-1) || null
      : null,
  };
}

async function sessionsForDay(db: Firestore, businessId: string, employeeId: string, date: string) {
  const snap = await db.collection(workSessionsPath(businessId)).where("employeeId", "==", employeeId).get();
  return snap.docs
    .map((docSnap) => toWorkSession(docSnap.id, docSnap.data()))
    .filter((session) => session.date === date);
}

export type TimerSuggestion = {
  sessionId: string;
  taskId: string;
  taskTitle: string;
  projectId: string | null;
  projectName: string;
  clientName: string;
  startTime: string;
  endTime: string | null;
  minutes: number;
};

/** Finished task timers of the day that are not in the log yet, with task/project names for a ready row. */
async function timerSuggestions(
  db: Firestore,
  businessId: string,
  sessions: ReturnType<typeof toWorkSession>[],
  entries: WorkLogEntry[],
): Promise<TimerSuggestion[]> {
  const unused = unusedTimerSessions(
    sessions.map((session) => ({ ...session, minutes: sessionMinutes(session) })),
    entries,
  );
  if (!unused.length) return [];
  const taskIds = [...new Set(unused.map((session) => session.taskId!))];
  const taskSnaps = await db.getAll(...taskIds.map((id) => db.doc(taskDocPath(businessId, id))));
  const tasks = new Map(taskSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap.data()!]));
  const projectIds = [...new Set([...tasks.values()].map((task) => task.projectId).filter((id): id is string => typeof id === "string" && Boolean(id)))];
  const projectSnaps = projectIds.length ? await db.getAll(...projectIds.map((id) => db.doc(projectDocPath(businessId, id)))) : [];
  const projects = new Map(projectSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap.data()!]));
  return unused.map((session) => {
    const task = tasks.get(session.taskId!);
    const projectId = typeof task?.projectId === "string" && task.projectId ? task.projectId : null;
    const project = projectId ? projects.get(projectId) : undefined;
    return {
      sessionId: session.id,
      taskId: session.taskId!,
      taskTitle: String(task?.title ?? "").trim(),
      projectId: project ? projectId : null,
      projectName: String(project?.name ?? "").trim(),
      clientName: String(project?.clientName ?? "").trim(),
      startTime: session.startTime,
      endTime: session.endTime,
      minutes: session.minutes,
    };
  });
}

// ---------------------------------------------------------------- employee: own log

export async function getOwnLog(actor: ServerActor, requestedDate: string | null) {
  if (!canUseOwnWorkLog(actor)) return fail(actor.employeeId ? "FORBIDDEN" : "NO_EMPLOYEE", 403);
  const db = getAdminDb();
  const timeZone = await businessTimeZone(db, actor.businessId);
  const today = todayInTimeZone(timeZone);
  const date = isDateOnlyValue(requestedDate) ? requestedDate : today;
  if (date > today) return fail("FUTURE_DATE", 400);

  const snap = await db.collection(workLogsPath(actor.businessId)).where("employeeId", "==", actor.employeeId).get();
  const logs = await closeFinishedDrafts(db, snap.docs, today);
  const log = logs.find((item) => item.date === date) ?? null;
  const reminder = pendingReminder(logs, today);
  const sessions = await sessionsForDay(db, actor.businessId, actor.employeeId!, date);
  const editable = isLogEditable(log, date, today);
  return {
    ok: true as const,
    today,
    date,
    log,
    editable,
    attendance: attendanceFromSessions(sessions),
    timers: editable ? await timerSuggestions(db, actor.businessId, sessions, log?.entries ?? []) : [],
    reminderDate: reminder?.date ?? null,
  };
}

type SaveInput = {
  date: unknown;
  entries: unknown;
  deletedIds: unknown;
  baseVersion: unknown;
};

function readSaveInput(body: SaveInput) {
  return {
    date: isDateOnlyValue(body.date) ? body.date : "",
    entries: sanitizeEntries(body.entries),
    deletedIds: sanitizeIdList(body.deletedIds),
    baseVersion: typeof body.baseVersion === "number" && Number.isFinite(body.baseVersion) ? body.baseVersion : 0,
  };
}

/** Merge the incoming rows with what is stored, respecting versions and tombstones. */
function resolveRows(stored: WorkLog | null, input: ReturnType<typeof readSaveInput>) {
  const deletedEntryIds = mergeDeletedIds(stored?.deletedEntryIds ?? [], input.deletedIds);
  const conflict = Boolean(stored) && stored!.version !== input.baseVersion;
  const entries: WorkLogEntry[] = conflict
    ? mergeEntries({ server: stored!.entries, client: input.entries, deletedIds: deletedEntryIds })
    : input.entries.filter((entry) => !deletedEntryIds.includes(entry.id));
  return { entries, deletedEntryIds, conflict };
}

async function readForWrite(transaction: Transaction, db: Firestore, actor: ServerActor, date: string) {
  const ref = db.doc(workLogDocPath(actor.businessId, workLogDocId(actor.employeeId!, date)));
  const snap = await transaction.get(ref);
  return { ref, stored: snap.exists ? toWorkLog(snap.id, snap.data()!) : null };
}

/**
 * Autosave of a draft. A save based on an older version never overwrites: rows are merged
 * by id and the merged log comes back with conflict=true so the screen can say so.
 */
export async function saveOwnDraft(actor: ServerActor, body: SaveInput) {
  if (!canUseOwnWorkLog(actor)) return fail("FORBIDDEN", 403);
  const input = readSaveInput(body);
  if (!input.date) return fail("BAD_DATE", 400);
  const db = getAdminDb();
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));

  return db.runTransaction(async (transaction) => {
    const { ref, stored } = await readForWrite(transaction, db, actor, input.date);
    const now = new Date();
    if (stored && shouldAutoClose(stored, today)) {
      transaction.update(ref, autoClosePatch(now));
      return fail("LOCKED", 409, { log: { ...stored, status: "AUTO_SAVED", autoSavedAt: now, version: stored.version + 1 } });
    }
    if (!isLogEditable(stored, input.date, today)) return fail("LOCKED", 409, { log: stored });

    const { entries, deletedEntryIds, conflict } = resolveRows(stored, input);
    const summary = summarizeEntries(entries);
    const version = (stored?.version ?? 0) + 1;
    const data = {
      businessId: actor.businessId,
      employeeId: actor.employeeId!,
      userId: actor.uid,
      date: input.date,
      status: "DRAFT" as const,
      entries,
      deletedEntryIds,
      version,
      ...summary,
      updatedAt: now,
      ...(stored ? {} : {
        savedAt: null,
        savedByUserId: null,
        autoSavedAt: null,
        reopenedAt: null,
        reopenedByUserId: null,
        reopenedOn: null,
        reminderDismissedAt: null,
        createdAt: now,
      }),
    };
    transaction.set(ref, data, { merge: true });
    const log = toWorkLog(ref.id, { ...(stored ? serializeForClient(stored) : {}), ...data });
    return { ok: true as const, conflict, log };
  });
}

/** "Save the log": validates, then locks. A stale save is merged but not locked, so the user sees the merge first. */
export async function saveOwnFinal(actor: ServerActor, body: SaveInput) {
  if (!canUseOwnWorkLog(actor)) return fail("FORBIDDEN", 403);
  const input = readSaveInput(body);
  if (!input.date) return fail("BAD_DATE", 400);
  const db = getAdminDb();
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));

  const result = await db.runTransaction(async (transaction) => {
    const { ref, stored } = await readForWrite(transaction, db, actor, input.date);
    if (!isLogEditable(stored, input.date, today)) return fail("LOCKED", 409, { log: stored });
    const { entries, deletedEntryIds, conflict } = resolveRows(stored, input);
    const now = new Date();
    const version = (stored?.version ?? 0) + 1;
    const base = {
      businessId: actor.businessId,
      employeeId: actor.employeeId!,
      userId: actor.uid,
      date: input.date,
      deletedEntryIds,
      version,
      updatedAt: now,
      ...(stored ? {} : { createdAt: now, reopenedOn: null, reminderDismissedAt: null }),
    };

    if (conflict) {
      const data = { ...base, status: "DRAFT" as const, entries, ...summarizeEntries(entries) };
      transaction.set(ref, data, { merge: true });
      const log = toWorkLog(ref.id, { ...(stored ? serializeForClient(stored) : {}), ...data });
      return fail("CONFLICT", 409, { log });
    }

    const check = validateForSave(entries);
    if (!check.ok) return fail(check.error, 400, { problems: check.problems });
    const data = {
      ...base,
      status: "SAVED" as const,
      entries: check.entries,
      ...summarizeEntries(check.entries),
      savedAt: now,
      savedByUserId: actor.uid,
    };
    transaction.set(ref, data, { merge: true });
    return { ok: true as const, log: toWorkLog(ref.id, { ...(stored ? serializeForClient(stored) : {}), ...data }) };
  });

  if (result.ok) {
    await writeActivity({
      businessId: actor.businessId,
      actorUserId: actor.uid,
      action: "work_log_saved",
      entityType: "workLog",
      entityId: result.log.id,
      message: "שמירת יומן עבודה",
    }).catch(() => undefined);
  }
  return result;
}

export async function dismissOwnReminder(actor: ServerActor, date: unknown) {
  if (!canUseOwnWorkLog(actor)) return fail("FORBIDDEN", 403);
  if (!isDateOnlyValue(date)) return fail("BAD_DATE", 400);
  const db = getAdminDb();
  const ref = db.doc(workLogDocPath(actor.businessId, workLogDocId(actor.employeeId!, date)));
  const snap = await ref.get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  await ref.update({ reminderDismissedAt: new Date() });
  return { ok: true as const };
}

// ---------------------------------------------------------------- pickers

export type PickerClient = {
  key: string;
  clientId: string | null;
  name: string;
  projects: Array<{ id: string; name: string }>;
};

export type PickerTask = {
  id: string;
  title: string;
  projectId: string | null;
  projectName: string;
  clientName: string;
  scheduledDate: string | null;
  dueDate: string | null;
};

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** One list for the row picker: projects grouped under their client (linked by client name today). */
export async function getPickers(actor: ServerActor) {
  if (!canUseOwnWorkLog(actor) && !canViewAllWorkLogs(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const [clientsSnap, projectsSnap] = await Promise.all([
    db.collection(clientsPath(actor.businessId)).select("name").get(),
    db.collection(projectsPath(actor.businessId)).select("name", "clientName", "isActive", "status").get(),
  ]);

  const groups = new Map<string, PickerClient>();
  for (const docSnap of clientsSnap.docs) {
    const name = String(docSnap.get("name") ?? "").trim();
    if (!name) continue;
    groups.set(normalizeName(name), { key: `c:${docSnap.id}`, clientId: docSnap.id, name, projects: [] });
  }
  const projectNames = new Map<string, { name: string; clientName: string }>();
  for (const docSnap of projectsSnap.docs) {
    const name = String(docSnap.get("name") ?? "").trim();
    if (!name) continue;
    const clientName = String(docSnap.get("clientName") ?? "").trim();
    projectNames.set(docSnap.id, { name, clientName });
    if (docSnap.get("isActive") === false || docSnap.get("status") === "COMPLETED") continue;
    const groupKey = clientName ? normalizeName(clientName) : "";
    let group = groups.get(groupKey);
    if (!group) {
      group = clientName
        ? { key: `n:${clientName}`, clientId: null, name: clientName, projects: [] }
        : { key: "none", clientId: null, name: "", projects: [] };
      groups.set(groupKey, group);
    }
    group.projects.push({ id: docSnap.id, name });
  }
  const clients = [...groups.values()]
    .map((group) => ({ ...group, projects: group.projects.sort((left, right) => left.name.localeCompare(right.name, "he")) }))
    .sort((left, right) => {
      if (!left.name) return 1;
      if (!right.name) return -1;
      return left.name.localeCompare(right.name, "he");
    });

  const tasks: PickerTask[] = [];
  if (actor.employeeId) {
    const tasksSnap = await db.collection(tasksPath(actor.businessId)).select(
      "title",
      "status",
      "projectId",
      "assigneeId",
      "assigneeEmployeeId",
      "collaboratorIds",
      "assigneeEmployeeIds",
      "participantIds",
      "deletedAt",
      "scheduledDate",
      "startDate",
      "dueDate",
      "completedDate",
    ).get();
    const todayLimit = shiftDateOnly(todayInTimeZone(await businessTimeZone(db, actor.businessId)), -1);
    for (const docSnap of tasksSnap.docs) {
      const data = docSnap.data();
      if (data.deletedAt) continue;
      if (!isEmployeeOnTask(data, actor.employeeId)) continue;
      const status = String(data.status ?? "") as TaskStatus;
      const recentlyDone = typeof data.completedDate === "string" && data.completedDate >= todayLimit;
      if (!ACTIVE_TASK_STATUSES.includes(status) && !recentlyDone) continue;
      const projectId = typeof data.projectId === "string" && data.projectId ? data.projectId : null;
      const project = projectId ? projectNames.get(projectId) : undefined;
      tasks.push({
        id: docSnap.id,
        title: String(data.title ?? "").trim() || "—",
        projectId,
        projectName: project?.name ?? "",
        clientName: project?.clientName ?? "",
        scheduledDate: typeof data.scheduledDate === "string" ? data.scheduledDate : typeof data.startDate === "string" ? data.startDate : null,
        dueDate: typeof data.dueDate === "string" ? data.dueDate : null,
      });
    }
    tasks.sort((left, right) => (left.scheduledDate ?? "9999").localeCompare(right.scheduledDate ?? "9999"));
  }
  return { ok: true as const, clients, tasks };
}

// ---------------------------------------------------------------- manager

export async function listLogs(actor: ServerActor, params: URLSearchParams) {
  if (!canViewAllWorkLogs(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));
  const from = isDateOnlyValue(params.get("from")) ? params.get("from")! : today;
  const to = isDateOnlyValue(params.get("to")) ? params.get("to")! : from;
  if (to < from) return fail("BAD_RANGE", 400);
  if (shiftDateOnly(from, MAX_RANGE_DAYS) < to) return fail("RANGE_TOO_LONG", 400);

  const snap = await db.collection(workLogsPath(actor.businessId))
    .where("date", ">=", from)
    .where("date", "<=", to)
    .get();
  const logs = await closeFinishedDrafts(db, snap.docs, today);

  // Attendance minutes per employee/day, for the gap column.
  const sessionsSnap = await db.collection(workSessionsPath(actor.businessId))
    .where("date", ">=", from)
    .where("date", "<=", to)
    .get();
  const byDay = new Map<string, ReturnType<typeof toWorkSession>[]>();
  for (const docSnap of sessionsSnap.docs) {
    const session = toWorkSession(docSnap.id, docSnap.data());
    const key = `${session.employeeId}_${session.date}`;
    byDay.set(key, [...(byDay.get(key) ?? []), session]);
  }
  const attendance: Record<string, DayAttendance> = {};
  for (const [key, sessions] of byDay) attendance[key] = attendanceFromSessions(sessions);

  return {
    ok: true as const,
    today,
    from,
    to,
    logs: logs.sort((left, right) => right.date.localeCompare(left.date)),
    attendance,
    canReopen: canReopenWorkLogs(actor),
  };
}

export async function reopenLog(actor: ServerActor, body: Record<string, unknown>) {
  if (!canReopenWorkLogs(actor)) return fail("FORBIDDEN", 403);
  const employeeId = typeof body.employeeId === "string" ? body.employeeId.trim() : "";
  const date = body.date;
  if (!employeeId || !isDateOnlyValue(date)) return fail("BAD_INPUT", 400);
  const db = getAdminDb();
  const employeeSnap = await db.doc(employeeDocPath(actor.businessId, employeeId)).get();
  if (!employeeSnap.exists) return fail("NOT_FOUND", 404);
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));
  if (date > today) return fail("FUTURE_DATE", 400);
  const ref = db.doc(workLogDocPath(actor.businessId, workLogDocId(employeeId, date)));
  const now = new Date();

  const log = await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const stored = snap.exists ? toWorkLog(snap.id, snap.data()!) : null;
    const data = {
      businessId: actor.businessId,
      employeeId,
      userId: stored?.userId || String(employeeSnap.get("userId") ?? ""),
      date,
      status: "DRAFT" as const,
      version: (stored?.version ?? 0) + 1,
      reopenedAt: now,
      reopenedByUserId: actor.uid,
      reopenedOn: today,
      reminderDismissedAt: now,
      updatedAt: now,
      ...(stored ? {} : {
        entries: [],
        deletedEntryIds: [],
        totalMinutes: 0,
        projectIds: [],
        clientIds: [],
        savedAt: null,
        savedByUserId: null,
        autoSavedAt: null,
        createdAt: now,
      }),
    };
    transaction.set(ref, data, { merge: true });
    return toWorkLog(ref.id, { ...(stored ? serializeForClient(stored) : {}), ...data });
  });

  await Promise.allSettled([
    writeActivity({
      businessId: actor.businessId,
      actorUserId: actor.uid,
      action: "work_log_reopened",
      entityType: "workLog",
      entityId: ref.id,
      message: `פתיחה מחדש של יומן עבודה ${date}`,
    }),
    notifyEmployees({
      businessId: actor.businessId,
      employeeIds: [employeeId],
      skipUserIds: [actor.uid],
      title: "יומן העבודה נפתח לתיקון",
      body: `היומן של ${date} נפתח מחדש וניתן לעדכן אותו עד סוף היום.`,
      href: `/work-hours?tab=log&date=${date}`,
      entityType: "workLog",
      entityId: ref.id,
    }),
  ]);
  return { ok: true as const, log };
}

// ---------------------------------------------------------------- cron

/** Closes yesterday's (and older) drafts in every business. Status only — rows are left as they are. */
export async function autoCloseAllDrafts() {
  const db = getAdminDb();
  const businesses = await db.collection(collections.businesses).get();
  const summary = { businesses: 0, closed: 0 };
  for (const business of businesses.docs) {
    const zone = typeof business.get("timezone") === "string" && business.get("timezone") ? business.get("timezone") : DEFAULT_TIMEZONE;
    const today = todayInTimeZone(zone);
    const drafts = await db.collection(workLogsPath(business.id)).where("status", "==", "DRAFT").get();
    const now = new Date();
    let batch = db.batch();
    let pending = 0;
    for (const docSnap of drafts.docs) {
      const log = toWorkLog(docSnap.id, docSnap.data());
      if (!shouldAutoClose(log, today)) continue;
      batch.update(docSnap.ref, autoClosePatch(now));
      pending += 1;
      summary.closed += 1;
      if (pending === 400) {
        await batch.commit();
        batch = db.batch();
        pending = 0;
      }
    }
    if (pending) await batch.commit();
    summary.businesses += 1;
  }
  return summary;
}

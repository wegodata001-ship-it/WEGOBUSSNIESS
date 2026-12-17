import { NextResponse } from "next/server";
import { sanitizeOccurrenceTimes, taskDayHistory, timesOnDate } from "@/lib/tasks/task-schedule";
import { sanitizeTaskTypeId } from "@/lib/tasks/task-types";
import type { DocumentData, Firestore, QueryDocumentSnapshot, Transaction } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { writeActivity } from "@/lib/admin/activity";
import { isAttendanceSession, sessionMinutes } from "@/lib/admin/attendance";
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { actorCan, requireActor, type ServerActor } from "@/lib/auth/server-actor";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { toSafeDate } from "@/lib/dates/timestamp";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { toWorkSession } from "@/lib/firebase/converters";
import type { Workplace } from "@/types/work-hours";
import {
  businessDocPath,
  clientsPath,
  collections,
  projectDocPath,
  projectsPath,
  taskDocPath,
  tasksPath,
  workLogDocPath,
  workLogsPath,
  workSessionsPath,
} from "@/lib/firebase/paths";
import {
  canEditDate,
  canFoldHistory,
  entriesEqual,
  isDateOnlyValue,
  mergeDeletedIds,
  mergeEntries,
  needsHistory,
  pendingReminder,
  sanitizeEntries,
  sanitizeIdList,
  serializeWorkLog,
  shouldAutoClose,
  summarizeEntries,
  toWorkLog,
  toWorkLogHistoryItem,
  unusedTimerSessions,
  validateForSave,
  workLogDocId,
  type EntryProblem,
} from "@/lib/work-log/rules";
import { ACTIVE_TASK_STATUSES, type TaskStatus } from "@/types/task";
import { canCreateTask } from "@/lib/admin/task-write-rules";
import { sanitizeClientTypes, type ClientType } from "@/lib/clients/client-types";
import { isDoneOn, isRepeating, occursOn, sanitizeOccurrenceDone, sanitizeRepeat } from "@/lib/tasks/recurrence";
import type { WorkLog, WorkLogEntry, WorkLogStatus } from "@/types/work-log";
import { taskSlotsInRange, type TaskForSlots, type TaskSlot } from "@/lib/attendance/task-days";
import { readClockStarts } from "@/lib/attendance/clock-start-server";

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

export type DayAttendance = {
  minutes: number;
  open: boolean;
  firstStart: string | null;
  lastEnd: string | null;
  /** Where the day was worked (from the clock-in); null on older shifts. */
  workplace: Workplace | null;
  workplaceClientName: string | null;
};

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
    workplace: sorted.find((session) => session.workplace)?.workplace ?? null,
    workplaceClientName: sorted.find((session) => session.workplace)?.workplaceClientName ?? null,
  };
}

async function employeeSessions(db: Firestore, businessId: string, employeeId: string) {
  const snap = await db.collection(workSessionsPath(businessId)).where("employeeId", "==", employeeId).get();
  return snap.docs.map((docSnap) => toWorkSession(docSnap.id, docSnap.data()));
}

/** The first day this employee has any record (a work session or a log); days before it have no data at all. */
export function firstActivityDate(sessionDates: string[], logDates: string[]): string | null {
  const dates = [...sessionDates, ...logDates].filter(isDateOnlyValue).sort();
  return dates[0] ?? null;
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
  const allSessions = await employeeSessions(db, actor.businessId, actor.employeeId!);
  const sessions = allSessions.filter((session) => session.date === date);
  const editable = canEditDate(date, today);
  return {
    ok: true as const,
    today,
    date,
    log,
    editable,
    attendance: attendanceFromSessions(sessions),
    timers: editable ? await timerSuggestions(db, actor.businessId, sessions, log?.entries ?? []) : [],
    reminderDate: reminder?.date ?? null,
    // For the calendar dots: every day this employee has a log, with its status.
    days: logs.map((item) => ({ date: item.date, status: item.status })),
    // Read-only: days before this have no attendance or log, so they are "before the system", not "missing".
    firstActivityDate: firstActivityDate(allSessions.map((session) => session.date), logs.map((item) => item.date)),
  };
}

/**
 * Read-only: tasks with hours on days in the range, per employee doing them ("work without
 * clock-in" also counts these days). Only the fields the hours need are read.
 */
export async function readTaskSlots(db: Firestore, businessId: string, from: string, to: string, employeeId?: string | null): Promise<TaskSlot[]> {
  const snap = await db.collection(tasksPath(businessId)).select(
    "title", "status", "deletedAt", "projectId", "startTime", "endTime", "occurrenceTimes", "repeat",
    "scheduledDate", "startDate", "dueDate", "assigneeId", "assigneeEmployeeId", "collaboratorIds",
    "assigneeEmployeeIds", "participantIds", "createdByEmployeeId",
  ).get();
  const str = (value: unknown) => (typeof value === "string" ? value : null);
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  const tasks: TaskForSlots[] = snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      title: str(data.title),
      status: str(data.status),
      deletedAt: data.deletedAt ?? null,
      projectId: str(data.projectId),
      startTime: str(data.startTime),
      endTime: str(data.endTime),
      occurrenceTimes: sanitizeOccurrenceTimes(data.occurrenceTimes),
      repeat: sanitizeRepeat(data.repeat),
      scheduledDate: str(data.scheduledDate),
      startDate: str(data.startDate),
      dueDate: str(data.dueDate),
      assigneeId: str(data.assigneeId),
      assigneeEmployeeId: str(data.assigneeEmployeeId),
      collaboratorIds: ids(data.collaboratorIds),
      assigneeEmployeeIds: ids(data.assigneeEmployeeIds),
      participantIds: ids(data.participantIds),
      createdByEmployeeId: str(data.createdByEmployeeId),
    };
  });
  return taskSlotsInRange(tasks, { from, to, employeeId });
}

/** Read-only: the employee's own logs in a date range (hours report). Does not close drafts. */
export async function listOwnLogs(actor: ServerActor, params: URLSearchParams) {
  if (!canUseOwnWorkLog(actor)) return fail(actor.employeeId ? "FORBIDDEN" : "NO_EMPLOYEE", 403);
  const db = getAdminDb();
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));
  const from = isDateOnlyValue(params.get("from")) ? params.get("from")! : today;
  const to = isDateOnlyValue(params.get("to")) ? params.get("to")! : from;
  if (to < from) return fail("BAD_RANGE", 400);
  if (shiftDateOnly(from, MAX_RANGE_DAYS) < to) return fail("RANGE_TOO_LONG", 400);
  // Equality on employeeId only (no composite index); the range is applied here.
  const snap = await db.collection(workLogsPath(actor.businessId)).where("employeeId", "==", actor.employeeId).get();
  const logs = snap.docs
    .map((docSnap) => toWorkLog(docSnap.id, docSnap.data()))
    .filter((log) => log.date >= from && log.date <= to)
    .sort((left, right) => right.date.localeCompare(left.date));
  const [taskSlots, clockStarts] = await Promise.all([
    readTaskSlots(db, actor.businessId, from, to, actor.employeeId),
    readClockStarts(db, actor.businessId, actor.employeeId),
  ]);
  return { ok: true as const, today, from, to, logs, taskSlots, clockStarts };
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
 * The one write path for the employee's own log. The log never locks:
 * - "draft": autosave, keeps the current status (DRAFT / SAVED / AUTO_SAVED).
 * - "finish": "end of day" — validates rows and marks SAVED ("finished reporting"); still editable afterwards.
 * A save based on an older version never overwrites: rows are merged by id (conflict=true).
 * Edits of a finished day or of a past day are recorded in the history sub-collection
 * (folded per person per few minutes) and stamp editedAfterFinishAt for the "updated at" tag.
 */
async function writeOwnLog(actor: ServerActor, body: SaveInput, mode: "draft" | "finish") {
  if (!canUseOwnWorkLog(actor)) return fail("FORBIDDEN", 403);
  const input = readSaveInput(body);
  if (!input.date) return fail("BAD_DATE", 400);
  const db = getAdminDb();
  const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));
  if (!canEditDate(input.date, today)) return fail("FUTURE_DATE", 400);

  return db.runTransaction(async (transaction) => {
    const { ref, stored } = await readForWrite(transaction, db, actor, input.date);
    const tracked = needsHistory(stored, input.date, today);
    const history = ref.collection("history");
    // All reads happen before any write in a transaction.
    const lastSnap = tracked ? await transaction.get(history.orderBy("at", "desc").limit(1)) : null;
    const last = lastSnap && !lastSnap.empty ? toWorkLogHistoryItem(lastSnap.docs[0].id, lastSnap.docs[0].data()) : null;

    const now = new Date();
    const { entries: merged, deletedEntryIds, conflict } = resolveRows(stored, input);
    let entries = merged;
    let status: WorkLogStatus = stored?.status ?? "DRAFT";
    let error: Failure | null = null;
    const finishPatch: Record<string, unknown> = {};

    if (mode === "finish") {
      if (conflict) {
        // Keep the merge, but let the employee look at it before finishing.
        error = fail("CONFLICT", 409);
      } else {
        const check = validateForSave(merged);
        if (!check.ok) return fail(check.error, 400, { problems: check.problems });
        entries = check.entries;
        status = "SAVED";
        finishPatch.savedAt = now;
        finishPatch.savedByUserId = actor.uid;
      }
    }

    const changed = !stored || !entriesEqual(stored.entries, entries);
    const historyPatch: Record<string, unknown> = {};
    let historyCount = stored?.historyCount ?? 0;
    if (tracked && changed) {
      if (last && canFoldHistory(last, actor.uid, now)) {
        transaction.update(history.doc(last.id), { afterEntries: entries, at: now });
      } else {
        transaction.set(history.doc(), {
          startedAt: now,
          at: now,
          byUserId: actor.uid,
          byEmployeeId: actor.employeeId,
          statusBefore: stored?.status ?? "DRAFT",
          beforeEntries: stored?.entries ?? [],
          afterEntries: entries,
        });
        historyCount += 1;
      }
      historyPatch.editedAfterFinishAt = now;
      historyPatch.editedAfterFinishByUserId = actor.uid;
      historyPatch.historyCount = historyCount;
    }

    const data = {
      businessId: actor.businessId,
      employeeId: actor.employeeId!,
      userId: actor.uid,
      date: input.date,
      status,
      entries,
      deletedEntryIds,
      version: (stored?.version ?? 0) + 1,
      ...summarizeEntries(entries),
      ...finishPatch,
      ...historyPatch,
      // Working on a past day means the employee has seen it: no "auto-saved" reminder for it.
      ...(input.date < today ? { reminderDismissedAt: now } : {}),
      updatedAt: now,
      ...(stored ? {} : {
        savedAt: finishPatch.savedAt ?? null,
        savedByUserId: finishPatch.savedByUserId ?? null,
        autoSavedAt: null,
        editedAfterFinishAt: historyPatch.editedAfterFinishAt ?? null,
        editedAfterFinishByUserId: historyPatch.editedAfterFinishByUserId ?? null,
        historyCount,
        reminderDismissedAt: input.date < today ? now : null,
        createdAt: now,
      }),
    };
    transaction.set(ref, data, { merge: true });
    const log = toWorkLog(ref.id, { ...(stored ? serializeForClient(stored) : {}), ...data });
    if (error) return { ...error, log };
    return { ok: true as const, conflict, log };
  });
}

export function saveOwnDraft(actor: ServerActor, body: SaveInput) {
  return writeOwnLog(actor, body, "draft");
}

/** "End of day": marks the log as finished (SAVED). It stays editable. */
export async function saveOwnFinal(actor: ServerActor, body: SaveInput) {
  const result = await writeOwnLog(actor, body, "finish");
  if (result.ok) {
    await writeActivity({
      businessId: actor.businessId,
      actorUserId: actor.uid,
      action: "work_log_finished",
      entityType: "workLog",
      entityId: result.log.id,
      message: "סיום יום ביומן העבודה",
    }).catch(() => undefined);
  }
  return result;
}

/** History of one log: its owner or anyone who sees all logs. */
export async function getLogHistory(actor: ServerActor, logId: string) {
  if (!logId || logId.includes("/")) return fail("BAD_INPUT", 400);
  const db = getAdminDb();
  const ref = db.doc(workLogDocPath(actor.businessId, logId));
  const snap = await ref.get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const log = toWorkLog(snap.id, snap.data()!);
  const own = Boolean(actor.employeeId) && log.employeeId === actor.employeeId && canUseOwnWorkLog(actor);
  if (!own && !canViewAllWorkLogs(actor)) return fail("FORBIDDEN", 403);
  const history = await ref.collection("history").orderBy("at", "desc").limit(50).get();
  return { ok: true as const, items: history.docs.map((item) => toWorkLogHistoryItem(item.id, item.data())) };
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

export type PickerProject = { id: string; name: string; needsManagerReview: boolean };

export type PickerClient = {
  key: string;
  clientId: string | null;
  name: string;
  clientTypes: ClientType[];
  projects: PickerProject[];
};

export type PickerTask = {
  id: string;
  title: string;
  projectId: string | null;
  projectName: string;
  clientId: string | null;
  clientName: string;
  scheduledDate: string | null;
  dueDate: string | null;
  /** Repeats (daily / weekly / chosen days / chosen dates). */
  repeating: boolean;
  /** Comes up today: scheduled for today, or a repeating task whose day is today. */
  today: boolean;
  /** Already marked done for today (repeating) or completed today. */
  doneToday: boolean;
  estimatedHours: number | null;
  /** HH:MM set on the task (its day is scheduledDate, or today for a repeating task). */
  startTime: string | null;
  endTime: string | null;
  /**
   * A repeating task: its hours on each of its recent days (today and up to two weeks back), so a row
   * added to a past day's log gets that day's hours.
   */
  dayTimes?: Record<string, { startTime: string; endTime: string }>;
  /** ISO time the task was added; orders "what to report today". */
  createdAt: string | null;
  /** "סוג משימה" id ("GENERAL" = no type). */
  taskType: string;
};

const TASK_CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Each recent day of a repeating task with its own hours (a day without full hours is left out). */
function pickerDayTimes(data: DocumentData, repeat: ReturnType<typeof sanitizeRepeat>, scheduledDate: string | null, today: string) {
  const rows = taskDayHistory({
    repeat,
    scheduledDate,
    dueDate: typeof data.dueDate === "string" ? data.dueDate : null,
    startTime: typeof data.startTime === "string" ? data.startTime : null,
    endTime: typeof data.endTime === "string" ? data.endTime : null,
    occurrenceTimes: sanitizeOccurrenceTimes(data.occurrenceTimes),
  }, today);
  const out: Record<string, { startTime: string; endTime: string }> = {};
  for (const row of rows) {
    if (row.startTime && row.endTime && TASK_CLOCK.test(row.startTime) && TASK_CLOCK.test(row.endTime)) {
      out[row.date] = { startTime: row.startTime, endTime: row.endTime };
    }
  }
  return out;
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The one list behind "על מה עבדת?" and the task window's client/project fields:
 * clients (with their types) and their projects, plus the employee's open tasks.
 * Projects are linked to clients by id when set, otherwise by client name.
 */
export async function getPickers(actor: ServerActor) {
  if (!canUseOwnWorkLog(actor) && !canViewAllWorkLogs(actor) && !canCreateTask(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const [clientsSnap, projectsSnap] = await Promise.all([
    db.collection(clientsPath(actor.businessId)).select("name", "clientTypes").get(),
    db.collection(projectsPath(actor.businessId)).select("name", "clientName", "clientId", "isActive", "status", "needsManagerReview").get(),
  ]);

  const groups = new Map<string, PickerClient>();
  const byId = new Map<string, PickerClient>();
  for (const docSnap of clientsSnap.docs) {
    const name = String(docSnap.get("name") ?? "").trim();
    if (!name) continue;
    const group: PickerClient = { key: `c:${docSnap.id}`, clientId: docSnap.id, name, clientTypes: sanitizeClientTypes(docSnap.get("clientTypes")), projects: [] };
    groups.set(normalizeName(name), group);
    byId.set(docSnap.id, group);
  }
  const projectNames = new Map<string, { name: string; clientName: string; clientId: string | null }>();
  for (const docSnap of projectsSnap.docs) {
    const name = String(docSnap.get("name") ?? "").trim();
    if (!name) continue;
    const linkedId = typeof docSnap.get("clientId") === "string" ? String(docSnap.get("clientId")) : "";
    const linked = linkedId ? byId.get(linkedId) : undefined;
    const clientName = linked?.name ?? String(docSnap.get("clientName") ?? "").trim();
    if (docSnap.get("isActive") === false || docSnap.get("status") === "COMPLETED") {
      projectNames.set(docSnap.id, { name, clientName, clientId: linked?.clientId ?? null });
      continue;
    }
    const groupKey = clientName ? normalizeName(clientName) : "";
    let group = linked ?? groups.get(groupKey);
    if (!group) {
      group = clientName
        ? { key: `n:${clientName}`, clientId: null, name: clientName, clientTypes: [], projects: [] }
        : { key: "none", clientId: null, name: "", clientTypes: [], projects: [] };
      groups.set(groupKey, group);
    }
    projectNames.set(docSnap.id, { name, clientName, clientId: group.clientId });
    group.projects.push({ id: docSnap.id, name, needsManagerReview: docSnap.get("needsManagerReview") === true });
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
      "clientId",
      "clientName",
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
      "repeat",
      "occurrenceDone",
      "estimatedHours",
      "startTime",
      "endTime",
      "occurrenceTimes",
      "createdAt",
    ).get();
    const today = todayInTimeZone(await businessTimeZone(db, actor.businessId));
    const todayLimit = shiftDateOnly(today, -1);
    for (const docSnap of tasksSnap.docs) {
      const data = docSnap.data();
      if (data.deletedAt) continue;
      if (!isEmployeeOnTask(data, actor.employeeId)) continue;
      const status = String(data.status ?? "") as TaskStatus;
      const repeat = sanitizeRepeat(data.repeat);
      const repeating = isRepeating(repeat);
      const recentlyDone = typeof data.completedDate === "string" && data.completedDate >= todayLimit;
      if (!ACTIVE_TASK_STATUSES.includes(status) && !recentlyDone && !repeating) continue;
      if (repeating && (status === "ARCHIVED" || status === "CANCELLED")) continue;
      const projectId = typeof data.projectId === "string" && data.projectId ? data.projectId : null;
      const project = projectId ? projectNames.get(projectId) : undefined;
      const scheduledDate = typeof data.scheduledDate === "string" ? data.scheduledDate : typeof data.startDate === "string" ? data.startDate : null;
      const clientName = (typeof data.clientName === "string" && data.clientName) || project?.clientName || "";
      const clientId = (typeof data.clientId === "string" && data.clientId) || project?.clientId || groups.get(normalizeName(clientName))?.clientId || null;
      tasks.push({
        id: docSnap.id,
        title: String(data.title ?? "").trim() || "—",
        projectId,
        projectName: project?.name ?? "",
        clientId,
        clientName,
        scheduledDate,
        dueDate: typeof data.dueDate === "string" ? data.dueDate : null,
        repeating,
        today: repeating ? occursOn(repeat, scheduledDate, today) : scheduledDate === today || data.dueDate === today,
        doneToday: repeating ? isDoneOn(sanitizeOccurrenceDone(data.occurrenceDone), today) : data.completedDate === today,
        estimatedHours: typeof data.estimatedHours === "number" ? data.estimatedHours : null,
        // A repeating task's hours changed "רק להיום" count for today.
        ...(() => {
          const times = repeating
            ? timesOnDate({ startTime: data.startTime, endTime: data.endTime, occurrenceTimes: sanitizeOccurrenceTimes(data.occurrenceTimes) }, today)
            : { startTime: data.startTime, endTime: data.endTime };
          return {
            startTime: typeof times.startTime === "string" && TASK_CLOCK.test(times.startTime) ? times.startTime : null,
            endTime: typeof times.endTime === "string" && TASK_CLOCK.test(times.endTime) ? times.endTime : null,
          };
        })(),
        ...(repeating ? { dayTimes: pickerDayTimes(data, repeat, scheduledDate, today) } : {}),
        createdAt: toSafeDate(data.createdAt)?.toISOString() ?? null,
        taskType: sanitizeTaskTypeId(data.taskType ?? data.type),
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

  // Tasks opened by employees that a manager has not looked at yet (review only, never blocking).
  const reviewSnap = await db.collection(tasksPath(actor.businessId)).where("needsManagerReview", "==", true).select("status").get();
  const reviewCount = reviewSnap.docs.filter((docSnap) => !["ARCHIVED", "CANCELLED"].includes(String(docSnap.data().status ?? ""))).length;

  return {
    ok: true as const,
    today,
    from,
    to,
    logs: logs.sort((left, right) => right.date.localeCompare(left.date)),
    attendance,
    reviewCount,
    taskSlots: await readTaskSlots(db, actor.businessId, from, to),
    // Per employee: days before their clock start count "by the tasks" (read-only, nothing written).
    clockStarts: await readClockStarts(db, actor.businessId),
  };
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

import { toSafeDate } from "@/lib/dates/timestamp";
import {
  WORK_LOG_ACTIVITY_TYPES,
  WORK_LOG_STATUSES,
  type WorkLog,
  type WorkLogActivityType,
  type WorkLogEntry,
  type WorkLogHistoryItem,
  type WorkLogStatus,
} from "@/types/work-log";

export const MAX_ENTRIES = 60;
export const MAX_ENTRY_MINUTES = 24 * 60;
export const MAX_DELETED_IDS = 300;
/** Gap between attendance and reported hours that deserves attention. */
export const GAP_ALERT_MINUTES = 30;
/** Edits by the same person within this window are folded into one history record. */
export const HISTORY_MERGE_MINUTES = 10;

const ENTRY_ID = /^[A-Za-z0-9_-]{4,64}$/;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateOnlyValue(value: unknown): value is string {
  return typeof value === "string" && DATE_ONLY.test(value);
}

export function workLogDocId(employeeId: string, date: string) {
  return `${employeeId}_${date}`;
}

export function newEntryId() {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "")
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `e${random.slice(0, 20)}`;
}

export function emptyEntry(id = newEntryId()): WorkLogEntry {
  return {
    id,
    clientId: null,
    clientName: "",
    projectId: null,
    projectName: "",
    taskId: null,
    taskTitle: "",
    sourceSessionId: null,
    description: "",
    activityType: null,
    timeMode: "DURATION",
    startTime: null,
    endTime: null,
    minutes: 0,
    timeEdited: false,
  };
}

// ---------------------------------------------------------------- time

export function clockToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = CLOCK.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes between two HH:MM labels on the same day. Null when missing or end is not after start. */
export function rangeMinutes(startTime: string | null | undefined, endTime: string | null | undefined): number | null {
  const start = clockToMinutes(startTime);
  const end = clockToMinutes(endTime);
  if (start === null || end === null || end <= start) return null;
  return end - start;
}

export function entryMinutes(entry: Pick<WorkLogEntry, "timeMode" | "startTime" | "endTime" | "minutes">) {
  if (entry.timeMode === "RANGE") return rangeMinutes(entry.startTime, entry.endTime) ?? 0;
  return clampMinutes(entry.minutes);
}

function clampMinutes(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.min(MAX_ENTRY_MINUTES, Math.round(number));
}

// ---------------------------------------------------------------- sanitize

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalId(value: unknown) {
  const id = text(value, 128);
  return id || null;
}

/** Normalizes one raw row from the client. Returns null when it has no usable id. */
export function sanitizeEntry(raw: unknown): WorkLogEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const id = text(data.id, 64);
  if (!ENTRY_ID.test(id)) return null;
  const timeMode = data.timeMode === "RANGE" ? "RANGE" : "DURATION";
  // Clock times are kept in both modes: a row may have a start (or an end) and a typed duration.
  const startTime = CLOCK.test(text(data.startTime, 5)) ? text(data.startTime, 5) : null;
  const endTime = CLOCK.test(text(data.endTime, 5)) ? text(data.endTime, 5) : null;
  const activityType = WORK_LOG_ACTIVITY_TYPES.includes(data.activityType as WorkLogActivityType)
    ? (data.activityType as WorkLogActivityType)
    : null;
  const entry: WorkLogEntry = {
    id,
    clientId: optionalId(data.clientId),
    clientName: text(data.clientName, 200),
    projectId: optionalId(data.projectId),
    projectName: text(data.projectName, 200),
    taskId: optionalId(data.taskId),
    taskTitle: text(data.taskTitle, 300),
    sourceSessionId: optionalId(data.sourceSessionId),
    description: text(data.description, 2000),
    activityType,
    timeMode,
    startTime,
    endTime,
    minutes: 0,
    timeEdited: data.timeEdited === true,
  };
  entry.minutes = timeMode === "RANGE" ? rangeMinutes(startTime, endTime) ?? 0 : clampMinutes(data.minutes);
  return entry;
}

export function sanitizeEntries(raw: unknown): WorkLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const sessions = new Set<string>();
  const result: WorkLogEntry[] = [];
  for (const item of raw) {
    const entry = sanitizeEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    // One timer feeds at most one row.
    if (entry.sourceSessionId) {
      if (sessions.has(entry.sourceSessionId)) entry.sourceSessionId = null;
      else sessions.add(entry.sourceSessionId);
    }
    result.push(entry);
    if (result.length >= MAX_ENTRIES) break;
  }
  return result;
}

export function sanitizeIdList(raw: unknown, max = MAX_DELETED_IDS): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw.map((item) => text(item, 64)).filter((id) => ENTRY_ID.test(id));
  return [...new Set(ids)].slice(-max);
}

// ---------------------------------------------------------------- validation

/** Nothing reported yet. A clock time alone (often filled in automatically) does not count. */
export function isBlankEntry(entry: WorkLogEntry) {
  return !entry.clientName
    && !entry.projectName
    && !entry.taskId
    && !entry.description
    && entryMinutes(entry) === 0;
}

export type EntryProblem = "TARGET" | "DESCRIPTION" | "TIME";

/** A task is a full answer to "what did you work on": it stands for the target and the description. */
export function entryProblem(entry: WorkLogEntry): EntryProblem | null {
  if (!entry.clientName && !entry.projectName && !entry.taskId) return "TARGET";
  if (!entry.description && !entry.taskTitle) return "DESCRIPTION";
  if (entryMinutes(entry) <= 0) return "TIME";
  return null;
}

/**
 * Typed duration: "1:30" → 90, "1.5" → 90, "45" → 45 minutes, "2" → 2 hours.
 * Whole numbers up to 12 read as hours, larger ones as minutes. Null while the text is not a duration yet.
 */
export function parseDurationInput(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!text) return null;
  let minutes: number;
  const clock = text.match(/^(\d{1,2}):(\d{1,2})$/);
  if (clock) {
    if (Number(clock[2]) > 59) return null;
    minutes = Number(clock[1]) * 60 + Number(clock[2]);
  } else if (/^\d+(\.\d+)?$/.test(text)) {
    const value = Number(text);
    minutes = text.includes(".") || value <= 12 ? Math.round(value * 60) : Math.round(value);
  } else {
    return null;
  }
  return minutes > 0 && minutes <= MAX_ENTRY_MINUTES ? minutes : null;
}

/** Final "save the log" check: blank rows are dropped, every other row must be complete. */
export function validateForSave(entries: WorkLogEntry[]) {
  const kept = entries.filter((entry) => !isBlankEntry(entry));
  const problems = kept
    .map((entry) => ({ id: entry.id, problem: entryProblem(entry) }))
    .filter((item): item is { id: string; problem: EntryProblem } => item.problem !== null);
  if (!kept.length) return { ok: false as const, error: "EMPTY_LOG", entries: kept, problems };
  if (problems.length) return { ok: false as const, error: "INCOMPLETE_ENTRIES", entries: kept, problems };
  return { ok: true as const, entries: kept, problems };
}

// ---------------------------------------------------------------- summaries

export function summarizeEntries(entries: WorkLogEntry[]) {
  let totalMinutes = 0;
  const projectIds = new Set<string>();
  const clientIds = new Set<string>();
  for (const entry of entries) {
    totalMinutes += entryMinutes(entry);
    if (entry.projectId) projectIds.add(entry.projectId);
    if (entry.clientId) clientIds.add(entry.clientId);
  }
  return { totalMinutes, projectIds: [...projectIds], clientIds: [...clientIds] };
}

/** Label used to group a row in reports: "client · project", or whichever exists. */
export function entryTargetLabel(entry: Pick<WorkLogEntry, "clientName" | "projectName">) {
  if (entry.clientName && entry.projectName && entry.clientName !== entry.projectName) {
    return `${entry.clientName} · ${entry.projectName}`;
  }
  return entry.projectName || entry.clientName || "—";
}

/** Stable key for "per project" totals: project id, else client id, else the label. */
export function entryTargetKey(entry: Pick<WorkLogEntry, "clientId" | "clientName" | "projectId" | "projectName">) {
  if (entry.projectId) return `p:${entry.projectId}`;
  if (entry.clientId) return `c:${entry.clientId}`;
  return `n:${entry.projectName || entry.clientName}`;
}

export function totalsByTarget(entries: WorkLogEntry[]) {
  const map = new Map<string, { key: string; label: string; minutes: number }>();
  for (const entry of entries) {
    const minutes = entryMinutes(entry);
    if (!minutes) continue;
    const key = entryTargetKey(entry);
    const current = map.get(key) ?? { key, label: entryTargetLabel(entry), minutes: 0 };
    current.minutes += minutes;
    map.set(key, current);
  }
  return [...map.values()].sort((left, right) => right.minutes - left.minutes);
}

/** Positive gap = attended more than reported. */
export function attendanceGap(reportedMinutes: number, attendanceMinutes: number) {
  const gap = attendanceMinutes - reportedMinutes;
  return { gap, flagged: Math.abs(gap) > GAP_ALERT_MINUTES };
}

/**
 * Gap as shown to people: "0:12" when less was reported than attended,
 * "+0:12" when more was reported. Render inside dir="ltr" so the sign stays in front.
 */
export function gapLabel(gap: number) {
  const absolute = Math.abs(Math.round(gap));
  const label = `${Math.floor(absolute / 60)}:${String(absolute % 60).padStart(2, "0")}`;
  return gap < 0 ? `+${label}` : label;
}

// ---------------------------------------------------------------- concurrency

/**
 * Merge a save that was based on an older version into the newer stored rows.
 * - Rows the saving device sent win for their id (it holds the latest typing for them).
 * - Rows only on the server (added on another device) are kept.
 * - Anything deleted on any device (tombstones) is dropped, so a stale device cannot revive it.
 */
export function mergeEntries(input: {
  server: WorkLogEntry[];
  client: WorkLogEntry[];
  deletedIds: Iterable<string>;
}): WorkLogEntry[] {
  const deleted = new Set(input.deletedIds);
  const clientById = new Map(input.client.map((entry) => [entry.id, entry]));
  const result: WorkLogEntry[] = [];
  const used = new Set<string>();
  for (const entry of input.server) {
    if (deleted.has(entry.id) || used.has(entry.id)) continue;
    result.push(clientById.get(entry.id) ?? entry);
    used.add(entry.id);
  }
  for (const entry of input.client) {
    if (deleted.has(entry.id) || used.has(entry.id)) continue;
    result.push(entry);
    used.add(entry.id);
  }
  return result.slice(0, MAX_ENTRIES);
}

export function mergeDeletedIds(...lists: Iterable<string>[]) {
  const all: string[] = [];
  for (const list of lists) all.push(...list);
  return [...new Set(all)].slice(-MAX_DELETED_IDS);
}

// ---------------------------------------------------------------- status

/**
 * A draft is marked AUTO_SAVED once its day is over in the business zone.
 * This is a marker only: the log stays editable.
 */
export function shouldAutoClose(log: Pick<WorkLog, "status" | "date">, today: string) {
  return log.status === "DRAFT" && log.date < today;
}

/** The log never locks: the employee may edit any day up to today. */
export function canEditDate(date: string, today: string) {
  return date <= today;
}

/** Changes to a finished day (SAVED / AUTO_SAVED) or to a past day are kept in the history. */
export function needsHistory(stored: Pick<WorkLog, "status"> | null, date: string, today: string) {
  if (date < today) return true;
  return Boolean(stored) && stored!.status !== "DRAFT";
}

function comparable(entry: WorkLogEntry) {
  return {
    target: `${entry.clientName}|${entry.projectName}`,
    task: entry.taskTitle,
    description: entry.description,
    activity: entry.activityType ?? "",
    time: `${entry.startTime ?? ""}-${entry.endTime ?? ""}|${entryMinutes(entry)}`,
  };
}

export type EntryChangeField = keyof ReturnType<typeof comparable>;

export function entriesEqual(left: WorkLogEntry[], right: WorkLogEntry[]) {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => entry.id === right[index].id
    && JSON.stringify(comparable(entry)) === JSON.stringify(comparable(right[index])));
}

export type EntryDiff =
  | { type: "added"; entry: WorkLogEntry }
  | { type: "removed"; entry: WorkLogEntry }
  | { type: "changed"; before: WorkLogEntry; after: WorkLogEntry; fields: EntryChangeField[] };

/** What changed between two versions of the rows (blank rows are ignored). */
export function diffEntries(before: WorkLogEntry[], after: WorkLogEntry[]): EntryDiff[] {
  const oldRows = before.filter((entry) => !isBlankEntry(entry));
  const newRows = after.filter((entry) => !isBlankEntry(entry));
  const oldById = new Map(oldRows.map((entry) => [entry.id, entry]));
  const newIds = new Set(newRows.map((entry) => entry.id));
  const result: EntryDiff[] = [];
  for (const entry of newRows) {
    const previous = oldById.get(entry.id);
    if (!previous) {
      result.push({ type: "added", entry });
      continue;
    }
    const a = comparable(previous);
    const b = comparable(entry);
    const fields = (Object.keys(a) as EntryChangeField[]).filter((field) => a[field] !== b[field]);
    if (fields.length) result.push({ type: "changed", before: previous, after: entry, fields });
  }
  for (const entry of oldRows) {
    if (!newIds.has(entry.id)) result.push({ type: "removed", entry });
  }
  return result;
}

/** Whether a new edit should be folded into the latest history record instead of opening a new one. */
export function canFoldHistory(last: Pick<WorkLogHistoryItem, "byUserId" | "at"> | null, userId: string, now: Date) {
  if (!last?.at || last.byUserId !== userId) return false;
  return now.getTime() - last.at.getTime() <= HISTORY_MERGE_MINUTES * 60_000;
}

/** Most recent auto-saved day (before today) the employee has not acknowledged. */
export function pendingReminder(
  logs: Array<Pick<WorkLog, "date" | "status" | "reminderDismissedAt">>,
  today: string,
) {
  return logs
    .filter((log) => log.status === "AUTO_SAVED" && log.date < today && !log.reminderDismissedAt)
    .sort((left, right) => right.date.localeCompare(left.date))[0] ?? null;
}

// ---------------------------------------------------------------- conversion

function asStatus(value: unknown): WorkLogStatus {
  return WORK_LOG_STATUSES.includes(value as WorkLogStatus) ? (value as WorkLogStatus) : "DRAFT";
}

function stringOrNull(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Works for Firestore data (Timestamps) and for JSON from the API (ISO strings). */
export function toWorkLog(id: string, data: Record<string, unknown>): WorkLog {
  const entries = sanitizeEntries(data.entries);
  return {
    id,
    businessId: typeof data.businessId === "string" ? data.businessId : "",
    employeeId: typeof data.employeeId === "string" ? data.employeeId : "",
    userId: typeof data.userId === "string" ? data.userId : "",
    date: typeof data.date === "string" ? data.date : "",
    status: asStatus(data.status),
    entries,
    deletedEntryIds: stringList(data.deletedEntryIds),
    version: typeof data.version === "number" && Number.isFinite(data.version) ? data.version : 0,
    totalMinutes: typeof data.totalMinutes === "number" ? data.totalMinutes : summarizeEntries(entries).totalMinutes,
    projectIds: stringList(data.projectIds),
    clientIds: stringList(data.clientIds),
    savedAt: toSafeDate(data.savedAt),
    savedByUserId: stringOrNull(data.savedByUserId),
    autoSavedAt: toSafeDate(data.autoSavedAt),
    editedAfterFinishAt: toSafeDate(data.editedAfterFinishAt),
    editedAfterFinishByUserId: stringOrNull(data.editedAfterFinishByUserId),
    historyCount: typeof data.historyCount === "number" && Number.isFinite(data.historyCount) ? data.historyCount : 0,
    reminderDismissedAt: toSafeDate(data.reminderDismissedAt),
    createdAt: toSafeDate(data.createdAt),
    updatedAt: toSafeDate(data.updatedAt),
  };
}

export function serializeWorkLog(log: WorkLog) {
  const iso = (value: Date | null) => (value ? value.toISOString() : null);
  return {
    ...log,
    savedAt: iso(log.savedAt),
    autoSavedAt: iso(log.autoSavedAt),
    editedAfterFinishAt: iso(log.editedAfterFinishAt),
    reminderDismissedAt: iso(log.reminderDismissedAt),
    createdAt: iso(log.createdAt),
    updatedAt: iso(log.updatedAt),
  };
}

// ---------------------------------------------------------------- CSV

function csvCell(value: string | number) {
  const raw = String(value);
  return /[",\n\r]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

/** UTF-8 CSV with BOM so Excel opens Hebrew/Arabic correctly. */
export function toCsv(rows: Array<Array<string | number>>) {
  return `﻿${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

// ---------------------------------------------------------------- task timers

export type TimerSessionInput = {
  id: string;
  taskId: string | null;
  kind: "ATTENDANCE" | "TASK";
  status: "OPEN" | "CLOSED";
  startTime: string;
  endTime: string | null;
  minutes: number;
};

/**
 * Finished task-timer sessions of the day that no row uses yet (rows deleted from the log
 * free their timer again). Open timers are not offered until they stop.
 */
export function unusedTimerSessions<T extends TimerSessionInput>(sessions: T[], entries: Pick<WorkLogEntry, "sourceSessionId">[]) {
  const used = new Set(entries.map((entry) => entry.sourceSessionId).filter(Boolean));
  return sessions
    .filter((session) => session.kind === "TASK" && session.taskId && session.status === "CLOSED" && session.minutes > 0 && !used.has(session.id))
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
}

export function toWorkLogHistoryItem(id: string, data: Record<string, unknown>): WorkLogHistoryItem {
  return {
    id,
    startedAt: toSafeDate(data.startedAt),
    at: toSafeDate(data.at),
    byUserId: typeof data.byUserId === "string" ? data.byUserId : "",
    byEmployeeId: stringOrNull(data.byEmployeeId),
    statusBefore: asStatus(data.statusBefore),
    beforeEntries: sanitizeEntries(data.beforeEntries),
    afterEntries: sanitizeEntries(data.afterEntries),
  };
}

export function serializeHistoryItem(item: WorkLogHistoryItem) {
  return {
    ...item,
    startedAt: item.startedAt ? item.startedAt.toISOString() : null,
    at: item.at ? item.at.toISOString() : null,
  };
}

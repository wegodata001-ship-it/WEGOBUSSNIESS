import { toSafeDate } from "@/lib/dates/timestamp";
import {
  WORK_LOG_ACTIVITY_TYPES,
  WORK_LOG_STATUSES,
  type WorkLog,
  type WorkLogActivityType,
  type WorkLogEntry,
  type WorkLogStatus,
} from "@/types/work-log";

export const MAX_ENTRIES = 60;
export const MAX_ENTRY_MINUTES = 24 * 60;
export const MAX_DELETED_IDS = 300;
/** Gap between attendance and reported hours that deserves attention. */
export const GAP_ALERT_MINUTES = 30;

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
  const startTime = timeMode === "RANGE" && CLOCK.test(text(data.startTime, 5)) ? text(data.startTime, 5) : null;
  const endTime = timeMode === "RANGE" && CLOCK.test(text(data.endTime, 5)) ? text(data.endTime, 5) : null;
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

export function isBlankEntry(entry: WorkLogEntry) {
  return !entry.clientName
    && !entry.projectName
    && !entry.taskId
    && !entry.description
    && entryMinutes(entry) === 0
    && !entry.startTime
    && !entry.endTime;
}

export type EntryProblem = "TARGET" | "DESCRIPTION" | "TIME";

export function entryProblem(entry: WorkLogEntry): EntryProblem | null {
  if (!entry.clientName && !entry.projectName) return "TARGET";
  if (!entry.description) return "DESCRIPTION";
  if (entryMinutes(entry) <= 0) return "TIME";
  return null;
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

type StatusShape = Pick<WorkLog, "status" | "date" | "reopenedOn">;

/**
 * A draft closes automatically once its day is over in the business zone.
 * A log a manager reopened stays open through the day it was reopened.
 */
export function shouldAutoClose(log: StatusShape, today: string) {
  if (log.status !== "DRAFT") return false;
  if (log.date >= today) return false;
  if (log.reopenedOn && log.reopenedOn >= today) return false;
  return true;
}

/** The employee may type in this log right now. A missing log can only be started for today. */
export function isLogEditable(log: StatusShape | null, date: string, today: string) {
  if (!log) return date === today;
  return log.status === "DRAFT" && !shouldAutoClose(log, today);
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
    reopenedAt: toSafeDate(data.reopenedAt),
    reopenedByUserId: stringOrNull(data.reopenedByUserId),
    reopenedOn: stringOrNull(data.reopenedOn),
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
    reopenedAt: iso(log.reopenedAt),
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

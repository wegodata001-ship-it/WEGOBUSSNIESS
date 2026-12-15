/**
 * The hours of a task ("עריכת שעות" in the task details).
 *
 * A one-time task simply gets new start/end. A repeating task asks first:
 * - "רק להיום": saved as an exception for that one day in `occurrenceTimes[date]`; the series is unchanged.
 * - "לכל הימים הבאים": the series' own start/end change, and exceptions from that day on are dropped.
 */
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { isRepeating, occursOn, sanitizeRepeat, type TaskRepeat } from "@/lib/tasks/recurrence";

export type OccurrenceTime = {
  startTime: string;
  endTime: string;
  at: string;
  byUserId: string;
  /**
   * The series' old hours, kept on a past day when the series changed "לכל הימים הבאים", so that
   * day still shows the hours it had. Not a "שונה להיום" change.
   */
  kept?: boolean;
};
export type TimesScope = "day" | "series";

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function clock(value: unknown) {
  return typeof value === "string" && CLOCK.test(value.trim()) ? value.trim() : null;
}

function minutes(value: string) {
  const [hours, mins] = value.split(":").map(Number);
  return hours * 60 + mins;
}

/** Reads the stored `occurrenceTimes` map, keeping only real days with valid hours. */
export function sanitizeOccurrenceTimes(value: unknown): Record<string, OccurrenceTime> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, OccurrenceTime> = {};
  for (const [date, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!DATE.test(date) || !raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const startTime = clock(item.startTime);
    const endTime = clock(item.endTime);
    if (!startTime || !endTime) continue;
    out[date] = {
      startTime,
      endTime,
      at: typeof item.at === "string" ? item.at : "",
      byUserId: typeof item.byUserId === "string" ? item.byUserId : "",
      ...(item.kept === true ? { kept: true } : {}),
    };
  }
  return out;
}

/** The hours of a task on one day: that day's exception, else the task's own hours. */
export function timesOnDate(
  task: { startTime?: string | null; endTime?: string | null; occurrenceTimes?: Record<string, OccurrenceTime> | null },
  date: string,
): { startTime: string | null; endTime: string | null; exception: boolean } {
  const own = task.occurrenceTimes?.[date];
  if (own) return { startTime: own.startTime, endTime: own.endTime, exception: !own.kept };
  return { startTime: task.startTime ?? null, endTime: task.endTime ?? null, exception: false };
}

type TaskPeople = {
  createdByUserId?: string | null;
  assigneeId?: string | null;
  assigneeEmployeeId?: string | null;
  collaboratorIds?: string[];
  assigneeEmployeeIds?: string[];
  participantIds?: string[];
};

/**
 * Who may change the hours (and the notes) of a task: a manager/owner, whoever created it,
 * and the people doing it (main doer or participant). Nothing else changes through this path.
 */
export function canEditTaskTimes(
  actor: { uid: string; employeeId: string | null; canManage: boolean },
  task: TaskPeople,
) {
  if (actor.canManage) return true;
  if (task.createdByUserId && task.createdByUserId === actor.uid) return true;
  return isEmployeeOnTask(task, actor.employeeId);
}

export type TimesEditError = "INVALID_TIME" | "END_BEFORE_START" | "INVALID_DATE" | "NOT_ON_DAY";

export type TimesEdit = { scope: TimesScope; date: string | null; startTime: string; endTime: string };

/** Checks a request to change the hours. A one-time task always changes "for all" (it has one day). */
export function readTimesEdit(
  raw: { startTime?: unknown; endTime?: unknown; scope?: unknown; date?: unknown },
  task: { repeat?: unknown; scheduledDate?: string | null; startDate?: string | null; dueDate?: string | null },
): { ok: true; edit: TimesEdit } | { ok: false; error: TimesEditError } {
  const startTime = clock(raw.startTime);
  const endTime = clock(raw.endTime);
  if (!startTime || !endTime) return { ok: false, error: "INVALID_TIME" };
  if (minutes(endTime) <= minutes(startTime)) return { ok: false, error: "END_BEFORE_START" };
  const repeat: TaskRepeat = sanitizeRepeat(task.repeat);
  if (!isRepeating(repeat) || raw.scope !== "day") {
    const date = typeof raw.date === "string" && DATE.test(raw.date) ? raw.date : null;
    return { ok: true, edit: { scope: "series", date: isRepeating(repeat) ? date : null, startTime, endTime } };
  }
  if (typeof raw.date !== "string" || !DATE.test(raw.date)) return { ok: false, error: "INVALID_DATE" };
  const first = task.scheduledDate || task.startDate || task.dueDate || null;
  if (!occursOn(repeat, first, raw.date)) return { ok: false, error: "NOT_ON_DAY" };
  return { ok: true, edit: { scope: "day", date: raw.date, startTime, endTime } };
}

/** How many days back the task details list ("ימים") and the kept hours of past days reach. */
export const HISTORY_DAYS = 14;

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * The fields to write for an hours change. `remove` is the database's "delete this field" marker
 * (passed in so the rule stays free of the database library).
 *
 * "לכל הימים הבאים" changes the series from that day on. Past days (up to HISTORY_DAYS back) that had
 * the series' hours keep them (`kept`), so a day's hours never change because another day changed.
 */
export function timesEditPatch(
  edit: TimesEdit,
  existing: {
    occurrenceTimes?: unknown;
    startTime?: unknown;
    endTime?: unknown;
    repeat?: unknown;
    scheduledDate?: unknown;
    startDate?: unknown;
    dueDate?: unknown;
  },
  meta: { byUserId: string; at: string; remove: unknown },
): Record<string, unknown> {
  if (edit.scope === "day" && edit.date) {
    return {
      occurrenceTimes: {
        [edit.date]: { startTime: edit.startTime, endTime: edit.endTime, at: meta.at, byUserId: meta.byUserId },
      },
    };
  }
  const patch: Record<string, unknown> = { startTime: edit.startTime, endTime: edit.endTime };
  // "From now on": a one-day change on this day or later would hide the new hours, so it goes.
  const from = edit.date;
  const current = sanitizeOccurrenceTimes(existing.occurrenceTimes);
  const stale = from ? Object.keys(current).filter((date) => date >= from) : [];
  const changes: Record<string, unknown> = Object.fromEntries(stale.map((date) => [date, meta.remove]));
  const oldStart = clock(existing.startTime);
  const oldEnd = clock(existing.endTime);
  const repeat = sanitizeRepeat(existing.repeat);
  if (from && oldStart && oldEnd && isRepeating(repeat) && (oldStart !== edit.startTime || oldEnd !== edit.endTime)) {
    const dateText = (value: unknown) => (typeof value === "string" && DATE.test(value) ? value : null);
    const first = dateText(existing.scheduledDate) || dateText(existing.startDate) || dateText(existing.dueDate);
    for (let date = addDays(from, -HISTORY_DAYS); date < from; date = addDays(date, 1)) {
      if (current[date] || !occursOn(repeat, first, date)) continue;
      changes[date] = { startTime: oldStart, endTime: oldEnd, at: meta.at, byUserId: meta.byUserId, kept: true };
    }
  }
  if (Object.keys(changes).length) patch.occurrenceTimes = changes;
  return patch;
}

/** "7:30" — how long from start to end; null when either is missing or end is not after start. */
export function clockSpan(startTime: string | null | undefined, endTime: string | null | undefined) {
  const start = clock(startTime);
  const end = clock(endTime);
  if (!start || !end) return null;
  const total = minutes(end) - minutes(start);
  if (total <= 0) return null;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * The one way the hours of a task are written everywhere: "08:00–15:30 · 7:30" (start–end · length),
 * "08:00" with a start only, "—" with none. Always shown left-to-right (see TaskTimeText).
 */
export function taskTimeLabel(startTime: string | null | undefined, endTime: string | null | undefined) {
  const start = clock(startTime);
  const end = clock(endTime);
  if (!start) return "—";
  if (!end) return start;
  const span = clockSpan(start, end);
  return span ? `${start}–${end} · ${span}` : `${start}–${end}`;
}

type TimedTask = {
  startTime?: string | null;
  endTime?: string | null;
  occurrenceTimes?: Record<string, OccurrenceTime> | null;
  repeat?: TaskRepeat | null;
  scheduledDate?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
};

function firstDayOf(task: TimedTask) {
  return task.scheduledDate || task.startDate || task.dueDate || null;
}

/**
 * The hours of a task as shown for one day. A repeating task that comes up that day shows that day's
 * hours ("שונה להיום" when changed for that day only); any other task shows its own hours.
 * `day` is the day whose hours are shown: null for a one-time task or a day it does not come up.
 */
export function taskTimesForDay(task: TimedTask, day: string) {
  const repeat = task.repeat ?? null;
  if (isRepeating(repeat) && occursOn(repeat, firstDayOf(task), day)) {
    return { ...timesOnDate(task, day), day: day as string | null };
  }
  return { startTime: task.startTime ?? null, endTime: task.endTime ?? null, exception: false, day: null as string | null };
}

/** "15/12/2026" from "2026-12-15"; "—" when there is no date. */
export function ddmmyyyy(date: string | null | undefined) {
  if (!date) return "—";
  const [year, month, day] = date.split("-");
  return year && month && day ? `${day}/${month}/${year}` : date;
}

/**
 * The "תאריך" column next to "זמן": the day whose hours are shown — today for a repeating task that
 * comes up today — else the task's own day. DD/MM/YYYY.
 */
export function taskTableDateLabel(task: TimedTask, today: string) {
  return ddmmyyyy(taskTimesForDay(task, today).day ?? firstDayOf(task));
}

export type TaskDayRow = { date: string; startTime: string | null; endTime: string | null; exception: boolean; done: boolean };

/**
 * "ימים" in the details of a repeating task: each day it came up in the last HISTORY_DAYS days
 * (today first) with that day's hours and whether it was marked "בוצע".
 */
export function taskDayHistory(
  task: TimedTask & { occurrenceDone?: Record<string, unknown> | null },
  today: string,
  days = HISTORY_DAYS,
): TaskDayRow[] {
  const repeat = task.repeat ?? null;
  if (!isRepeating(repeat) || !DATE.test(today)) return [];
  const first = firstDayOf(task);
  const rows: TaskDayRow[] = [];
  for (let back = 0; back < days; back += 1) {
    const date = addDays(today, -back);
    if (first && date < first) break;
    if (!occursOn(repeat, first, date)) continue;
    rows.push({ date, ...timesOnDate(task, date), done: Boolean(task.occurrenceDone?.[date]) });
  }
  return rows;
}

/** Weekday numbers (0 = Sunday) → "א–ה" for a run of 3+ days in a row, else "א, ג, ה". */
export function compactWeekdays(days: number[], letters: readonly string[]) {
  const sorted = [...new Set(days)].filter((day) => day >= 0 && day <= 6).sort((left, right) => left - right);
  const parts: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    let end = index;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end += 1;
    if (end - index >= 2) parts.push(`${letters[sorted[index]]}–${letters[sorted[end]]}`);
    else for (let at = index; at <= end; at += 1) parts.push(letters[sorted[at]]);
    index = end + 1;
  }
  return parts.join(", ");
}

/**
 * The hours of a task ("עריכת שעות" in the task details).
 *
 * A one-time task simply gets new start/end. A repeating task asks first:
 * - "רק להיום": saved as an exception for that one day in `occurrenceTimes[date]`; the series is unchanged.
 * - "לכל הימים הבאים": the series' own start/end change, and exceptions from that day on are dropped.
 */
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { isRepeating, occursOn, sanitizeRepeat, type TaskRepeat } from "@/lib/tasks/recurrence";

export type OccurrenceTime = { startTime: string; endTime: string; at: string; byUserId: string };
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
  if (own) return { startTime: own.startTime, endTime: own.endTime, exception: true };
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

/**
 * The fields to write for an hours change. `remove` is the database's "delete this field" marker
 * (passed in so the rule stays free of the database library).
 */
export function timesEditPatch(
  edit: TimesEdit,
  existing: { occurrenceTimes?: unknown },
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
  const stale = from
    ? Object.keys(sanitizeOccurrenceTimes(existing.occurrenceTimes)).filter((date) => date >= from)
    : [];
  if (stale.length) patch.occurrenceTimes = Object.fromEntries(stale.map((date) => [date, meta.remove]));
  return patch;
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

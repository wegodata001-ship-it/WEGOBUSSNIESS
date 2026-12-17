import { isRepeating, occursOn, type TaskRepeat } from "@/lib/tasks/recurrence";
import { timesOnDate, type OccurrenceTime } from "@/lib/tasks/task-schedule";
import { shiftDateOnly } from "@/lib/dates/format";

/**
 * Tasks page: sort by date and the "מתאריך" / "עד תאריך" filter.
 * Pure functions — no Firestore, nothing stored.
 */

export type DateSortDir = "desc" | "asc";
export const DEFAULT_DATE_SORT: DateSortDir = "desc";

type DatedTask = {
  id?: string;
  title?: string;
  scheduledDate?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  repeat?: TaskRepeat | null;
  occurrenceTimes?: Record<string, OccurrenceTime> | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string | null | undefined): value is string => Boolean(value && DATE.test(value));

/** Reads "asc"/"desc" (e.g. from the URL); anything else is the default (new → old). */
export function readDateSort(value: string | null | undefined): DateSortDir {
  return value === "asc" ? "asc" : DEFAULT_DATE_SORT;
}

function firstDayOf(task: DatedTask) {
  const day = task.scheduledDate || task.startDate || task.dueDate || null;
  return isDate(day) ? day : null;
}

/** A weekly pattern repeats every 7 days, so 7 days are enough to find an occurrence of a rule. */
const WEEK = 7;

/**
 * The first day of a repeating task in [from, to] (either end may be open), or null.
 * `to` open: a DAILY / WEEKLY / WEEKDAYS rule with no "until" always comes up again.
 */
function firstOccurrenceIn(task: DatedTask, from: string | null, to: string | null): string | null {
  const repeat = task.repeat ?? null;
  const first = firstDayOf(task);
  if (!repeat) return null;
  if (repeat.kind === "DATES") {
    return repeat.dates.find((date) => (!from || date >= from) && (!to || date <= to)) ?? null;
  }
  let lo = from;
  if (first && (!lo || first > lo)) lo = first;
  let hi = to;
  if (repeat.until && (!hi || repeat.until < hi)) hi = repeat.until;
  if (!lo) lo = hi ? shiftDateOnly(hi, -(WEEK - 1)) : null;
  if (!lo) return null;
  if (hi && hi < lo) return null;
  for (let index = 0; index < WEEK; index += 1) {
    const date = shiftDateOnly(lo, index);
    if (hi && date > hi) break;
    if (occursOn(repeat, first, date)) return date;
  }
  return null;
}

/** The last day of a repeating task on or before `date`, or null (looks back at most one week before its end). */
function lastOccurrenceBy(task: DatedTask, date: string): string | null {
  const repeat = task.repeat ?? null;
  const first = firstDayOf(task);
  if (!repeat) return null;
  if (repeat.kind === "DATES") return [...repeat.dates].reverse().find((day) => day <= date) ?? null;
  let hi = date;
  if (repeat.until && repeat.until < hi) hi = repeat.until;
  for (let index = 0; index < WEEK; index += 1) {
    const day = shiftDateOnly(hi, -index);
    if (first && day < first) break;
    if (occursOn(repeat, first, day)) return day;
  }
  return null;
}

/**
 * The day (and start time) a task sorts by. A one-time task: its own date. A repeating task: its
 * nearest coming day (today or later); when the series has ended, its last day. No date → null.
 */
export function taskSortKey(task: DatedTask, today: string): { date: string; time: string | null } | null {
  if (isRepeating(task.repeat)) {
    const date = firstOccurrenceIn(task, today, null) ?? lastOccurrenceBy(task, today);
    if (!date) return null;
    return { date, time: timesOnDate(task, date).startTime || null };
  }
  const date = firstDayOf(task);
  return date ? { date, time: task.startTime || null } : null;
}

/**
 * Sorts by date (new → old by default); within one day by start time (earliest first, no time last).
 * A task with no date always goes to the end. Returns a new array.
 */
export function sortTasksByDate<T extends DatedTask>(tasks: readonly T[], dir: DateSortDir, today: string): T[] {
  const keyed = tasks.map((task, index) => ({ task, index, key: taskSortKey(task, today) }));
  keyed.sort((a, b) => {
    if (!a.key || !b.key) {
      if (a.key) return -1;
      if (b.key) return 1;
      return a.index - b.index;
    }
    if (a.key.date !== b.key.date) {
      const byDate = a.key.date < b.key.date ? -1 : 1;
      return dir === "asc" ? byDate : -byDate;
    }
    if (a.key.time !== b.key.time) {
      if (!a.key.time) return 1;
      if (!b.key.time) return -1;
      return a.key.time < b.key.time ? -1 : 1;
    }
    return a.index - b.index;
  });
  return keyed.map((item) => item.task);
}

export type DateRangeState = { from: string; to: string; invalid: boolean; active: boolean };

/** "עד" before "מתאריך" → invalid: a short message is shown and nothing is filtered. */
export function readDateRange(from: string | null | undefined, to: string | null | undefined): DateRangeState {
  const cleanFrom = isDate(from?.trim()) ? from!.trim() : "";
  const cleanTo = isDate(to?.trim()) ? to!.trim() : "";
  const invalid = Boolean(cleanFrom && cleanTo && cleanTo < cleanFrom);
  return { from: cleanFrom, to: cleanTo, invalid, active: !invalid && Boolean(cleanFrom || cleanTo) };
}

/**
 * Is the task in the range? Either end may be empty: only "from" → that day onward; only "to" →
 * up to and including that day. A repeating task is in when one of its days falls inside.
 * No range (or an invalid one) → every task. A task with no date is out whenever a range is set.
 */
export function taskInDateRange(task: DatedTask, from: string | null | undefined, to: string | null | undefined) {
  const range = readDateRange(from, to);
  if (!range.active) return true;
  if (isRepeating(task.repeat)) return firstOccurrenceIn(task, range.from || null, range.to || null) !== null;
  const date = firstDayOf(task);
  if (!date) return false;
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

export type DatePreset = "today" | "week" | "month" | "prevMonth";
export const DATE_PRESETS: readonly DatePreset[] = ["today", "week", "month", "prevMonth"];

function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

function monthEnd(date: string) {
  const [year, month] = date.split("-").map(Number);
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return shiftDateOnly(next, -1);
}

/** Quick ranges. The week is Sunday–Saturday, as in the rest of the system. */
export function presetRange(preset: DatePreset, today: string): { from: string; to: string } {
  if (preset === "today") return { from: today, to: today };
  if (preset === "week") {
    const [year, month, day] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const from = shiftDateOnly(today, -weekday);
    return { from, to: shiftDateOnly(from, 6) };
  }
  if (preset === "month") return { from: monthStart(today), to: monthEnd(today) };
  const prev = shiftDateOnly(monthStart(today), -1);
  return { from: monthStart(prev), to: monthEnd(prev) };
}

/** Which quick range the current from/to equals, if any (to highlight its chip). */
export function activePreset(from: string, to: string, today: string): DatePreset | null {
  return DATE_PRESETS.find((preset) => {
    const range = presetRange(preset, today);
    return range.from === from && range.to === to;
  }) ?? null;
}

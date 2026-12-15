import { shiftDateOnly, type DateOnly } from "@/lib/dates/format";
import { isArchivedTaskStatus, isOverdue } from "@/lib/admin/time";
import { timesOnDate } from "@/lib/tasks/task-schedule";
import { isDoneTaskStatus, type Task } from "@/types/task";
import type { Meeting } from "@/types/meeting";
import { isDoneOn, isRepeating, occursOn } from "@/lib/tasks/recurrence";

export const WEEK_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"] as const;

export type DayLoad = "empty" | "some" | "many" | "overdue" | "done";

export function workDate(task: Pick<Task, "scheduledDate" | "startDate" | "dueDate">) {
  return task.scheduledDate || task.startDate || task.dueDate;
}

/** Does the task come up on this day? A repeating task comes up on each of its days. */
export function taskOnDate(task: Pick<Task, "scheduledDate" | "startDate" | "dueDate" | "repeat">, date: string) {
  if (isRepeating(task.repeat)) return occursOn(task.repeat, workDate(task) ?? null, date);
  return workDate(task) === date;
}

/**
 * The task as it looks on one day: a repeating task shows as done only on the days it was marked
 * done (its own status stays open so it comes back the next time).
 */
export function taskForDate<T extends Task>(task: T, date: string): T {
  if (!isRepeating(task.repeat)) return task;
  // Each day shows its own hours: changed "רק להיום", kept from before a series change, or the series'.
  const times = timesOnDate(task, date);
  const dated = task.occurrenceTimes?.[date] ? { ...task, startTime: times.startTime, endTime: times.endTime } : task;
  return isDoneOn(task.occurrenceDone, date) ? { ...dated, status: "COMPLETED" } : dated;
}

/** Is the task late on this day of the calendar? A repeating task: only a past day not marked "בוצע". */
export function lateOnDate(task: Task, date: string, today: string) {
  if (!isRepeating(task.repeat)) return isOverdue(task, today);
  if (date >= today || isDoneOn(task.occurrenceDone, date)) return false;
  return isOverdue(task, today) && taskOnDate(task, date);
}

export function weekStartSunday(date: DateOnly): DateOnly {
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return shiftDateOnly(date, -utc.getUTCDay());
}

export function weekDays(anchor: DateOnly) {
  const start = weekStartSunday(anchor);
  return Array.from({ length: 7 }, (_, index) => shiftDateOnly(start, index));
}

export function monthDays(anchor: DateOnly) {
  const [year, month] = anchor.split("-").map(Number);
  const first = `${year}-${String(month).padStart(2, "0")}-01` as DateOnly;
  const nextMonth = (month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`) as DateOnly;
  const last = shiftDateOnly(nextMonth, -1);
  const start = weekStartSunday(first);
  const end = shiftDateOnly(weekStartSunday(last), 6);
  const days: DateOnly[] = [];
  let cursor = start;
  while (cursor <= end) {
    days.push(cursor);
    cursor = shiftDateOnly(cursor, 1);
  }
  return { days, first, last, month, year };
}

export function shortDay(date: string) {
  const [, month, day] = date.split("-");
  return `${day}/${month}`;
}

export function dayLoad(
  date: string,
  today: string,
  tasks: Task[],
  meetings: Meeting[],
): DayLoad {
  const dayTasks = tasks.filter((task) => taskOnDate(task, date)).map((task) => taskForDate(task, date));
  const dayMeetings = meetings.filter((item) => item.date === date && item.status !== "CANCELLED");
  if (tasks.some((task) => taskOnDate(task, date) && lateOnDate(task, date, today))) return "overdue";
  if (!dayTasks.length && !dayMeetings.length) return "empty";
  const unfinished = dayTasks.filter((task) => !isDoneTaskStatus(task.status) && !isArchivedTaskStatus(task.status));
  if (dayTasks.length && !unfinished.length && !dayMeetings.length) return "done";
  return dayTasks.length + dayMeetings.length > 1 ? "many" : "some";
}

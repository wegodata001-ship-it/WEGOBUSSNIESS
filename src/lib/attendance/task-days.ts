import { isRepeating, occursOn, type TaskRepeat } from "@/lib/tasks/recurrence";
import { timesOnDate, type OccurrenceTime } from "@/lib/tasks/task-schedule";

/**
 * Work on a day seen from the tasks: an employee who does (or takes part in) a task that has a
 * start and an end on that day worked then — even without clocking in. Done tasks count too; a
 * repeating task counts on each day it comes up, with that day's hours. Read-only.
 */

export type TaskSlot = {
  employeeId: string;
  date: string;
  taskId: string;
  title: string;
  projectId: string | null;
  startTime: string;
  endTime: string;
  minutes: number;
};

export type TaskForSlots = {
  id: string;
  title?: string | null;
  status?: string | null;
  deletedAt?: unknown;
  projectId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  occurrenceTimes?: Record<string, OccurrenceTime> | null;
  repeat?: TaskRepeat | null;
  scheduledDate?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeId?: string | null;
  assigneeEmployeeId?: string | null;
  collaboratorIds?: string[] | null;
  assigneeEmployeeIds?: string[] | null;
  participantIds?: string[] | null;
};

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Never counted: cancelled, rejected and archived tasks (and deleted ones). */
const SKIPPED_STATUSES = new Set(["CANCELLED", "REJECTED", "ARCHIVED"]);
const MAX_DAYS = 400;

function clockMinutes(value: string) {
  const match = CLOCK.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function nextDay(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** The employees doing the task: main doer and participants. */
export function taskPeople(task: TaskForSlots) {
  const ids = [
    task.assigneeId,
    task.assigneeEmployeeId,
    ...(task.collaboratorIds ?? []),
    ...(task.assigneeEmployeeIds ?? []),
    ...(task.participantIds ?? []),
  ].filter((id): id is string => typeof id === "string" && Boolean(id.trim()));
  return [...new Set(ids)];
}

/** Every (employee, day) a task was worked on in [from, to], with that day's hours. */
export function taskSlotsInRange(
  tasks: TaskForSlots[],
  range: { from: string; to: string; employeeId?: string | null },
): TaskSlot[] {
  if (!DATE.test(range.from) || !DATE.test(range.to) || range.to < range.from) return [];
  const slots: TaskSlot[] = [];
  for (const task of tasks) {
    if (task.deletedAt || SKIPPED_STATUSES.has(String(task.status ?? ""))) continue;
    const people = taskPeople(task).filter((id) => !range.employeeId || id === range.employeeId);
    if (!people.length) continue;
    const first = task.scheduledDate || task.startDate || task.dueDate || null;
    const days: string[] = [];
    if (isRepeating(task.repeat)) {
      let day = first && first > range.from ? first : range.from;
      for (let count = 0; day <= range.to && count < MAX_DAYS; count += 1, day = nextDay(day)) {
        if (occursOn(task.repeat, first, day)) days.push(day);
      }
    } else if (first && first >= range.from && first <= range.to) {
      days.push(first);
    }
    for (const date of days) {
      const times = timesOnDate(task, date);
      if (!times.startTime || !times.endTime) continue;
      const start = clockMinutes(times.startTime);
      const end = clockMinutes(times.endTime);
      if (start === null || end === null || end <= start) continue;
      for (const employeeId of people) {
        slots.push({
          employeeId,
          date,
          taskId: task.id,
          title: (task.title ?? "").trim(),
          projectId: task.projectId ?? null,
          startTime: times.startTime,
          endTime: times.endTime,
          minutes: end - start,
        });
      }
    }
  }
  return slots.sort((left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime));
}

/** Slots grouped by `${employeeId}_${date}`. */
export function slotsByDay(slots: TaskSlot[]) {
  const map = new Map<string, TaskSlot[]>();
  for (const slot of slots) {
    const key = `${slot.employeeId}_${slot.date}`;
    map.set(key, [...(map.get(key) ?? []), slot]);
  }
  return map;
}

/**
 * Suggested in/out for a day without clock-in: the earliest start and the latest end of the
 * day's tasks and logged rows that have hours. Empty when nothing on the day has hours.
 */
export function suggestedShift(input: {
  slots: Array<{ startTime: string; endTime: string }>;
  entries: Array<{ startTime: string | null; endTime: string | null }>;
}) {
  const starts = [...input.slots.map((slot) => slot.startTime), ...input.entries.map((entry) => entry.startTime)]
    .filter((value): value is string => typeof value === "string" && CLOCK.test(value))
    .sort();
  const ends = [...input.slots.map((slot) => slot.endTime), ...input.entries.map((entry) => entry.endTime)]
    .filter((value): value is string => typeof value === "string" && CLOCK.test(value))
    .sort();
  return { startTime: starts[0] ?? "", endTime: ends.at(-1) ?? "" };
}

import { settleTime, taskTimesOn } from "@/lib/work-log/entry-time";
import { isBlankEntry } from "@/lib/work-log/rules";
import type { WorkLogEntry } from "@/types/work-log";

type TaskLike = {
  id: string;
  today: boolean;
  createdAt: string | null;
  startTime?: string | null;
  endTime?: string | null;
  scheduledDate: string | null;
  repeating: boolean;
};

/**
 * Today's tasks (repeating ones included) that have no row in the log yet, in the order the
 * tasks were added (createdAt). A task that already has a row is never offered again.
 */
export function tasksNotInLog<T extends TaskLike>(tasks: T[], entries: Array<Pick<WorkLogEntry, "taskId">>): T[] {
  const used = new Set(entries.map((entry) => entry.taskId).filter(Boolean));
  const seen = new Set<string>();
  return tasks
    .filter((task) => {
      if (!task.today || used.has(task.id) || seen.has(task.id)) return false;
      seen.add(task.id);
      return true;
    })
    .sort((left, right) => (left.createdAt ?? "9999").localeCompare(right.createdAt ?? "9999"));
}

/**
 * "Add all of today's tasks": one row per task not in the log yet. A task with its own hours for
 * the day brings them (and the duration); otherwise the row starts where the row above it ended
 * (the first row of an empty day: the clock-in time) and the duration is left for the employee.
 * Only rows are added — the tasks themselves are not marked done.
 */
export function buildAllTaskRows<T extends TaskLike>(input: {
  tasks: T[];
  entries: WorkLogEntry[];
  date: string;
  today: string;
  attendanceStart: string | null;
  /** Subject + description for the task's row (an empty row otherwise). */
  toEntry: (task: T) => WorkLogEntry;
}): WorkLogEntry[] {
  const existing = input.entries.filter((entry) => !isBlankEntry(entry));
  let previousEnd: string | null = existing.length ? existing[existing.length - 1].endTime : input.attendanceStart;
  const rows: WorkLogEntry[] = [];
  for (const task of tasksNotInLog(input.tasks, existing)) {
    const base = input.toEntry(task);
    const hours = taskTimesOn(task, input.date, input.today);
    const time = hours
      ? settleTime({ startTime: hours.startTime, endTime: hours.endTime, minutes: 0 })
      : settleTime({ startTime: previousEnd, endTime: null, minutes: 0 });
    const row: WorkLogEntry = { ...base, ...time };
    rows.push(row);
    previousEnd = row.endTime;
  }
  return rows;
}

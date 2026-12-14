import { entryMinutes } from "@/lib/work-log/rules";
import type { WorkLogEntry } from "@/types/work-log";

/**
 * Project hours come from the daily work log (workLogs), not from task timers:
 * a row counts for a project when it names the project, or names a task of the project.
 */

export type HoursEntry = Pick<WorkLogEntry, "projectId" | "taskId" | "timeMode" | "startTime" | "endTime" | "minutes">;
export type HoursLog = { employeeId: string; date: string; entries: HoursEntry[] };

export type ProjectHours = {
  totalMinutes: number;
  monthMinutes: number;
  /** Highest minutes first. */
  byEmployee: Array<{ employeeId: string; minutes: number; monthMinutes: number }>;
  /** Only tasks that have at least one reported row. */
  byTask: Record<string, number>;
  /** Earliest day with a counted row (null when nothing was reported yet). */
  firstDate: string | null;
};

/** The project a row belongs to: its own project, else the project of its task. */
export function entryProjectId(entry: Pick<HoursEntry, "projectId" | "taskId">, taskProject: ReadonlyMap<string, string>) {
  if (entry.projectId) return entry.projectId;
  if (entry.taskId) return taskProject.get(entry.taskId) ?? null;
  return null;
}

/** "YYYY-MM" of a "YYYY-MM-DD" day. */
export function monthOf(date: string) {
  return date.slice(0, 7);
}

export function projectHours(input: {
  logs: HoursLog[];
  projectId: string;
  /** taskId → projectId for every task of the business (or at least of this project). */
  taskProject: ReadonlyMap<string, string>;
  /** "YYYY-MM" of the current month in the business time zone. */
  month: string;
}): ProjectHours {
  let totalMinutes = 0;
  let monthMinutes = 0;
  let firstDate: string | null = null;
  const employees = new Map<string, { employeeId: string; minutes: number; monthMinutes: number }>();
  const byTask: Record<string, number> = {};
  for (const log of input.logs) {
    const inMonth = monthOf(log.date) === input.month;
    for (const entry of log.entries) {
      if (entryProjectId(entry, input.taskProject) !== input.projectId) continue;
      const minutes = entryMinutes(entry);
      if (minutes <= 0) continue;
      totalMinutes += minutes;
      if (inMonth) monthMinutes += minutes;
      if (!firstDate || log.date < firstDate) firstDate = log.date;
      const employee = employees.get(log.employeeId) ?? { employeeId: log.employeeId, minutes: 0, monthMinutes: 0 };
      employee.minutes += minutes;
      if (inMonth) employee.monthMinutes += minutes;
      employees.set(log.employeeId, employee);
      if (entry.taskId) byTask[entry.taskId] = (byTask[entry.taskId] ?? 0) + minutes;
    }
  }
  return {
    totalMinutes,
    monthMinutes,
    byEmployee: [...employees.values()].sort((left, right) => right.minutes - left.minutes),
    byTask,
    firstDate,
  };
}

/** Minutes per project in one month — for the department tiles of the projects page. */
export function monthMinutesByProject(input: {
  logs: HoursLog[];
  taskProject: ReadonlyMap<string, string>;
  month: string;
}): Record<string, number> {
  const result: Record<string, number> = {};
  for (const log of input.logs) {
    if (monthOf(log.date) !== input.month) continue;
    for (const entry of log.entries) {
      const projectId = entryProjectId(entry, input.taskProject);
      if (!projectId) continue;
      const minutes = entryMinutes(entry);
      if (minutes > 0) result[projectId] = (result[projectId] ?? 0) + minutes;
    }
  }
  return result;
}

/** Sum of project minutes for a group of projects (a department tile). */
export function sumMinutes(byProject: Record<string, number>, projectIds: Iterable<string>) {
  let total = 0;
  for (const id of projectIds) total += byProject[id] ?? 0;
  return total;
}

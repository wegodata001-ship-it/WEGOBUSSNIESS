import { buildDayRows } from "@/lib/attendance/day-report";
import type { ClockStarts } from "@/lib/attendance/clock-start";
import type { TaskSlot } from "@/lib/attendance/task-days";
import type { WorkSession } from "@/types/work-hours";
import type { WorkLogEntry } from "@/types/work-log";

type LogLike = { employeeId: string; date: string; entries: WorkLogEntry[] };

export type RangeSummary = {
  /** Attendance minutes in the range (open shifts count until `now`). */
  minutes: number;
  /**
   * Days with at least one shift (approved "completed manually" shifts included), plus days before
   * the clock start counted "by the tasks"; per employee.
   */
  workDays: number;
  /** Of workDays: the days counted "by the tasks". */
  taskDays: number;
  /** Minutes per work day, rounded. */
  avgMinutes: number;
  /** Days with work (logged time or tasks with hours) but no shift at all. */
  noClockInDays: number;
  /** How many employees the numbers cover (> 1 only for the whole team). */
  employees: number;
};

/**
 * The attendance page's summary cards for the chosen date range — one employee, or the whole
 * team when `employeeId` is empty (then a work day is counted per employee and day).
 */
export function rangeSummary(input: {
  sessions: WorkSession[];
  logs: LogLike[];
  from: string;
  to: string;
  employeeId?: string;
  taskSlots?: TaskSlot[];
  clockStarts?: ClockStarts | null;
  now?: number;
}): RangeSummary {
  const rows = buildDayRows({
    sessions: input.sessions,
    logs: input.logs,
    from: input.from,
    to: input.to,
    employeeId: input.employeeId || undefined,
    taskSlots: input.taskSlots,
    clockStarts: input.clockStarts,
    now: input.now,
  });
  let minutes = 0;
  let workDays = 0;
  let noClockInDays = 0;
  let taskDays = 0;
  const people = new Set<string>();
  for (const row of rows) {
    if (row.shifts.length || row.fromTasks) {
      workDays += 1;
      if (row.fromTasks) taskDays += 1;
      minutes += row.attendanceMinutes;
      people.add(row.employeeId);
    } else if (row.noClockIn) {
      noClockInDays += 1;
    }
  }
  return { minutes, workDays, taskDays, avgMinutes: workDays ? Math.round(minutes / workDays) : 0, noClockInDays, employees: people.size };
}

/** First and last day of the month before `today`'s (YYYY-MM-DD). */
export function previousMonthRange(today: string) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return monthRange(`${prevYear}-${String(prevMonth).padStart(2, "0")}`, today);
}

/** A month (YYYY-MM) as a date range; the current month ends today, never in the future. */
export function monthRange(month: string, today: string) {
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  const from = `${month}-01`;
  const end = `${month}-${String(lastDay).padStart(2, "0")}`;
  return { from, to: end > today ? today : end };
}

/** "01/11–30/11/2026" (the year once when both ends share it). */
export function formatRangeLabel(from: string, to: string) {
  const day = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}`;
  if (from === to) return `${day(from)}/${from.slice(0, 4)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${day(from)}–${day(to)}/${to.slice(0, 4)}`;
  return `${day(from)}/${from.slice(0, 4)}–${day(to)}/${to.slice(0, 4)}`;
}

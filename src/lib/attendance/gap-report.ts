import { attendanceGap } from "@/lib/work-log/rules";
import { dayShifts, dayWorkplaces } from "@/lib/attendance/workplace";
import { isBeforeClockStart, type TaskSlot } from "@/lib/attendance/task-days";
import { clockStartFor, type ClockStarts } from "@/lib/attendance/clock-start";
import type { Workplace, WorkSession, WorkSessionGeo } from "@/types/work-hours";

export type GapRow = {
  key: string;
  employeeId: string;
  date: string;
  attendanceMinutes: number;
  reportedMinutes: number;
  hasLog: boolean;
  open: boolean;
  gap: number;
  flagged: boolean;
  places: Array<{ workplace: Workplace; clientName: string | null }>;
  geo: WorkSessionGeo | null;
  /** Tasks with hours on the day (this employee doing them). */
  taskCount: number;
  /** Work on a day with no attendance at all — logged time or tasks with hours ("work without clock-in"). */
  noClockIn: boolean;
  /** A shift of the day was added from an approved completion request. */
  manual: boolean;
  /** Before the clock start, no shift: counted as a work day "by the tasks" — not "without clock-in". */
  fromTasks: boolean;
};

type LogLike = { employeeId: string; date: string; totalMinutes: number };
type AttendanceLike = { minutes: number; open: boolean };

/**
 * One row per employee and day that has attendance or a work log.
 * Gap = attendance − reported (as in the work log); flagged above GAP_ALERT_MINUTES.
 */
export function buildGapRows(input: {
  logs: LogLike[];
  attendance: Record<string, AttendanceLike>;
  sessions: WorkSession[];
  employeeId?: string;
  taskSlots?: TaskSlot[];
  clockStarts?: ClockStarts | null;
}): GapRow[] {
  const keys = new Set<string>(Object.keys(input.attendance));
  const tasksByDay = new Map<string, number>();
  for (const slot of input.taskSlots ?? []) {
    const key = `${slot.employeeId}_${slot.date}`;
    tasksByDay.set(key, (tasksByDay.get(key) ?? 0) + 1);
    keys.add(key);
  }
  const logs = new Map<string, LogLike>();
  for (const log of input.logs) {
    const key = `${log.employeeId}_${log.date}`;
    logs.set(key, log);
    keys.add(key);
  }
  const rows: GapRow[] = [];
  for (const key of keys) {
    const split = key.lastIndexOf("_");
    const employeeId = key.slice(0, split);
    const date = key.slice(split + 1);
    if (input.employeeId && employeeId !== input.employeeId) continue;
    const log = logs.get(key);
    const day = input.attendance[key];
    const attendanceMinutes = day?.minutes ?? 0;
    const reportedMinutes = log?.totalMinutes ?? 0;
    const worked = reportedMinutes > 0 || tasksByDay.has(key);
    const noShift = attendanceMinutes === 0 && !day?.open;
    const fromTasks = worked && noShift && isBeforeClockStart(date, clockStartFor(input.clockStarts, employeeId));
    const { gap, flagged } = attendanceGap(reportedMinutes, attendanceMinutes);
    const shifts = dayShifts(input.sessions, employeeId, date);
    const { places, geo } = dayWorkplaces(shifts);
    rows.push({
      key,
      employeeId,
      date,
      attendanceMinutes,
      reportedMinutes,
      hasLog: Boolean(log),
      open: Boolean(day?.open),
      gap,
      // No attendance to compare with on a "by the tasks" day.
      flagged: fromTasks ? false : flagged,
      places,
      geo,
      taskCount: tasksByDay.get(key) ?? 0,
      noClockIn: worked && noShift && !fromTasks,
      manual: shifts.some((shift) => shift.source === "MANUAL_REQUEST"),
      fromTasks,
    });
  }
  return rows.sort((left, right) => right.date.localeCompare(left.date) || left.employeeId.localeCompare(right.employeeId));
}

/** "7:05" — hours:minutes, for tables and CSV. */
export function clockMinutes(minutes: number) {
  const absolute = Math.max(0, Math.round(minutes));
  return `${Math.floor(absolute / 60)}:${String(absolute % 60).padStart(2, "0")}`;
}

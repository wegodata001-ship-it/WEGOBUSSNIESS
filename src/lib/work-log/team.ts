import { attendanceGap, entryMinutes, entryTargetLabel } from "@/lib/work-log/rules";
import { isBeforeClockStart, taskDayHours, type TaskSlot } from "@/lib/attendance/task-days";
import { clockStartFor, type ClockStarts } from "@/lib/attendance/clock-start";
import type { Workplace } from "@/types/work-hours";
import type { WorkLog, WorkLogEntry } from "@/types/work-log";

type DayPlace = { workplace: Workplace | null; workplaceClientName: string | null };
type DayAttendanceLike = DayPlace & { minutes: number; open: boolean };

export type TeamRow = {
  employeeId: string;
  attendance: number;
  reported: number;
  /** Null when a client/project filter is on: attendance can't be split by client. */
  gap: { gap: number; flagged: boolean } | null;
  open: boolean;
  places: DayPlace[];
  topWork: Array<{ label: string; minutes: number }>;
  /**
   * Days with logged time or tasks with hours, and no attendance at all ("work without clock-in"),
   * from the clock start on — earlier days count "by the tasks".
   */
  noClockInDates: string[];
  /** Days before the clock start without a shift, counted "by the tasks" (their hours are in attendance). */
  taskDayDates: string[];
};

/** Sunday of the date's week (the business week starts on Sunday). */
export function weekStartOf(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const start = new Date(`${date}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - day);
  return start.toISOString().slice(0, 10);
}

function workLabel(entry: WorkLogEntry) {
  return entry.taskTitle || entryTargetLabel(entry) || entry.description;
}

/**
 * One row per employee for the team table: attendance vs. what was logged, where they worked
 * and what took most of their time. Employees who clocked in but logged nothing are included.
 */
export function workTeamRows(input: {
  logs: Array<{ log: Pick<WorkLog, "employeeId" | "date">; entries: WorkLogEntry[] }>;
  attendance: Record<string, DayAttendanceLike>;
  employeeId?: string;
  from: string;
  to: string;
  filtered?: boolean;
  /** Tasks with hours per employee and day; their days count as work without clock-in. */
  taskSlots?: TaskSlot[];
  /** Each employee's attendance clock start (or the override): shift-less days before it are never "without clock-in". */
  clockStarts?: ClockStarts | null;
}): TeamRow[] {
  const rows = new Map<string, { reported: number; days: Set<string>; work: Map<string, number>; reportedByDay: Map<string, number> }>();
  const entriesByDay = new Map<string, WorkLogEntry[]>();
  const slotsByDay = new Map<string, TaskSlot[]>();
  const ensure = (employeeId: string) => {
    const existing = rows.get(employeeId);
    if (existing) return existing;
    const row = { reported: 0, days: new Set<string>(), work: new Map<string, number>(), reportedByDay: new Map<string, number>() };
    rows.set(employeeId, row);
    return row;
  };

  for (const { log, entries } of input.logs) {
    if (input.employeeId && log.employeeId !== input.employeeId) continue;
    const row = ensure(log.employeeId);
    row.days.add(log.date);
    const dayKey = `${log.employeeId}_${log.date}`;
    entriesByDay.set(dayKey, [...(entriesByDay.get(dayKey) ?? []), ...entries]);
    for (const entry of entries) {
      const minutes = entryMinutes(entry);
      row.reported += minutes;
      row.reportedByDay.set(log.date, (row.reportedByDay.get(log.date) ?? 0) + minutes);
      const label = workLabel(entry);
      if (label) row.work.set(label, (row.work.get(label) ?? 0) + minutes);
    }
  }

  const taskDays = new Map<string, Set<string>>();
  if (!input.filtered) {
    for (const slot of input.taskSlots ?? []) {
      if (slot.date < input.from || slot.date > input.to) continue;
      if (input.employeeId && slot.employeeId !== input.employeeId) continue;
      ensure(slot.employeeId);
      const dayKey = `${slot.employeeId}_${slot.date}`;
      slotsByDay.set(dayKey, [...(slotsByDay.get(dayKey) ?? []), slot]);
      taskDays.set(slot.employeeId, (taskDays.get(slot.employeeId) ?? new Set<string>()).add(slot.date));
    }
    for (const key of Object.keys(input.attendance)) {
      const date = key.slice(-10);
      const employeeId = key.slice(0, -11);
      if (!employeeId || date < input.from || date > input.to) continue;
      if (input.employeeId && employeeId !== input.employeeId) continue;
      if (!input.attendance[key].minutes && !input.attendance[key].open) continue;
      ensure(employeeId).days.add(date);
    }
  }

  return [...rows.entries()]
    .map(([employeeId, row]) => {
      let attendance = 0;
      let open = false;
      const places: DayPlace[] = [];
      for (const date of [...row.days].sort()) {
        const day = input.attendance[`${employeeId}_${date}`];
        if (!day) continue;
        attendance += day.minutes;
        open ||= day.open;
        if (day.workplace && !places.some((item) => item.workplace === day.workplace && item.workplaceClientName === day.workplaceClientName)) {
          places.push({ workplace: day.workplace, workplaceClientName: day.workplaceClientName });
        }
      }
      const workedDates = input.filtered ? [] : [...new Set([
        ...[...row.reportedByDay.entries()].filter(([, minutes]) => minutes > 0).map(([date]) => date),
        ...(taskDays.get(employeeId) ?? []),
      ])]
        .filter((date) => {
          const day = input.attendance[`${employeeId}_${date}`];
          return !day?.minutes && !day?.open;
        })
        .sort();
      // Before the clock start these days count "by the tasks": their hours (task and log times
      // joined, overlaps once) go into attendance, so the gap does not flag them.
      const clockStart = clockStartFor(input.clockStarts, employeeId);
      const taskDayDates = workedDates.filter((date) => isBeforeClockStart(date, clockStart));
      for (const date of taskDayDates) {
        const key = `${employeeId}_${date}`;
        attendance += taskDayHours({ slots: slotsByDay.get(key) ?? [], entries: entriesByDay.get(key) ?? [] }).minutes;
      }
      return {
        employeeId,
        attendance,
        reported: row.reported,
        gap: input.filtered ? null : attendanceGap(row.reported, attendance),
        open,
        places,
        noClockInDates: workedDates.filter((date) => !isBeforeClockStart(date, clockStart)),
        taskDayDates,
        topWork: [...row.work.entries()]
          .map(([label, minutes]) => ({ label, minutes }))
          .sort((a, b) => b.minutes - a.minutes)
          .slice(0, 3),
      };
    })
    .sort((left, right) => Number(right.gap?.flagged ?? 0) - Number(left.gap?.flagged ?? 0) || right.attendance - left.attendance);
}

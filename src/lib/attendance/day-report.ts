import { isAttendanceSession, sessionMinutes } from "@/lib/admin/attendance";
import { isManualShift } from "@/lib/attendance/manual-request";
import { suggestedShift, type TaskSlot } from "@/lib/attendance/task-days";
import { attendanceGap, entryMinutes, isBlankEntry } from "@/lib/work-log/rules";
import type { Workplace, WorkSession } from "@/types/work-hours";
import type { WorkLogEntry } from "@/types/work-log";

export type DayShift = {
  id: string;
  startTime: string;
  endTime: string | null;
  open: boolean;
  minutes: number;
  workplace: Workplace | null;
  workplaceClientName: string | null;
  manual: boolean;
};

/** One row of the hours report: an employee's day, attendance next to what they logged. */
export type DayRow = {
  key: string;
  employeeId: string;
  date: string;
  shifts: DayShift[];
  attendanceMinutes: number;
  open: boolean;
  reportedMinutes: number;
  entries: WorkLogEntry[];
  /** Null when a project filter is on: attendance can't be split by project. */
  gap: { gap: number; flagged: boolean } | null;
  /** Tasks with hours on the day that this employee did (or took part in). */
  taskSlots: TaskSlot[];
  /** Work on a day with no attendance shift at all: logged time, or tasks with hours. */
  noClockIn: boolean;
  manual: boolean;
  places: Array<{ workplace: Workplace; clientName: string | null }>;
};

type LogLike = { employeeId: string; date: string; entries: WorkLogEntry[] };

/**
 * One row per employee and day (not per shift) that has attendance or logged time.
 * Open shifts count until `now`. Newest day first.
 */
export function buildDayRows(input: {
  sessions: WorkSession[];
  logs: LogLike[];
  from: string;
  to: string;
  employeeId?: string;
  projectId?: string;
  /** Tasks with hours per employee and day (see task-days). */
  taskSlots?: TaskSlot[];
  now?: number;
}): DayRow[] {
  const now = input.now ?? Date.now();
  const inScope = (employeeId: string, date: string) =>
    date >= input.from && date <= input.to && (!input.employeeId || employeeId === input.employeeId);
  const days = new Map<string, { employeeId: string; date: string; shifts: WorkSession[]; entries: WorkLogEntry[]; slots: TaskSlot[] }>();
  const ensure = (employeeId: string, date: string) => {
    const key = `${employeeId}_${date}`;
    const existing = days.get(key);
    if (existing) return existing;
    const day = { employeeId, date, shifts: [] as WorkSession[], entries: [] as WorkLogEntry[], slots: [] as TaskSlot[] };
    days.set(key, day);
    return day;
  };

  for (const session of input.sessions) {
    if (!isAttendanceSession(session) || !inScope(session.employeeId, session.date)) continue;
    ensure(session.employeeId, session.date).shifts.push(session);
  }
  for (const log of input.logs) {
    if (!inScope(log.employeeId, log.date)) continue;
    const entries = log.entries.filter((entry) => !isBlankEntry(entry) && (!input.projectId || entry.projectId === input.projectId));
    if (!entries.length) continue;
    ensure(log.employeeId, log.date).entries.push(...entries);
  }
  for (const slot of input.taskSlots ?? []) {
    if (!inScope(slot.employeeId, slot.date)) continue;
    if (input.projectId && slot.projectId !== input.projectId) continue;
    ensure(slot.employeeId, slot.date).slots.push(slot);
  }

  const rows: DayRow[] = [];
  for (const [key, day] of days) {
    const shifts = [...day.shifts]
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
      .map((session) => ({
        id: session.id,
        startTime: session.startTime,
        endTime: session.endTime,
        open: session.status === "OPEN",
        minutes: sessionMinutes(session, now),
        workplace: session.workplace,
        workplaceClientName: session.workplaceClientName,
        manual: isManualShift(session),
      }));
    const attendanceMinutes = shifts.reduce((sum, shift) => sum + shift.minutes, 0);
    const reportedMinutes = day.entries.reduce((sum, entry) => sum + entryMinutes(entry), 0);
    // With a project filter, only days with work on that project are shown.
    if (input.projectId && !day.entries.length && !day.slots.length) continue;
    if (!shifts.length && !reportedMinutes && !day.slots.length) continue;
    const places: DayRow["places"] = [];
    for (const shift of shifts) {
      if (!shift.workplace) continue;
      if (!places.some((place) => place.workplace === shift.workplace && place.clientName === shift.workplaceClientName)) {
        places.push({ workplace: shift.workplace, clientName: shift.workplaceClientName });
      }
    }
    rows.push({
      key,
      employeeId: day.employeeId,
      date: day.date,
      shifts,
      attendanceMinutes,
      open: shifts.some((shift) => shift.open),
      reportedMinutes,
      entries: [...day.entries].sort((left, right) => (left.startTime ?? "99:99").localeCompare(right.startTime ?? "99:99")),
      gap: input.projectId ? null : attendanceGap(reportedMinutes, attendanceMinutes),
      taskSlots: day.slots,
      noClockIn: !shifts.length && (reportedMinutes > 0 || day.slots.length > 0),
      manual: shifts.some((shift) => shift.manual),
      places,
    });
  }
  return rows.sort((left, right) => right.date.localeCompare(left.date) || left.employeeId.localeCompare(right.employeeId));
}

/** Totals for a summary card: attendance (open shifts until now) and logged time. */
export function periodTotals(rows: DayRow[]) {
  return rows.reduce(
    (sum, row) => ({
      attendance: sum.attendance + row.attendanceMinutes,
      reported: sum.reported + row.reportedMinutes,
      open: sum.open || row.open,
    }),
    { attendance: 0, reported: 0, open: false },
  );
}

/**
 * Ready values for a completion request: the earliest start and the latest end of the day's tasks
 * and logged rows that have hours.
 */
export function requestPrefill(row: Pick<DayRow, "date" | "entries"> & { taskSlots?: TaskSlot[] }) {
  return { date: row.date, ...suggestedShift({ slots: row.taskSlots ?? [], entries: row.entries }) };
}

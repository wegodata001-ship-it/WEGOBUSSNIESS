import { clockToMinutes, entryMinutes, rangeMinutes, MAX_ENTRY_MINUTES } from "@/lib/work-log/rules";
import type { WorkLogEntry } from "@/types/work-log";

/**
 * Start, end and "how long" of one log row, kept in step with each other.
 *
 * - start + duration → end is computed; start + end → duration is computed.
 * - No field is ever cleared because another one was typed.
 * - `derived` remembers which clock field this screen computed (not stored), so that while the
 *   employee keeps typing, the computed field follows and the typed ones stay as they are.
 */

export type TimeFields = Pick<WorkLogEntry, "timeMode" | "startTime" | "endTime" | "minutes">;
export type DerivedClock = "start" | "end" | null;
export type TimeEdit =
  | { field: "start"; value: string | null }
  | { field: "end"; value: string | null }
  | { field: "minutes"; value: number };

const DAY_MINUTES = 24 * 60;

function toClock(total: number) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** HH:MM plus minutes on the same day; null when it would pass midnight. */
export function addMinutesToClock(clock: string | null | undefined, minutes: number): string | null {
  const start = clockToMinutes(clock);
  if (start === null || !(minutes > 0)) return null;
  const end = start + Math.round(minutes);
  return end < DAY_MINUTES ? toClock(end) : null;
}

/** HH:MM minus minutes on the same day; null when it would go before midnight. */
export function subtractMinutesFromClock(clock: string | null | undefined, minutes: number): string | null {
  const end = clockToMinutes(clock);
  if (end === null || !(minutes > 0)) return null;
  const start = end - Math.round(minutes);
  return start >= 0 ? toClock(start) : null;
}

function validClock(value: string | null | undefined) {
  return clockToMinutes(value) === null ? null : value!;
}

/**
 * Mode and minutes that follow from the fields: both clock times → RANGE (minutes from the range,
 * 0 while the end is before the start); otherwise DURATION with the minutes as they are.
 */
export function settleTime(fields: Pick<WorkLogEntry, "startTime" | "endTime" | "minutes">): TimeFields {
  const startTime = validClock(fields.startTime);
  const endTime = validClock(fields.endTime);
  if (startTime && endTime) {
    return { timeMode: "RANGE", startTime, endTime, minutes: rangeMinutes(startTime, endTime) ?? 0 };
  }
  const minutes = Number.isFinite(fields.minutes) && fields.minutes > 0 ? Math.min(MAX_ENTRY_MINUTES, Math.round(fields.minutes)) : 0;
  return { timeMode: "DURATION", startTime, endTime, minutes };
}

/** One edit by the employee. Returns the new time fields and which clock field is now computed. */
export function applyTimeEdit(
  current: TimeFields,
  edit: TimeEdit,
  derived: DerivedClock = null,
): { time: TimeFields; derived: DerivedClock } {
  const start = validClock(current.startTime);
  const end = validClock(current.endTime);
  const minutes = entryMinutes(current);

  // Clearing a field also clears what was computed from it, so nothing comes straight back:
  // duration → end goes (start stays); end → duration goes; start → end goes (duration stays).
  if (edit.field === "minutes" && !(edit.value > 0)) {
    return { time: settleTime({ startTime: start, endTime: null, minutes: 0 }), derived: null };
  }
  if (edit.field === "end" && !validClock(edit.value)) {
    return { time: settleTime({ startTime: start, endTime: null, minutes: 0 }), derived: null };
  }
  if (edit.field === "start" && !validClock(edit.value)) {
    return { time: settleTime({ startTime: null, endTime: null, minutes }), derived: null };
  }

  if (edit.field === "minutes") {
    const value = edit.value;
    // A typed start anchors the row: the end follows the duration.
    if (start && derived !== "start") {
      const nextEnd = addMinutesToClock(start, value);
      if (nextEnd) return { time: settleTime({ startTime: start, endTime: nextEnd, minutes: value }), derived: "end" };
      // Past midnight: keep the clocks, but stop treating the end as computed.
      return { time: { timeMode: "DURATION", startTime: start, endTime: derived === "end" ? null : end, minutes: value }, derived: null };
    }
    // Only an end (or an end with a computed start): the start follows.
    if (end) {
      const nextStart = subtractMinutesFromClock(end, value);
      if (nextStart) return { time: settleTime({ startTime: nextStart, endTime: end, minutes: value }), derived: "start" };
      return { time: { timeMode: "DURATION", startTime: derived === "start" ? null : start, endTime: end, minutes: value }, derived: null };
    }
    return { time: settleTime({ startTime: start, endTime: end, minutes: value }), derived: null };
  }

  if (edit.field === "start") {
    const value = validClock(edit.value)!;
    if (end && derived !== "end") return { time: settleTime({ startTime: value, endTime: end, minutes }), derived: null };
    if (minutes > 0) {
      const nextEnd = addMinutesToClock(value, minutes);
      if (nextEnd) return { time: settleTime({ startTime: value, endTime: nextEnd, minutes }), derived: "end" };
      return { time: settleTime({ startTime: value, endTime: derived === "end" ? null : end, minutes }), derived: null };
    }
    return { time: settleTime({ startTime: value, endTime: end, minutes }), derived: null };
  }

  const value = validClock(edit.value)!;
  if (start && derived !== "start") return { time: settleTime({ startTime: start, endTime: value, minutes }), derived: null };
  if (minutes > 0) {
    const nextStart = subtractMinutesFromClock(value, minutes);
    if (nextStart) return { time: settleTime({ startTime: nextStart, endTime: value, minutes }), derived: "start" };
  }
  return { time: settleTime({ startTime: derived === "start" ? null : start, endTime: value, minutes }), derived: null };
}

/**
 * Automatic filling (a task's hours, the previous row's end, the clock-in time, a timer):
 * only empty fields are filled, never what the employee already has, then the rest is computed.
 */
export function fillEmptyTime(
  current: TimeFields,
  suggestion: { startTime?: string | null; endTime?: string | null; minutes?: number | null },
): TimeFields {
  const own = entryMinutes(current);
  let startTime = validClock(current.startTime) ?? validClock(suggestion.startTime);
  let endTime = validClock(current.endTime);
  // A suggested end is used only when the row has no duration of its own (the employee's duration wins)
  // and only when it comes after the start.
  if (!endTime && own <= 0) {
    const suggested = validClock(suggestion.endTime);
    endTime = suggested && (!startTime || rangeMinutes(startTime, suggested) !== null) ? suggested : null;
  }
  const minutes = own > 0 ? own : Math.max(0, Math.round(suggestion.minutes ?? 0));
  if (startTime && !endTime && minutes > 0) endTime = addMinutesToClock(startTime, minutes);
  if (!startTime && endTime && minutes > 0) startTime = subtractMinutesFromClock(endTime, minutes);
  return settleTime({ startTime, endTime, minutes });
}

/**
 * A task's hours go into a row only on the first task picked in it, and only while the employee
 * has not typed, picked or cleared any of its times. Replaces automatic values (a start taken from
 * the previous row). Null = leave the times alone.
 */
export function taskHoursForRow(
  row: Pick<WorkLogEntry, "taskId" | "timeEdited">,
  hours: { startTime: string; endTime: string } | null,
): TimeFields | null {
  if (!hours || row.taskId || row.timeEdited) return null;
  return settleTime({ startTime: hours.startTime, endTime: hours.endTime, minutes: 0 });
}

export type TimeIssue = "END_BEFORE_START";

/** A small warning under the clocks. Never blocks the draft. */
export function timeIssue(fields: Pick<WorkLogEntry, "startTime" | "endTime">): TimeIssue | null {
  const start = clockToMinutes(fields.startTime);
  const end = clockToMinutes(fields.endTime);
  if (start === null || end === null) return null;
  return end <= start ? "END_BEFORE_START" : null;
}

/**
 * Order of the rows: as they were added (new rows at the bottom); rows with a start time are
 * ordered by it, and rows without one keep their place after them.
 */
export function orderEntries<T extends Pick<WorkLogEntry, "startTime">>(entries: T[]): T[] {
  const timed = entries
    .map((entry, index) => ({ entry, index, start: clockToMinutes(entry.startTime) }))
    .filter((item) => item.start !== null)
    .sort((left, right) => left.start! - right.start! || left.index - right.index)
    .map((item) => item.entry);
  const untimed = entries.filter((entry) => clockToMinutes(entry.startTime) === null);
  return [...timed, ...untimed];
}

/**
 * Start for a new row: where the day's latest row ended; on the day's first row, the clock-in time.
 */
export function nextRowStart(
  entries: Array<Pick<WorkLogEntry, "startTime" | "endTime">>,
  attendanceStart: string | null | undefined,
): string | null {
  let latest: number | null = null;
  for (const entry of entries) {
    const end = clockToMinutes(entry.endTime);
    if (end !== null && (latest === null || end > latest)) latest = end;
  }
  if (latest !== null) return toClock(latest);
  return entries.length ? null : validClock(attendanceStart);
}

/**
 * A task's own hours, when they are set for the given day. A repeating task uses that day's hours
 * (changed "רק להיום" or the series'), so a row added from it gets the hours of the log's day.
 */
export function taskTimesOn(
  task: {
    startTime?: string | null;
    endTime?: string | null;
    scheduledDate: string | null;
    repeating: boolean;
    today: boolean;
    dayTimes?: Record<string, { startTime: string; endTime: string }>;
  },
  date: string,
  today: string,
): { startTime: string; endTime: string } | null {
  if (task.repeating && task.dayTimes) {
    const own = task.dayTimes[date];
    const ownStart = validClock(own?.startTime);
    const ownEnd = validClock(own?.endTime);
    return ownStart && ownEnd && rangeMinutes(ownStart, ownEnd) !== null ? { startTime: ownStart, endTime: ownEnd } : null;
  }
  const startTime = validClock(task.startTime);
  const endTime = validClock(task.endTime);
  if (!startTime || !endTime || rangeMinutes(startTime, endTime) === null) return null;
  const onDay = task.repeating ? date === today && task.today : task.scheduledDate === date;
  return onDay ? { startTime, endTime } : null;
}

/** "1:30" — the computed duration next to the clocks. */
export function clockDuration(minutes: number) {
  const value = Math.max(0, Math.round(minutes));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

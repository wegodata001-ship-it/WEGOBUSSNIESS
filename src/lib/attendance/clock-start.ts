/**
 * "Attendance clock start" (businesses/{bid}.attendanceClockStart): the day the business began
 * clocking in. Before it, a day is a work day when the employee has tasks with hours or logged
 * time on it ("by the tasks") — nothing is written for those days. When not set, the date of the
 * business's first attendance shift is used (computed on every read, never stored).
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type ClockStartInfo = {
  /** The date in effect (set by a manager, or the first shift); null when there is neither. */
  clockStart: string | null;
  /** Set by a manager; null = using the first shift. */
  configured: string | null;
  /** Date of the business's first attendance shift (the default). */
  firstShiftDate: string | null;
};

export function sanitizeClockStart(value: unknown): string | null {
  if (typeof value !== "string" || !DATE.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

export function effectiveClockStart(configured: unknown, firstShiftDate: string | null): string | null {
  return sanitizeClockStart(configured) ?? sanitizeClockStart(firstShiftDate);
}

/** Only owners and managers (and platform admins) change the date. */
export function canSetClockStart(actor: { isOwnerOrManager: boolean; isSuperAdmin: boolean }) {
  return actor.isSuperAdmin || actor.isOwnerOrManager;
}

/** The body of a change: a date, or null/"" to go back to the first shift. Undefined when invalid. */
export function readClockStartInput(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  return sanitizeClockStart(value) ?? undefined;
}

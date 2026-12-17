/**
 * "Attendance clock start": from which day an employee's attendance comes from the clock. Before
 * it, a day without a shift is a work day "by the tasks" (tasks with hours / timed log rows) —
 * nothing is written for those days.
 *
 * Default, per employee: the date of that employee's first attendance shift (computed on every
 * read, never stored). An employee with no shift at all has every day counted by the tasks.
 * Optional override (businesses/{bid}.attendanceClockStart, set by an owner/manager): one date for
 * every employee instead of their own.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Stands for "never clocked in yet": every day is before it. */
export const NO_SHIFTS_YET = "9999-12-31";

export type ClockStarts = {
  /** Set by a manager for everyone; null = each employee's own first shift. */
  override: string | null;
  /** First attendance shift date per employee (only employees who have one). */
  byEmployee: Record<string, string>;
};

export function sanitizeClockStart(value: unknown): string | null {
  if (typeof value !== "string" || !DATE.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

export function sanitizeClockStarts(value: unknown): ClockStarts | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { override?: unknown; byEmployee?: unknown };
  const byEmployee: Record<string, string> = {};
  if (raw.byEmployee && typeof raw.byEmployee === "object") {
    for (const [id, date] of Object.entries(raw.byEmployee as Record<string, unknown>)) {
      const safe = sanitizeClockStart(date);
      if (id && safe) byEmployee[id] = safe;
    }
  }
  return { override: sanitizeClockStart(raw.override), byEmployee };
}

/**
 * The day an employee's clock starts: the override, else their first shift, else NO_SHIFTS_YET.
 * Null when the starts are unknown (not loaded) — then nothing counts by the tasks.
 */
export function clockStartFor(starts: ClockStarts | null | undefined, employeeId: string): string | null {
  if (!starts) return null;
  return starts.override ?? starts.byEmployee[employeeId] ?? NO_SHIFTS_YET;
}

/** Earliest attendance-shift date per employee. */
export function firstShiftByEmployee(sessions: Array<{ employeeId: string; date: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const session of sessions) {
    const date = sanitizeClockStart(session.date);
    if (!session.employeeId || !date) continue;
    if (!out[session.employeeId] || date < out[session.employeeId]) out[session.employeeId] = date;
  }
  return out;
}

/** Only owners and managers (and platform admins) change the override. */
export function canSetClockStart(actor: { isOwnerOrManager: boolean; isSuperAdmin: boolean }) {
  return actor.isSuperAdmin || actor.isOwnerOrManager;
}

/** The body of a change: a date, or null/"" to remove the override. Undefined when invalid. */
export function readClockStartInput(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  return sanitizeClockStart(value) ?? undefined;
}

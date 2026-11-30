import { workDate } from "@/lib/admin/work-date";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import type { Task } from "@/types/task";

/** YYYY-MM from a date-only string, or null. */
export function yearMonthOf(dateOnly: string | null | undefined) {
  if (!dateOnly || dateOnly.length < 7) return null;
  return dateOnly.slice(0, 7);
}

export function taskWorkDateLabel(task: Pick<Task, "scheduledDate" | "startDate" | "dueDate">) {
  const date = workDate(task);
  return date ? formatDateDisplay(date) : "—";
}

/**
 * Date / month filters for the tasks control center.
 * All active filters combine with AND.
 * - Exact: dateFrom set, dateTo empty → match that day
 * - Range: both set → inclusive [from, to]
 * - Month: YYYY-MM prefix match on workDate
 */
export function taskMatchesDateFilters(
  task: Pick<Task, "scheduledDate" | "startDate" | "dueDate">,
  filters: {
    dateFrom?: string;
    dateTo?: string;
    monthYear?: string;
  },
) {
  const date = workDate(task);
  const from = filters.dateFrom?.trim() || "";
  const to = filters.dateTo?.trim() || "";
  const month = filters.monthYear?.trim() || "";

  if (!from && !to && !month) return true;
  if (!date) return false;

  if (month) {
    if (yearMonthOf(date) !== month) return false;
  }

  if (from && !to) {
    if (date !== from) return false;
  } else if (!from && to) {
    if (date !== to) return false;
  } else if (from && to) {
    const lo = from <= to ? from : to;
    const hi = from <= to ? to : from;
    if (date < lo || date > hi) return false;
  }

  return true;
}

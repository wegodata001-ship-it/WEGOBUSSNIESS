import { workDate } from "@/lib/admin/work-date";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { presetRange, taskInDateRange } from "@/lib/tasks/task-sort-range";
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
 * - Only dateFrom → that day onward; only dateTo → up to and including that day
 * - Both → inclusive [from, to]; "to" before "from" → invalid, not filtered (the page shows a note)
 * - Month: the task's day falls in that month
 * A repeating task matches when one of its days falls inside. No date → out when any filter is set.
 */
export function taskMatchesDateFilters(
  task: Pick<Task, "scheduledDate" | "startDate" | "dueDate"> & Partial<Pick<Task, "repeat">>,
  filters: {
    dateFrom?: string;
    dateTo?: string;
    monthYear?: string;
  },
) {
  const month = filters.monthYear?.trim() || "";
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const range = presetRange("month", `${month}-01`);
    if (!taskInDateRange(task, range.from, range.to)) return false;
  }
  return taskInDateRange(task, filters.dateFrom, filters.dateTo);
}

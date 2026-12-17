"use client";

import { useI18n } from "@/components/providers/i18n-provider";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { NO_SHIFTS_YET } from "@/lib/attendance/clock-start";

/** "By the tasks": a day before the attendance clock start, counted from its tasks and log rows. */
export function FromTasksTag() {
  const { t } = useI18n();
  return (
    <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" data-testid="from-tasks-tag">
      {t("hoursReport.fromTasks")}
    </span>
  );
}

/**
 * "Attendance clock active for you from DD/MM/YYYY" — the employee's own start (first shift) or
 * the business override. Before it, days count "by the tasks".
 */
export function ClockStartNote({ clockStart, name, testId = "clock-start-note" }: { clockStart: string | null; name?: string; testId?: string }) {
  const { t } = useI18n();
  if (!clockStart) return null;
  const date = clockStart === NO_SHIFTS_YET ? "" : formatDateDisplay(clockStart);
  const text = date
    ? (name ? t("clockStart.activeFor", { name, date }) : t("clockStart.activeForYou", { date }))
    : (name ? t("clockStart.notYetFor", { name }) : t("clockStart.notYetForYou"));
  return <p className="text-xs text-sky-700 dark:text-sky-300" data-testid={testId}>{text}</p>;
}

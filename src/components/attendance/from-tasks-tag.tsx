"use client";

import { useI18n } from "@/components/providers/i18n-provider";

/** "By the tasks": a day before the attendance clock start, counted from its tasks and log rows. */
export function FromTasksTag() {
  const { t } = useI18n();
  return (
    <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" data-testid="from-tasks-tag">
      {t("hoursReport.fromTasks")}
    </span>
  );
}

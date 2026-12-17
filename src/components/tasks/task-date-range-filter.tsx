"use client";

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { DateField } from "@/components/ui/date-fields";
import { FilterField } from "@/components/ui/filter-bar";
import { useI18n } from "@/components/providers/i18n-provider";
import { DATE_PRESETS, activePreset, presetRange, readDateRange, type DateSortDir } from "@/lib/tasks/task-sort-range";

/**
 * "מתאריך" and "עד תאריך" as two separate fields of a FilterBar, with quick ranges and "נקה תאריכים".
 * Either one may be filled alone. "עד" before "מתאריך" shows a short note (the page then does not filter).
 */
export function TaskDateRangeFilter({
  from,
  to,
  today,
  onChange,
  testId = "tasks-range",
}: {
  from: string;
  to: string;
  today: string;
  onChange: (range: { from: string; to: string }) => void;
  testId?: string;
}) {
  const { t } = useI18n();
  const range = readDateRange(from, to);
  const preset = activePreset(range.from, range.to, today);
  const presetLabel = { today: t("tasksRange.today"), week: t("tasksRange.week"), month: t("tasksRange.month"), prevMonth: t("tasksRange.prevMonth") };

  return (
    <>
      <FilterField label={t("work.dateFrom")}>
        <DateField
          clearable
          today={today}
          value={from}
          aria-label={t("work.dateFrom")}
          placeholder={t("work.dateFrom")}
          testId={`${testId}-from`}
          onChange={(next) => onChange({ from: next, to })}
        />
      </FilterField>
      <FilterField label={t("work.dateTo")}>
        <DateField
          clearable
          today={today}
          value={to}
          aria-label={t("work.dateTo")}
          placeholder={t("work.dateTo")}
          testId={`${testId}-to`}
          onChange={(next) => onChange({ from, to: next })}
        />
      </FilterField>
      <div className="col-span-full flex min-w-0 flex-wrap items-center gap-1.5" data-testid={`${testId}-quick`}>
        <span className="text-[11px] font-medium text-slate-500">{t("tasksRange.quick")}</span>
        {DATE_PRESETS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={preset === item}
            data-testid={`${testId}-preset-${item}`}
            onClick={() => onChange(presetRange(item, today))}
            className={`inline-flex h-8 shrink-0 items-center rounded-full px-3 text-xs font-medium ${preset === item ? "bg-[var(--brand-primary)] text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}
          >
            {presetLabel[item]}
          </button>
        ))}
        {from || to ? (
          <button
            type="button"
            data-testid={`${testId}-clear`}
            onClick={() => onChange({ from: "", to: "" })}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--brand-primary)] hover:bg-amber-50"
          >
            <X className="h-3.5 w-3.5" />
            {t("tasksRange.clear")}
          </button>
        ) : null}
        {range.invalid ? (
          <p role="alert" data-testid={`${testId}-invalid`} className="basis-full text-xs font-medium text-rose-700">
            {t("tasksRange.invalid")}
          </p>
        ) : null}
      </div>
    </>
  );
}

/** The arrow next to "תאריך": down = new → old, up = old → new. */
export function DateSortArrow({ dir }: { dir: DateSortDir }) {
  const Icon = dir === "desc" ? ArrowDown : ArrowUp;
  return <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />;
}

/** Click toggles new → old / old → new. Used as the "תאריך" column header and as a chip on phones. */
export function DateSortButton({
  dir,
  onToggle,
  label,
  className = "",
  testId,
}: {
  dir: DateSortDir;
  onToggle: () => void;
  label: string;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const dirLabel = dir === "desc" ? t("tasksSort.newest") : t("tasksSort.oldest");
  return (
    <button
      type="button"
      onClick={onToggle}
      data-testid={testId}
      data-dir={dir}
      title={`${t("tasksSort.byDate")}: ${dirLabel}`}
      aria-label={`${label} – ${t("tasksSort.byDate")}: ${dirLabel}`}
      className={`inline-flex items-center gap-1 ${className}`}
    >
      {label}
      <DateSortArrow dir={dir} />
    </button>
  );
}

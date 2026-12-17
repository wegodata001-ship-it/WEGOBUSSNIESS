"use client";

import Link from "next/link";
import { GhostButton } from "@/components/admin/ui";
import { MonthField } from "@/components/ui/date-fields";
import { useI18n } from "@/components/providers/i18n-provider";
import { ClockStartNote } from "@/components/attendance/from-tasks-tag";
import { formatRangeLabel, monthRange, type RangeSummary } from "@/lib/attendance/range-summary";

export type QuickRange = "today" | "week" | "month" | "prevMonth";

/**
 * Attendance page: quick ranges (today / week / month / previous month / a month) and the
 * summary cards for the chosen range — one employee, or the whole team together.
 */
export function AttendanceRangeSummary({
  today,
  from,
  to,
  onRange,
  onQuick,
  summary,
  scope,
  employeeLabel,
  logsLoaded,
  hoursReportHref,
  formatMinutes,
  clockStart = null,
  clockStartName,
}: {
  today: string;
  from: string;
  to: string;
  onRange: (range: { from: string; to: string }) => void;
  onQuick: (kind: QuickRange) => void;
  summary: RangeSummary | null;
  scope: "employee" | "team" | null;
  employeeLabel: string;
  /** The work log could be read for the range (the "log without clock-in" line needs it). */
  logsLoaded: boolean;
  hoursReportHref: string;
  formatMinutes: (minutes: number) => string;
  /** The chosen employee's attendance clock start (own first shift or the override). */
  clockStart?: string | null;
  /** Their name when it is not the signed-in employee ("active for {name}"). */
  clockStartName?: string;
}) {
  const { t } = useI18n();
  const rangeLabel = formatRangeLabel(from, to);
  const month = from.slice(0, 7);
  const asMonth = monthRange(month, today);
  const selectedMonth = asMonth.from === from && asMonth.to === to ? month : "";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" data-testid="attendance-quick-ranges">
        <GhostButton onClick={() => onQuick("today")}>{t("attendance.today")}</GhostButton>
        <GhostButton onClick={() => onQuick("week")}>{t("attendance.week")}</GhostButton>
        <GhostButton onClick={() => onQuick("month")}>{t("attendance.month")}</GhostButton>
        <GhostButton onClick={() => onQuick("prevMonth")}>{t("attendance.prevMonth")}</GhostButton>
        <div className="w-40">
          <MonthField
            today={today}
            max={today.slice(0, 7)}
            value={selectedMonth}
            aria-label={t("attendance.pickMonth")}
            placeholder={t("attendance.pickMonth")}
            testId="attendance-month-field"
            onChange={(next) => {
              if (next) onRange(monthRange(next, today));
            }}
          />
        </div>
      </div>

      {summary && scope ? (
        <section className="grid gap-2" data-testid="attendance-range-summary">
          <p className="text-sm font-semibold text-slate-700">
            {scope === "team"
              ? t("attendance.summaryTeam", { count: String(summary.employees) })
              : t("attendance.summaryFor", { name: employeeLabel })}
            {scope === "team" ? <span className="ms-2 text-xs font-normal text-slate-500">{t("attendance.pickEmployeeHint")}</span> : null}
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Card label={t("attendance.rangeHours")} range={rangeLabel} value={formatMinutes(summary.minutes)} testId="summary-hours" />
            <Card
              label={t("attendance.workDays")}
              range={rangeLabel}
              value={summary.workDays}
              testId="summary-work-days"
              note={summary.taskDays ? t("attendance.fromTasksOf", { count: String(summary.taskDays) }) : undefined}
            />
            <Card label={t("attendance.avgHours")} range={rangeLabel} value={formatMinutes(summary.avgMinutes)} testId="summary-avg" />
          </div>
          {scope === "employee" ? <ClockStartNote clockStart={clockStart} name={clockStartName} /> : null}
          {logsLoaded ? (
            <p className="text-xs text-slate-500" data-testid="attendance-no-clockin-days">
              {t("attendance.noClockInDays", { count: String(summary.noClockInDays) })}
              {summary.noClockInDays ? (
                <Link href={hoursReportHref} className="ms-2 font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline">
                  {t("attendance.toHoursReport")}
                </Link>
              ) : null}
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

function Card({ label, range, value, testId, note }: { label: string; range: string; value: string | number; testId: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3" data-testid={testId}>
      <p className="text-xs text-[#64748B]">{label}</p>
      <p className="text-[11px] text-[#64748B]"><bdi dir="ltr" className="whitespace-nowrap">{range}</bdi></p>
      <p className="mt-1 text-xl font-semibold text-[#0F172A]">{value}</p>
      {note ? <p className="text-[11px] text-sky-700 dark:text-sky-300" data-testid={`${testId}-from-tasks`}>{note}</p> : null}
    </div>
  );
}

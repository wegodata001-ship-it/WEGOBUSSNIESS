"use client";

import { CalendarDays, Clock3, NotebookPen, Users } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import type { ProjectHoursState } from "@/lib/work-log/project-hours-client";

function formatDay(date: string, locale: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-IL-u-nu-latn" : "he-IL-u-nu-latn", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Clock3; label: string; value: string; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `rgb(${tone} / 0.14)`, color: `rgb(${tone})` }}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">{label}</span>
        <span className="block text-xl font-bold tabular-nums text-slate-900" dir="ltr">{value}</span>
      </span>
    </div>
  );
}

/**
 * Hours on the project from the daily work log: total, this month, and per employee.
 * Used at the top of the overview and of the "hours" tab.
 */
export function ProjectHoursSummary({
  hours,
  failed,
  nameOf,
  compact = false,
}: {
  hours: ProjectHoursState | null;
  failed: boolean;
  nameOf: (employeeId: string) => string;
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  if (failed && !hours) return <p className="text-sm text-slate-500">{t("pc.hours.loadFailed")}</p>;
  if (!hours) return <div className="h-24 animate-pulse rounded-2xl bg-[var(--surface-2)]" aria-busy="true" />;

  const employees = hours.byEmployee ?? [];
  const max = Math.max(1, ...employees.map((item) => item.minutes));
  const shown = compact ? employees.slice(0, 4) : employees;

  return (
    <div className="space-y-4" data-testid="project-hours-summary">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat icon={Clock3} label={t("pc.hours.total")} value={formatHoursMinutes(hours.totalMinutes)} tone="200 90 50" />
        <Stat icon={CalendarDays} label={t("pc.hours.month")} value={formatHoursMinutes(hours.monthMinutes)} tone="201 138 30" />
        <Stat icon={Users} label={t("pc.hours.people")} value={hours.byEmployee ? String(employees.length) : "—"} tone="94 122 104" />
      </div>

      {hours.byEmployee && employees.length ? (
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-500">{t("pc.hours.byEmployee")}</p>
          <ul className="space-y-2">
            {shown.map((item) => (
              <li key={item.employeeId} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,10rem)_1fr_auto]">
                <span className="truncate font-medium text-slate-800">{nameOf(item.employeeId)}</span>
                <span className="h-2 overflow-hidden rounded-full bg-[var(--surface-3)]">
                  <span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--brand-gold),var(--brand-terracotta))]" style={{ width: `${Math.max(4, (item.minutes / max) * 100)}%` }} />
                </span>
                <span className="text-end tabular-nums text-slate-700" dir="ltr">
                  {formatHoursMinutes(item.minutes)}
                  {item.monthMinutes ? <span className="ms-1 text-xs text-slate-500">({formatHoursMinutes(item.monthMinutes)})</span> : null}
                </span>
              </li>
            ))}
          </ul>
          {employees.length ? <p className="mt-1.5 text-[11px] text-slate-500">{t("pc.hours.monthInParens")}</p> : null}
        </div>
      ) : null}

      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        <NotebookPen className="h-3.5 w-3.5" aria-hidden />
        {hours.firstDate ? t("pc.hours.sourceFrom", { date: formatDay(hours.firstDate, locale) }) : t("pc.hours.sourceEmpty")}
      </p>
    </div>
  );
}

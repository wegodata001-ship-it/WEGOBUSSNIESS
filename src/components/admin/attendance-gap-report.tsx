"use client";

import type { ClockStarts } from "@/lib/attendance/clock-start";
import type { TaskSlot } from "@/lib/attendance/task-days";
import { FromTasksTag } from "@/components/attendance/from-tasks-tag";
import { Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { GhostButton, inputClass } from "@/components/admin/ui";
import { DateRangeField } from "@/components/ui/date-fields";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { MapLink, WorkplaceBadge } from "@/components/admin/workplace-badge";
import { useI18n } from "@/components/providers/i18n-provider";
import { Spinner } from "@/components/ui/spinner";
import { GapValue } from "@/components/work-log/work-log-view";
import { buildGapRows, clockMinutes, type GapRow } from "@/lib/attendance/gap-report";
import { mapLink } from "@/lib/attendance/workplace";
import { employeeName } from "@/lib/admin/catalog";
import { shiftDateOnly } from "@/lib/dates/format";
import { gapLabel } from "@/lib/work-log/rules";
import { fetchTeamLogs, type DayAttendance } from "@/lib/work-log/client";
import type { Employee } from "@/types/employee";
import type { WorkLog } from "@/types/work-log";
import type { WorkSession } from "@/types/work-hours";

function csvEscape(value: string) {
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

/** "Work without clock-in" / "completed manually" next to a day. */
function DayTags({ row }: { row: GapRow }) {
  const { t } = useI18n();
  if (!row.noClockIn && !row.manual && !row.fromTasks) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {row.fromTasks ? <FromTasksTag /> : null}
      {row.noClockIn ? <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{t("hoursReport.noClockIn")}</span> : null}
      {row.manual ? <span className="inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{t("hoursReport.manual")}</span> : null}
    </span>
  );
}

export function AttendanceGapReport({
  businessId,
  today,
  employees,
  sessions,
}: {
  businessId: string;
  today: string;
  employees: Employee[];
  sessions: WorkSession[];
}) {
  const { t } = useI18n();
  const defaultFrom = shiftDateOnly(today, -6);
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState("");
  const [data, setData] = useState<{ logs: WorkLog[]; attendance: Record<string, DayAttendance>; taskSlots: TaskSlot[]; clockStarts: ClockStarts | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!from || !to) return;
    if (to < from) {
      setError(t("attendance.gaps.badRange"));
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    void fetchTeamLogs(businessId, from, to).then((result) => {
      if (!alive) return;
      setLoading(false);
      if (!result.ok) {
        setError(result.error === "RANGE_TOO_LONG" ? t("attendance.gaps.rangeTooLong") : t("attendance.gaps.loadFailed"));
        return;
      }
      setData({ logs: result.logs, attendance: result.attendance, taskSlots: result.taskSlots, clockStarts: result.clockStarts });
    });
    return () => {
      alive = false;
    };
  }, [businessId, from, t, to]);

  const rows = useMemo<GapRow[]>(
    () => (data ? buildGapRows({ logs: data.logs, attendance: data.attendance, sessions, employeeId: employeeId || undefined, taskSlots: data.taskSlots, clockStarts: data.clockStarts }) : []),
    [data, employeeId, sessions],
  );
  const flaggedCount = rows.filter((row) => row.flagged).length;

  function placeText(row: GapRow) {
    return row.places
      .map((place) => `${t(`attendance.workplace.${place.workplace}`)}${place.clientName ? ` · ${place.clientName}` : ""}`)
      .join(" / ");
  }

  function exportCsv() {
    const header = [
      t("attendance.employee"),
      t("attendance.date"),
      t("attendance.gaps.attendance"),
      t("attendance.gaps.reported"),
      t("attendance.gaps.gap"),
      t("attendance.workplace.label"),
      t("attendance.workplace.map"),
      "",
    ];
    const lines = [header, ...rows.map((row) => [
      employeeName(employees, row.employeeId),
      row.date,
      clockMinutes(row.attendanceMinutes),
      row.hasLog ? clockMinutes(row.reportedMinutes) : "",
      row.fromTasks ? "" : gapLabel(row.gap),
      placeText(row),
      mapLink(row.geo) ?? "",
      [row.noClockIn ? t("hoursReport.noClockIn") : "", row.manual ? t("hoursReport.manual") : "", row.fromTasks ? t("hoursReport.fromTasks") : ""].filter(Boolean).join(" · "),
    ])];
    const blob = new Blob([`﻿${lines.map((line) => line.map(csvEscape).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `wego-attendance-gaps-${from}_${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4" data-testid="attendance-gap-report">
      <div className="flex justify-end">
        <GhostButton disabled={!rows.length} onClick={exportCsv}>
          <span className="inline-flex items-center gap-1.5"><Download className="h-4 w-4" />{t("attendance.gaps.export")}</span>
        </GhostButton>
      </div>
      <FilterBar
        testId="gap-filters"
        activeCount={[from !== defaultFrom || to !== today, employeeId].filter(Boolean).length}
        onClear={() => {
          setFrom(defaultFrom);
          setTo(today);
          setEmployeeId("");
        }}
      >
        <FilterField label={`${t("attendance.gaps.from")} – ${t("attendance.gaps.to")}`}>
          <DateRangeField
            today={today}
            max={today}
            from={from}
            to={to}
            testId="gap-range"
            onChange={(range) => {
              if (!range.from || !range.to) return;
              setFrom(range.from);
              setTo(range.to);
            }}
          />
        </FilterField>
        <FilterField label={t("attendance.employee")}>
          <select className={inputClass} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
            <option value="">{t("attendance.gaps.allEmployees")}</option>
            {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
          </select>
        </FilterField>
      </FilterBar>

      <p className="text-xs text-slate-500">{t("attendance.gaps.hint")}</p>

      {error ? <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {loading && !data ? <Spinner label={t("common.loading")} /> : null}

      {data && !error ? (
        rows.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{t("attendance.gaps.empty")}</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              {t("attendance.gaps.flagged")}: <span className="font-semibold text-[var(--brand-primary)]">{flaggedCount}</span>
            </p>
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
              <table className="min-w-full text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("attendance.employee")}</th>
                    <th className="px-3 py-2 text-start">{t("attendance.date")}</th>
                    <th className="px-3 py-2 text-start">{t("attendance.gaps.attendance")}</th>
                    <th className="px-3 py-2 text-start">{t("attendance.gaps.reported")}</th>
                    <th className="px-3 py-2 text-start">{t("attendance.gaps.gap")}</th>
                    <th className="px-3 py-2 text-start">{t("attendance.workplace.label")}</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium text-slate-800">{employeeName(employees, row.employeeId)}</td>
                      <td className="px-3 py-2">
                        <span className="block tabular-nums" dir="ltr">{row.date}</span>
                        <DayTags row={row} />
                      </td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">
                        {clockMinutes(row.attendanceMinutes)}
                        {row.open ? <span className="ms-1 inline-block h-2 w-2 rounded-full bg-emerald-500" title={t("attendance.working")} /> : null}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {row.hasLog ? <span dir="ltr">{clockMinutes(row.reportedMinutes)}</span> : <span className="text-slate-400">{t("attendance.gaps.noLog")}</span>}
                      </td>
                      <td className="px-3 py-2 font-semibold">{row.fromTasks ? "—" : <GapValue gap={row.gap} flagged={row.flagged} />}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {row.places.length
                            ? row.places.map((place) => <WorkplaceBadge key={`${place.workplace}-${place.clientName ?? ""}`} workplace={place.workplace} clientName={place.clientName} />)
                            : <WorkplaceBadge workplace={null} />}
                        </div>
                      </td>
                      <td className="px-3 py-2"><MapLink geo={row.geo} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 md:hidden">
              {rows.map((row) => (
                <div key={row.key} className={`rounded-2xl border bg-white p-4 ${row.flagged ? "border-[var(--brand-primary)]/40" : "border-slate-200"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{employeeName(employees, row.employeeId)}</p>
                      <p className="text-xs tabular-nums text-slate-500" dir="ltr">{row.date}</p>
                      <DayTags row={row} />
                    </div>
                    <span className="text-lg font-semibold">{row.fromTasks ? "—" : <GapValue gap={row.gap} flagged={row.flagged} />}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs text-slate-500">{t("attendance.gaps.attendance")}</p>
                      <p className="font-medium tabular-nums" dir="ltr">{clockMinutes(row.attendanceMinutes)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">{t("attendance.gaps.reported")}</p>
                      <p className="font-medium tabular-nums">
                        {row.hasLog ? <span dir="ltr">{clockMinutes(row.reportedMinutes)}</span> : <span className="text-slate-400">{t("attendance.gaps.noLog")}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {row.places.map((place) => <WorkplaceBadge key={`${place.workplace}-${place.clientName ?? ""}`} workplace={place.workplace} clientName={place.clientName} />)}
                    <MapLink geo={row.geo} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )
      ) : null}
    </div>
  );
}

"use client";

import { clockStartFor, type ClockStarts } from "@/lib/attendance/clock-start";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, Clock3, FilePlus2, ListChecks, NotebookPen, UserCheck } from "lucide-react";
import { BulkCompletionModal } from "@/components/attendance/bulk-completion-modal";
import { ClockStartNote, FromTasksTag } from "@/components/attendance/from-tasks-tag";
import type { TaskSlot } from "@/lib/attendance/task-days";
import { PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { WorkplaceBadge } from "@/components/admin/workplace-badge";
import { AttendanceRequestModal, RequestStatusPill } from "@/components/attendance/attendance-request-modal";
import { DateRangeField } from "@/components/ui/date-fields";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { Spinner } from "@/components/ui/spinner";
import { GapValue } from "@/components/work-log/work-log-view";
import { formatDurationForExport, formatHoursMinutes } from "@/lib/admin/attendance";
import { employeeName, useBusinessCatalog } from "@/lib/admin/catalog";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { buildDayRows, periodTotals, requestPrefill, type DayRow } from "@/lib/attendance/day-report";
import { fetchAttendanceRequests, type AttendanceRequestForm } from "@/lib/attendance/requests-client";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import type { MessageKey } from "@/lib/i18n/types";
import { fetchOwnLogs, fetchTeamLogs } from "@/lib/work-log/client";
import { entryTargetLabel, gapLabel } from "@/lib/work-log/rules";
import type { AttendanceRequest } from "@/types/work-hours";
import type { WorkLogEntry } from "@/types/work-log";

type LogDay = { employeeId: string; date: string; entries: WorkLogEntry[] };
type LoadedDays = { logs: LogDay[]; taskSlots: TaskSlot[]; clockStarts: ClockStarts | null };
const NO_DAYS: LoadedDays = { logs: [], taskSlots: [], clockStarts: null };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function linkedRange(from: string | null, to: string | null, today: string) {
  if (!from || !to || !DATE_ONLY.test(from) || !DATE_ONLY.test(to) || to < from || from > today) return null;
  return { from, to: to > today ? today : to };
}

function csvEscape(value: string) {
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

/**
 * Hours report: one row per day — attendance (in–out, several shifts summed) next to what was
 * logged in the work log, the gap and where the day was worked. A day opens its log rows.
 */
export function HoursView() {
  const { t, locale } = useI18n();
  const { business, membership, can } = useBusinessContext();
  const businessId = business?.id ?? null;
  const { data, loading } = useBusinessCatalog(businessId);
  const today = todayInTimeZone(business?.timezone);
  const viewAll = can("workHours.viewAll") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const myEmployeeId = membership?.employeeId ?? null;
  const wordsLocale = locale === "ar" ? "ar" : "he";
  const defaultFrom = shiftDateOnly(today, -30);
  // A link from the attendance page may carry the range (and, for a manager, the employee).
  const searchParams = useSearchParams();
  const linked = linkedRange(searchParams.get("from"), searchParams.get("to"), today);
  const [from, setFrom] = useState(linked?.from ?? defaultFrom);
  const [to, setTo] = useState(linked?.to ?? today);
  const [employeeId, setEmployeeId] = useState(viewAll ? searchParams.get("employee") ?? "" : myEmployeeId ?? "");
  const [projectId, setProjectId] = useState("");
  const [loaded, setLoaded] = useState<LoadedDays>(NO_DAYS);
  const [cardLoaded, setCardLoaded] = useState<LoadedDays>(NO_DAYS);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [logsError, setLogsError] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [requests, setRequests] = useState<AttendanceRequest[]>([]);
  const [requestForm, setRequestForm] = useState<Partial<AttendanceRequestForm> | null>(null);
  const [sentNotice, setSentNotice] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const weekStart = shiftDateOnly(today, -6);
  const monthStart = `${today.slice(0, 7)}-01`;
  const cardsFrom = weekStart < monthStart ? weekStart : monthStart;

  const loadLogs = useCallback(async (rangeFrom: string, rangeTo: string): Promise<LoadedDays | null> => {
    if (!businessId) return NO_DAYS;
    const result = viewAll ? await fetchTeamLogs(businessId, rangeFrom, rangeTo) : await fetchOwnLogs(businessId, rangeFrom, rangeTo);
    if (!result.ok) return null;
    return {
      logs: result.logs.map((log) => ({ employeeId: log.employeeId, date: log.date, entries: log.entries })),
      taskSlots: result.taskSlots,
      clockStarts: result.clockStarts,
    };
  }, [businessId, viewAll]);

  useEffect(() => {
    if (!from || !to || to < from) return;
    let alive = true;
    void loadLogs(from, to).then((next) => {
      if (!alive) return;
      setLogsError(next === null);
      setLoaded(next ?? NO_DAYS);
    });
    return () => {
      alive = false;
    };
  }, [from, loadLogs, to]);

  useEffect(() => {
    let alive = true;
    void loadLogs(cardsFrom, today).then((next) => {
      if (alive) setCardLoaded(next ?? NO_DAYS);
    });
    return () => {
      alive = false;
    };
  }, [cardsFrom, loadLogs, today]);

  const loadRequests = useCallback(async () => {
    if (!businessId || !myEmployeeId) return;
    const result = await fetchAttendanceRequests(businessId, "mine");
    if (result.ok) setRequests(result.requests);
  }, [businessId, myEmployeeId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  // Open shifts count until now.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const scopedSessions = useMemo(() => {
    if (viewAll) return data.sessions;
    if (!myEmployeeId) return [];
    return data.sessions.filter((session) => session.employeeId === myEmployeeId);
  }, [data.sessions, myEmployeeId, viewAll]);

  const scopedEmployees = useMemo(() => {
    if (viewAll) return data.employees;
    return data.employees.filter((item) => item.id === myEmployeeId);
  }, [data.employees, myEmployeeId, viewAll]);

  const scopeEmployee = employeeId || (viewAll ? undefined : myEmployeeId ?? undefined);

  const rows = useMemo(
    () => buildDayRows({ sessions: scopedSessions, logs: loaded.logs, taskSlots: loaded.taskSlots, clockStarts: loaded.clockStarts, from, to, employeeId: scopeEmployee, projectId: projectId || undefined, now }),
    [from, loaded, now, projectId, scopeEmployee, scopedSessions, to],
  );

  const cards = useMemo(() => {
    const totals = (rangeFrom: string) => periodTotals(buildDayRows({ sessions: scopedSessions, logs: cardLoaded.logs, taskSlots: cardLoaded.taskSlots, clockStarts: cardLoaded.clockStarts, from: rangeFrom, to: today, employeeId: scopeEmployee, now }));
    return [
      { key: "today", label: t("hours.todayTotal"), ...totals(today) },
      { key: "week", label: t("attendance.week"), ...totals(weekStart) },
      { key: "month", label: t("attendance.month"), ...totals(monthStart) },
    ];
  }, [cardLoaded, monthStart, now, scopeEmployee, scopedSessions, t, today, weekStart]);

  const pendingDates = useMemo(() => new Set(requests.filter((item) => item.status === "PENDING").map((item) => item.date)), [requests]);
  // "Complete attendance from tasks": my own days in the range with work and no clock-in, not already asked for.
  // Only from the attendance clock start on — earlier days already count "by the tasks".
  const bulkDays = useMemo(() => {
    if (!myEmployeeId) return [];
    return buildDayRows({ sessions: scopedSessions, logs: loaded.logs, taskSlots: loaded.taskSlots, clockStarts: loaded.clockStarts, from, to, employeeId: myEmployeeId, now })
      .filter((row) => row.noClockIn && !pendingDates.has(row.date))
      .sort((left, right) => left.date.localeCompare(right.date));
  }, [from, loaded, myEmployeeId, now, pendingDates, scopedSessions, to]);
  const showEmployee = viewAll && !employeeId;

  if (loading) return <Spinner label={t("hours.loading")} />;
  if (!businessId) return null;

  if (!viewAll && !myEmployeeId) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("nav.hours")} subtitle={t("hours.subtitle")} />
        <EmptyState icon={Clock3} title={t("attendance.noEmployee")} />
      </div>
    );
  }

  function attendanceText(row: DayRow) {
    if (row.fromTasks) return row.taskDayStart && row.taskDayEnd ? `${row.taskDayStart}–${row.taskDayEnd}` : formatHoursMinutes(row.attendanceMinutes);
    if (!row.shifts.length) return "";
    if (row.shifts.length === 1) {
      const shift = row.shifts[0];
      return `${shift.startTime}–${shift.open ? t("hoursReport.open") : shift.endTime ?? ""}`;
    }
    return formatHoursMinutes(row.attendanceMinutes);
  }

  function placeText(row: DayRow) {
    return row.places.map((place) => `${t(`attendance.workplace.${place.workplace}` as MessageKey)}${place.clientName ? ` · ${place.clientName}` : ""}`).join(" / ");
  }

  function sourceText(row: DayRow) {
    if (row.source === "TASKS") return t("hoursReport.fromTasks");
    if (row.source === "MANUAL") return t("hoursReport.manual");
    if (row.source === "CLOCK") return t("hoursReport.sourceClock");
    return "";
  }

  function exportCsv() {
    if (!viewAll) return;
    const header = [t("hoursReport.colDate"), t("common.employee"), t("hoursReport.colAttendance"), t("hoursReport.colReported"), t("hoursReport.colGap"), t("hoursReport.colPlace"), t("hoursReport.colSource"), ""];
    const lines = [header, ...rows.map((row) => [
      row.date,
      employeeName(data.employees, row.employeeId),
      formatDurationForExport(row.attendanceMinutes, wordsLocale),
      formatDurationForExport(row.reportedMinutes, wordsLocale),
      row.gap ? gapLabel(row.gap.gap) : "",
      placeText(row),
      sourceText(row),
      [row.noClockIn ? t("hoursReport.noClockIn") : "", row.manual ? t("hoursReport.manual") : ""].filter(Boolean).join(" · "),
    ])];
    const blob = new Blob([`﻿${lines.map((line) => line.map(csvEscape).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `wego-hours-${from}_${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function askFor(row: DayRow | null) {
    setSentNotice(false);
    setRequestForm(row ? requestPrefill(row) : {});
  }

  /** Tags + the request button, shared by the table and the phone cards. */
  function rowTags(row: DayRow) {
    const mine = row.employeeId === myEmployeeId;
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {row.noClockIn ? (
          <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{t("hoursReport.noClockIn")}</span>
        ) : null}
        {row.manual ? (
          <span className="inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{t("hoursReport.manual")}</span>
        ) : null}
        {row.fromTasks ? <FromTasksTag /> : null}
        {row.noClockIn && mine ? (
          pendingDates.has(row.date) ? (
            <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{t("hoursReport.pending")}</span>
          ) : (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                askFor(row);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--brand-primary)] px-2.5 text-[11px] font-semibold text-[var(--brand-primary)] hover:bg-[rgb(var(--brand-primary-rgb)/0.06)]"
              data-testid="hours-request-completion"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> {t("attReq.button")}
            </button>
          )
        ) : null}
      </span>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.hours")}
        subtitle={t("hours.subtitle")}
        actions={
          <>
            {myEmployeeId ? (
              <button
                type="button"
                onClick={() => {
                  setSentNotice(false);
                  setBulkOpen(true);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--brand-primary)] bg-white px-3 text-sm font-semibold text-[var(--brand-primary)] hover:bg-[rgb(var(--brand-primary-rgb)/0.06)]"
                data-testid="hours-bulk-completion"
              >
                <ListChecks className="h-4 w-4" /> {t("attReq.bulkButton")}
                {bulkDays.length ? <span className="rounded-full bg-[var(--brand-primary)] px-1.5 text-[11px] text-white">{bulkDays.length}</span> : null}
              </button>
            ) : null}
            {myEmployeeId ? (
              <button
                type="button"
                onClick={() => askFor(null)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FilePlus2 className="h-4 w-4" /> {t("attReq.button")}
              </button>
            ) : null}
            {viewAll ? (
              <>
                <PrimaryButton onClick={exportCsv}>{t("hours.exportCsv")}</PrimaryButton>
                <PrimaryButton onClick={() => window.print()}>{t("hours.exportPdf")}</PrimaryButton>
              </>
            ) : null}
          </>
        }
      />

      {sentNotice ? (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700" role="status">{t("attReq.sent")}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3" data-testid="hours-cards">
        {cards.map((card) => (
          <article key={card.key} className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]">
            <p className="flex items-center justify-between gap-2 text-sm font-medium text-slate-600">
              {card.label}
              {card.open ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">{t("hoursReport.open")}</span> : null}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <p className="flex items-center gap-1 text-xs text-slate-500"><UserCheck className="h-3.5 w-3.5" /> {t("hoursReport.attendance")}</p>
                <p className="text-2xl font-semibold tabular-nums text-slate-900" dir="ltr">{formatHoursMinutes(card.attendance)}</p>
              </div>
              <div>
                <p className="flex items-center gap-1 text-xs text-slate-500"><NotebookPen className="h-3.5 w-3.5" /> {t("hoursReport.reported")}</p>
                <p className="text-2xl font-semibold tabular-nums text-slate-900" dir="ltr">{formatHoursMinutes(card.reported)}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
      {scopeEmployee ? (
        <ClockStartNote
          clockStart={clockStartFor(cardLoaded.clockStarts, scopeEmployee)}
          name={scopeEmployee !== myEmployeeId ? employeeName(data.employees, scopeEmployee) : undefined}
          testId="hours-clock-start-note"
        />
      ) : null}

      <FilterBar
        testId="hours-filters"
        activeCount={[from !== defaultFrom || to !== today, viewAll && employeeId, projectId].filter(Boolean).length}
        onClear={() => {
          setFrom(defaultFrom);
          setTo(today);
          if (viewAll) setEmployeeId("");
          setProjectId("");
        }}
      >
        <FilterField label={t("filters.dates")}>
          <DateRangeField
            today={today}
            max={today}
            from={from}
            to={to}
            onChange={(range) => {
              if (!range.from || !range.to) return;
              setFrom(range.from);
              setTo(range.to);
            }}
          />
        </FilterField>
        {viewAll ? (
          <FilterField label={t("common.employee")}>
            <select className={inputClass} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
              <option value="">{t("meetings.allEmployees")}</option>
              {scopedEmployees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          </FilterField>
        ) : null}
        <FilterField label={t("common.project")}>
          <select className={inputClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">{t("meetings.allProjects")}</option>
            {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </FilterField>
      </FilterBar>

      {logsError ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{t("hoursReport.logsFailed")}</p> : null}

      <SectionCard title={t("hours.details")}>
        {rows.length ? (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full text-sm" data-testid="hours-day-table">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="w-6 py-2" />
                    <th className="py-2 text-start">{t("hoursReport.colDate")}</th>
                    {showEmployee ? <th className="py-2 text-start">{t("common.employee")}</th> : null}
                    <th className="py-2 text-start">{t("hoursReport.colAttendance")}</th>
                    <th className="py-2 text-start">{t("hoursReport.colReported")}</th>
                    <th className="py-2 text-start">{t("hoursReport.colGap")}</th>
                    <th className="py-2 text-start">{t("hoursReport.colPlace")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const open = openKey === row.key;
                    return (
                      <Fragment key={row.key}>
                        <tr
                          tabIndex={0}
                          role="button"
                          aria-expanded={open}
                          aria-label={`${t("hoursReport.openDay")} ${formatDateDisplay(row.date)}`}
                          onClick={() => setOpenKey(open ? null : row.key)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setOpenKey(open ? null : row.key);
                            }
                          }}
                          className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                        >
                          <td className="py-2.5"><ChevronDown className={`h-4 w-4 text-slate-400 transition ${open ? "rotate-180" : ""}`} /></td>
                          <td className="py-2.5">
                            <span className="block font-medium text-slate-800">{formatDateDisplay(row.date)}</span>
                            <span className="mt-1 block">{rowTags(row)}</span>
                          </td>
                          {showEmployee ? <td className="py-2.5">{employeeName(data.employees, row.employeeId)}</td> : null}
                          <td className="py-2.5">
                            {row.fromTasks ? (
                              <>
                                <span className="tabular-nums" dir="ltr">{attendanceText(row)}</span>
                                {row.taskDayStart ? <span className="block text-xs tabular-nums text-slate-500" dir="ltr">{formatHoursMinutes(row.attendanceMinutes)}</span> : null}
                              </>
                            ) : row.shifts.length ? (
                              <>
                                <span className="tabular-nums" dir="ltr">{attendanceText(row)}</span>
                                {row.shifts.length > 1 ? <span className="ms-1.5 text-xs text-slate-500">{t("hoursReport.shifts", { count: String(row.shifts.length) })}</span> : null}
                                {row.open ? <span className="ms-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" title={t("hoursReport.open")} /> : null}
                                {row.shifts.length === 1 ? <span className="block text-xs tabular-nums text-slate-500" dir="ltr">{formatHoursMinutes(row.attendanceMinutes)}</span> : null}
                              </>
                            ) : <span className="text-slate-400">—</span>}
                          </td>
                          <td className="py-2.5 tabular-nums">{row.reportedMinutes ? <span dir="ltr">{formatHoursMinutes(row.reportedMinutes)}</span> : <span className="text-slate-400">—</span>}</td>
                          <td className="py-2.5 font-semibold">{row.gap ? <GapValue gap={row.gap.gap} flagged={row.gap.flagged} /> : "—"}</td>
                          <td className="py-2.5">
                            <span className="flex flex-wrap gap-1">
                              {row.places.length ? row.places.map((place) => <WorkplaceBadge key={`${place.workplace}-${place.clientName ?? ""}`} workplace={place.workplace} clientName={place.clientName} />) : <span className="text-slate-400">—</span>}
                            </span>
                          </td>
                        </tr>
                        {open ? (
                          <tr className="bg-slate-50/60">
                            <td colSpan={showEmployee ? 7 : 6} className="px-2 pb-3">
                              <DayDetails row={row} />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 md:hidden" data-testid="hours-day-cards">
              {rows.map((row) => {
                const open = openKey === row.key;
                return (
                  <article key={row.key} className={`rounded-2xl border bg-white ${row.gap?.flagged ? "border-[var(--brand-primary)]/40" : "border-[var(--line)]"}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenKey(open ? null : row.key)}
                      className="w-full p-3 text-start"
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-800">{formatDateDisplay(row.date)}</span>
                          {showEmployee ? <span className="block truncate text-xs text-slate-500">{employeeName(data.employees, row.employeeId)}</span> : null}
                        </span>
                        <span className="flex items-center gap-2">
                          {row.gap ? <span className="text-lg font-semibold"><GapValue gap={row.gap.gap} flagged={row.gap.flagged} /></span> : null}
                          <ChevronDown className={`h-4 w-4 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
                        </span>
                      </span>
                      <span className="mt-2 grid grid-cols-2 gap-2 text-sm">
                        <span>
                          <span className="block text-xs text-slate-500">{t("hoursReport.colAttendance")}</span>
                          <span className="block font-medium tabular-nums" dir="ltr">{row.shifts.length || row.fromTasks ? formatHoursMinutes(row.attendanceMinutes) : "—"}</span>
                          {row.fromTasks && row.taskDayStart ? <span className="block text-xs text-slate-500" dir="ltr">{attendanceText(row)}</span> : null}
                          {row.shifts.length ? (
                            <span className="block text-xs text-slate-500">
                              {row.shifts.length > 1 ? t("hoursReport.shifts", { count: String(row.shifts.length) }) : <span dir="ltr">{attendanceText(row)}</span>}
                            </span>
                          ) : null}
                        </span>
                        <span>
                          <span className="block text-xs text-slate-500">{t("hoursReport.colReported")}</span>
                          <span className="block font-medium tabular-nums" dir="ltr">{row.reportedMinutes ? formatHoursMinutes(row.reportedMinutes) : "—"}</span>
                        </span>
                      </span>
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3">
                      {rowTags(row)}
                      {row.places.map((place) => <WorkplaceBadge key={`${place.workplace}-${place.clientName ?? ""}`} workplace={place.workplace} clientName={place.clientName} />)}
                    </div>
                    {open ? <div className="border-t border-[var(--line)] p-3"><DayDetails row={row} /></div> : null}
                  </article>
                );
              })}
            </div>
          </>
        ) : <EmptyState icon={Clock3} title={t("hoursReport.empty")} />}
      </SectionCard>

      {myEmployeeId && requests.length ? (
        <SectionCard title={t("hoursReport.myRequests")}>
          <ul className="divide-y divide-slate-100 text-sm" data-testid="my-attendance-requests">
            {requests.map((request) => (
              <li key={request.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-800">{formatDateDisplay(request.date)}</span>
                  <span className="tabular-nums text-slate-600" dir="ltr">{request.startTime}–{request.endTime}</span>
                  <WorkplaceBadge workplace={request.workplace} />
                  <RequestStatusPill status={request.status} />
                </span>
                {request.reviewNote ? <span className="text-xs text-slate-500">{t("attReq.reviewNote")}: {request.reviewNote}</span> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      {bulkOpen ? (
        <BulkCompletionModal
          businessId={businessId}
          days={bulkDays}
          onClose={() => setBulkOpen(false)}
          onSent={(sent) => {
            setSentNotice(true);
            setRequests((current) => [...sent, ...current]);
          }}
        />
      ) : null}
      {requestForm ? (
        <AttendanceRequestModal
          businessId={businessId}
          today={today}
          initial={requestForm}
          onClose={() => setRequestForm(null)}
          onSent={(request) => {
            setRequestForm(null);
            setSentNotice(true);
            setRequests((current) => [request, ...current]);
          }}
        />
      ) : null}
    </div>
  );
}

/** A day opened: its shifts and its work-log rows. */
function DayDetails({ row }: { row: DayRow }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3 pt-1" data-testid="hours-day-details">
      {row.fromTasks ? (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200" data-testid="hours-day-from-tasks">
          {t("hoursReport.fromTasksHint")} <span className="font-semibold tabular-nums" dir="ltr">{formatHoursMinutes(row.attendanceMinutes)}</span>
        </p>
      ) : null}
      {row.shifts.length ? (
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">{t("hoursReport.shiftsTitle")}</p>
          <ul className="flex flex-wrap gap-1.5">
            {row.shifts.map((shift) => (
              <li key={shift.id} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-slate-700">
                <span className="tabular-nums" dir="ltr">{shift.startTime}–{shift.open ? t("hoursReport.open") : shift.endTime ?? ""}</span>
                <span className="tabular-nums text-slate-500" dir="ltr">{formatHoursMinutes(shift.minutes)}</span>
                {shift.workplace ? <WorkplaceBadge workplace={shift.workplace} clientName={shift.workplaceClientName} /> : null}
                {shift.manual ? <span className="rounded-full bg-violet-50 px-1.5 text-[10px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{t("hoursReport.manual")}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {row.taskSlots.length ? (
        <div data-testid="hours-day-tasks">
          <p className="mb-1 text-xs font-semibold text-slate-600">{t("hoursReport.taskRows")}</p>
          <ul className="flex flex-wrap gap-1.5">
            {row.taskSlots.map((slot) => (
              <li key={slot.taskId} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-slate-700">
                <span className="shrink-0 tabular-nums" dir="ltr">{slot.startTime}–{slot.endTime}</span>
                <span className="min-w-0 truncate">{slot.title || t("attReq.bulkUntitled")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <p className="mb-1 text-xs font-semibold text-slate-600">{t("hoursReport.logRows")}</p>
        {row.entries.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-[var(--line)] bg-white text-sm">
            {row.entries.map((entry) => (
              <li key={entry.id} className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-center sm:gap-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-800">{entry.taskTitle || entry.description || entryTargetLabel(entry)}</span>
                  {entry.taskTitle && entry.description && entry.description !== entry.taskTitle ? <span className="block truncate text-xs text-slate-500">{entry.description}</span> : null}
                </span>
                <span className="truncate text-xs text-slate-600"><span className="text-slate-400 sm:hidden">{t("hoursReport.colProject")}: </span>{entry.projectName || "—"}</span>
                <span className="truncate text-xs text-slate-600"><span className="text-slate-400 sm:hidden">{t("hoursReport.colClient")}: </span>{entry.clientName || "—"}</span>
                <span className="text-xs tabular-nums text-slate-600" dir="ltr">{entry.startTime || entry.endTime ? `${entry.startTime ?? ""}–${entry.endTime ?? ""}` : "—"}</span>
                <span className="font-semibold tabular-nums text-slate-800" dir="ltr">{formatHoursMinutes(entry.minutes)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-slate-500">{t("hoursReport.noLogRows")}</p>}
      </div>
    </div>
  );
}

"use client";

import { clockStartFor, type ClockStarts } from "@/lib/attendance/clock-start";
import { isBeforeClockStart, type TaskSlot } from "@/lib/attendance/task-days";
import { FromTasksTag } from "@/components/attendance/from-tasks-tag";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2, ChevronDown, ClipboardCheck, CloudOff, Download, History, MapPin, NotebookPen, RefreshCw } from "lucide-react";
import { GhostButton, Modal, PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { Spinner } from "@/components/ui/spinner";
import { DateRangeField } from "@/components/ui/date-fields";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { WorkLogHistoryModal, formatStamp } from "@/components/work-log/work-log-history";
import { GapValue } from "@/components/work-log/work-log-view";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { listBusinessEmployees } from "@/lib/data/employees";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import type { MessageKey } from "@/lib/i18n/types";
import {
  fetchPickers,
  fetchTeamLogs,
  type DayAttendance,
  type PickerClient,
} from "@/lib/work-log/client";
import { workTeamRows, weekStartOf, type TeamRow } from "@/lib/work-log/team";
import { attendanceGap, entryMinutes, entryTargetLabel, toCsv } from "@/lib/work-log/rules";
import type { Employee } from "@/types/employee";
import type { WorkLog, WorkLogEntry, WorkLogStatus } from "@/types/work-log";

const STATUS_TONE: Record<WorkLogStatus, string> = {
  DRAFT: "bg-amber-50 text-amber-700",
  SAVED: "bg-emerald-50 text-emerald-700",
  AUTO_SAVED: "bg-sky-50 text-sky-700",
};

function StatusPill({ status }: { status: WorkLogStatus }) {
  const { t } = useI18n();
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONE[status]}`}>{t(`workLog.status.${status}` as MessageKey)}</span>;
}

/** Filter value: "c:<clientId>", "n:<clientName>" (client known only by name) or "p:<projectId>". */
function entryMatchesTarget(entry: WorkLogEntry, target: string, clients: PickerClient[]) {
  if (!target) return true;
  if (target.startsWith("p:")) return entry.projectId === target.slice(2);
  const group = clients.find((item) => item.key === target);
  if (!group) return false;
  if (group.clientId && entry.clientId === group.clientId) return true;
  if (group.name && entry.clientName === group.name) return true;
  return Boolean(entry.projectId && group.projects.some((project) => project.id === entry.projectId));
}

export function TeamWorkLogsView() {
  const { t } = useI18n();
  const { business } = useBusinessContext();
  const businessId = business?.id ?? null;
  const today = todayInTimeZone(business?.timezone);

  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState("");
  const [target, setTarget] = useState("");
  const [logs, setLogs] = useState<WorkLog[]>([]);
  const [attendance, setAttendance] = useState<Record<string, DayAttendance>>({});
  const [taskSlots, setTaskSlots] = useState<TaskSlot[]>([]);
  const [clockStarts, setClockStarts] = useState<ClockStarts | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [clients, setClients] = useState<PickerClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [historyLog, setHistoryLog] = useState<WorkLog | null>(null);
  const [openEmployee, setOpenEmployee] = useState<string | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [weekLogs, setWeekLogs] = useState<WorkLog[]>([]);
  const weekStart = weekStartOf(today);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    const result = await fetchTeamLogs(businessId, from, to);
    if (result.ok) {
      setLogs(result.logs);
      setAttendance(result.attendance);
      setTaskSlots(result.taskSlots);
      setClockStarts(result.clockStarts);
      setReviewCount(result.reviewCount);
      setError("");
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [businessId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  // "Hours per client this week" does not follow the range filter.
  useEffect(() => {
    if (!businessId) return;
    void fetchTeamLogs(businessId, weekStart, today).then((result) => {
      if (result.ok) setWeekLogs(result.logs);
    });
  }, [businessId, today, weekStart]);

  useEffect(() => {
    if (!businessId) return;
    void listBusinessEmployees(businessId).then((result) => setEmployees(result.data ?? []));
    void fetchPickers(businessId).then((result) => {
      if (result.ok) setClients(result.clients);
    });
  }, [businessId]);

  const nameOf = useCallback(
    (id: string) => employees.find((item) => item.id === id)?.displayName || "—",
    [employees],
  );

  // Logs (and their rows) after the employee + client/project filters.
  const visible = useMemo(() => logs
    .filter((log) => !employeeId || log.employeeId === employeeId)
    .map((log) => ({ log, entries: log.entries.filter((entry) => entryMatchesTarget(entry, target, clients)) }))
    .filter((item) => !target || item.entries.length), [clients, employeeId, logs, target]);

  const allEntries = useMemo(() => visible.flatMap((item) => item.entries), [visible]);
  const teamRows = useMemo<TeamRow[]>(
    () => workTeamRows({ logs: visible, attendance, employeeId, from, to, filtered: Boolean(target), taskSlots, clockStarts }),
    [attendance, clockStarts, employeeId, from, target, taskSlots, to, visible],
  );
  const weekByClient = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of weekLogs) {
      if (employeeId && log.employeeId !== employeeId) continue;
      for (const entry of log.entries) {
        const key = entry.clientName || t("workLog.noClient");
        map.set(key, (map.get(key) ?? 0) + entryMinutes(entry));
      }
    }
    return [...map.entries()].filter(([, minutes]) => minutes > 0).sort((a, b) => b[1] - a[1]);
  }, [employeeId, t, weekLogs]);
  const placeLabel = useCallback((day: Pick<DayAttendance, "workplace" | "workplaceClientName">) => {
    if (!day.workplace) return "";
    const base = t(`attendance.workplace.${day.workplace}` as MessageKey);
    return day.workplace === "CLIENT" && day.workplaceClientName ? `${base}: ${day.workplaceClientName}` : base;
  }, [t]);

  function exportCsv() {
    const activity = (entry: WorkLogEntry) => (entry.activityType ? t(`workLog.activity.${entry.activityType}` as MessageKey) : "");
    const rows: Array<Array<string | number>> = [[
      t("common.date"),
      t("common.employee"),
      t("workLog.statusLabel"),
      t("common.client"),
      t("common.project"),
      t("workLog.task"),
      t("workLog.description"),
      t("workLog.activityType"),
      t("common.start"),
      t("common.end"),
      t("workLog.timeHM"),
      t("workLog.hoursDecimal"),
    ]];
    for (const { log, entries } of [...visible].sort((left, right) => left.log.date.localeCompare(right.log.date))) {
      for (const entry of entries) {
        const minutes = entryMinutes(entry);
        rows.push([
          log.date,
          nameOf(log.employeeId),
          t(`workLog.status.${log.status}` as MessageKey),
          entry.clientName,
          entry.projectName,
          entry.taskTitle,
          entry.description,
          activity(entry),
          entry.startTime ?? "",
          entry.endTime ?? "",
          formatHoursMinutes(minutes),
          (minutes / 60).toFixed(2),
        ]);
      }
    }
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `wego-work-logs-${from}_${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function setRange(days: number) {
    setFrom(shiftDateOnly(today, -(days - 1)));
    setTo(today);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("workLog.teamTitle")}
        subtitle={t("workLog.teamSubtitle")}
        actions={
          <>
            <GhostButton onClick={() => void load()}><RefreshCw className="h-4 w-4" /> {t("workLog.refresh")}</GhostButton>
            <PrimaryButton disabled={!allEntries.length} onClick={exportCsv}><Download className="h-4 w-4" /> {t("hours.exportCsv")}</PrimaryButton>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {[{ days: 1, key: "common.today" }, { days: 7, key: "workLog.last7" }, { days: 30, key: "workLog.last30" }].map((item) => (
          <button
            key={item.days}
            type="button"
            onClick={() => setRange(item.days)}
            className={`h-8 rounded-lg px-3 text-xs font-medium ${from === shiftDateOnly(today, -(item.days - 1)) && to === today ? "bg-[var(--brand-primary)] text-white" : "bg-slate-100 text-slate-600"}`}
          >
            {t(item.key as MessageKey)}
          </button>
        ))}
      </div>
      <FilterBar
        testId="team-log-filters"
        activeCount={[from !== today || to !== today, employeeId, target].filter(Boolean).length}
        onClear={() => {
          setFrom(today);
          setTo(today);
          setEmployeeId("");
          setTarget("");
        }}
      >
        <FilterField label={t("filters.dates")}>
          <DateRangeField
            today={today}
            max={today}
            from={from}
            to={to}
            testId="team-log-range"
            onChange={(range) => {
              if (!range.from || !range.to) return;
              setFrom(range.from);
              setTo(range.to);
            }}
          />
        </FilterField>
        <FilterField label={t("common.employee")}>
          <select className={inputClass} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
            <option value="">{t("meetings.allEmployees")}</option>
            {employees.filter((item) => item.status !== "INACTIVE").map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
          </select>
        </FilterField>
        <FilterField label={t("workLog.target")}>
          <select className={inputClass} value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">{t("workLog.allTargets")}</option>
            {clients.map((group) => (
              <optgroup key={group.key} label={group.name || t("workLog.noClient")}>
                {group.name ? <option value={group.key}>{group.name} · {t("workLog.allProjectsOfClient")}</option> : null}
                {group.projects.map((project) => <option key={project.id} value={`p:${project.id}`}>{project.name}</option>)}
              </optgroup>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {error ? (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <CloudOff className="h-4 w-4" /> {error === "RANGE_TOO_LONG" ? t("workLog.rangeTooLong") : t("workLog.loadFailed")}
        </div>
      ) : null}

      {loading ? <Spinner label={t("common.loading")} /> : (
        <>
          <SectionCard title={t("workLog.team.tableTitle")}>
            {teamRows.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-[760px] w-full text-sm" data-testid="team-log-table">
                  <thead className="text-xs text-slate-500">
                    <tr>
                      <th className="px-2 py-2 text-start font-medium">{t("common.employee")}</th>
                      <th className="px-2 py-2 text-start font-medium">{t("workLog.attendance")}</th>
                      <th className="px-2 py-2 text-start font-medium">{t("workLog.team.reportedCol")}</th>
                      <th className="px-2 py-2 text-start font-medium">{t("workLog.gap")}</th>
                      <th className="px-2 py-2 text-start font-medium">{t("workLog.team.placeCol")}</th>
                      <th className="px-2 py-2 text-start font-medium">{t("workLog.team.workCol")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamRows.map((row) => (
                      <tr
                        key={row.employeeId}
                        tabIndex={0}
                        role="button"
                        onClick={() => setOpenEmployee(row.employeeId)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setOpenEmployee(row.employeeId);
                          }
                        }}
                        className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                      >
                        <td className="px-2 py-2.5 font-semibold text-slate-900">
                          {nameOf(row.employeeId)}
                          {row.open ? <span className="ms-2 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">{t("workLog.team.atWork")}</span> : null}
                          {row.noClockInDates.length ? (
                            <span
                              className="ms-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              title={row.noClockInDates.map((date) => formatDateDisplay(date)).join(", ")}
                            >
                              {t("hoursReport.noClockIn")}{row.noClockInDates.length > 1 ? ` · ${row.noClockInDates.length}` : ""}
                            </span>
                          ) : null}
                          {row.taskDayDates.length ? (
                            <span
                              className="ms-2 inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"
                              title={row.taskDayDates.map((date) => formatDateDisplay(date)).join(", ")}
                              data-testid="team-from-tasks"
                            >
                              {t("hoursReport.fromTasks")}{row.taskDayDates.length > 1 ? ` · ${row.taskDayDates.length}` : ""}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5 tabular-nums">{row.attendance ? formatHoursMinutes(row.attendance) : "—"}</td>
                        <td className="px-2 py-2.5 tabular-nums">{row.reported ? formatHoursMinutes(row.reported) : <span className="text-slate-400">{t("workLog.team.notReported")}</span>}</td>
                        <td className="px-2 py-2.5 font-semibold">{row.gap ? <GapValue gap={row.gap.gap} flagged={row.gap.flagged} /> : "—"}</td>
                        <td className="px-2 py-2.5 text-slate-600">
                          {row.places.length ? (
                            <span className="inline-flex flex-wrap items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              {row.places.map((place) => placeLabel(place)).join(" · ")}
                            </span>
                          ) : "—"}
                        </td>
                        <td className="px-2 py-2.5 text-slate-600">
                          {row.topWork.length ? row.topWork.map((item) => (
                            <span key={item.label} className="me-2 inline-block">
                              {item.label} <span className="text-xs tabular-nums text-slate-400">{formatHoursMinutes(item.minutes)}</span>
                            </span>
                          )) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState icon={NotebookPen} title={t("workLog.noLogs")} />}
          </SectionCard>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <SectionCard title={t("workLog.team.weekByClient")}>
              {weekByClient.length ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {weekByClient.map(([client, minutes]) => (
                    <li key={client} className="flex items-center justify-between gap-3 py-2">
                      <span className="inline-flex min-w-0 items-center gap-2 truncate"><Building2 className="h-4 w-4 shrink-0 text-slate-400" /> {client}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{formatHoursMinutes(minutes)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="py-2 text-sm text-slate-500">{t("workLog.team.noWeekHours")}</p>}
            </SectionCard>
            <SectionCard title={t("workLog.team.reviewTitle")}>
              <div className="flex items-center justify-between gap-3">
                <p className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <ClipboardCheck className={`h-5 w-5 ${reviewCount ? "text-amber-600" : "text-emerald-600"}`} />
                  <span className="text-2xl font-semibold tabular-nums" data-testid="team-review-count">{reviewCount}</span>
                  {t("workLog.team.reviewHint")}
                </p>
                {reviewCount ? (
                  <Link href="/tasks" className="shrink-0 text-sm font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline">
                    {t("workLog.team.reviewOpen")}
                  </Link>
                ) : null}
              </div>
            </SectionCard>
          </div>

          <SectionCard title={t("workLog.logsTitle")}>
            {visible.length ? (
              <div className="space-y-2">
                {visible.map(({ log, entries }) => (
                  <LogArticle
                    key={log.id}
                    log={log}
                    entries={entries}
                    day={attendance[`${log.employeeId}_${log.date}`]}
                    fromTasks={isBeforeClockStart(log.date, clockStartFor(clockStarts, log.employeeId))}
                    name={nameOf(log.employeeId)}
                    showGap={!target}
                    open={expanded[log.id] ?? false}
                    onToggle={() => setExpanded((current) => ({ ...current, [log.id]: !(current[log.id] ?? false) }))}
                    onHistory={() => setHistoryLog(log)}
                    place={placeLabel}
                  />
                ))}
              </div>
            ) : <EmptyState icon={NotebookPen} title={t("workLog.noLogs")} />}
          </SectionCard>
        </>
      )}

      {openEmployee ? (
        <Modal title={`${t("workLog.team.fullLog")} · ${nameOf(openEmployee)}`} onClose={() => setOpenEmployee(null)}>
          <p className="mb-3 text-xs text-slate-500">{formatDateDisplay(from)}{from !== to ? ` – ${formatDateDisplay(to)}` : ""}</p>
          <div className="space-y-2" data-testid="team-employee-log">
            {visible.filter((item) => item.log.employeeId === openEmployee).length ? visible
              .filter((item) => item.log.employeeId === openEmployee)
              .map(({ log, entries }) => (
                <LogArticle
                  key={log.id}
                  log={log}
                  entries={entries}
                  day={attendance[`${log.employeeId}_${log.date}`]}
                  fromTasks={isBeforeClockStart(log.date, clockStartFor(clockStarts, log.employeeId))}
                  name={formatDateDisplay(log.date)}
                  showGap={!target}
                  open
                  onHistory={() => setHistoryLog(log)}
                  place={placeLabel}
                />
              )) : <p className="py-4 text-center text-sm text-slate-500">{t("workLog.team.noLogForEmployee")}</p>}
          </div>
        </Modal>
      ) : null}

      {historyLog && businessId ? (
        <WorkLogHistoryModal
          businessId={businessId}
          logId={historyLog.id}
          title={`${t("workLog.historyTitle")} · ${nameOf(historyLog.employeeId)} · ${formatDateDisplay(historyLog.date)}`}
          nameOf={(id) => (id ? nameOf(id) : "—")}
          onClose={() => setHistoryLog(null)}
        />
      ) : null}
    </div>
  );
}

/** One employee-day: header with totals, and the rows when open. */
function LogArticle({
  log,
  entries,
  day,
  fromTasks,
  name,
  showGap,
  open,
  onToggle,
  onHistory,
  place,
}: {
  log: WorkLog;
  entries: WorkLogEntry[];
  day: DayAttendance | undefined;
  /** Before the attendance clock start: a day without a shift counts "by the tasks". */
  fromTasks: boolean;
  name: string;
  showGap: boolean;
  open: boolean;
  onToggle?: () => void;
  onHistory: () => void;
  place: (day: Pick<DayAttendance, "workplace" | "workplaceClientName">) => string;
}) {
  const { t, locale } = useI18n();
  const minutes = entries.reduce((sum, entry) => sum + entryMinutes(entry), 0);
  const gap = attendanceGap(minutes, day?.minutes ?? 0);
  const where = day ? place(day) : "";
  return (
    <article className="rounded-xl border border-[var(--line)]">
      <button
        type="button"
        onClick={onToggle}
        disabled={!onToggle}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-start text-sm disabled:cursor-default"
        aria-expanded={open}
      >
        {onToggle ? <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} /> : null}
        <span className="font-semibold text-slate-900">{name}</span>
        {onToggle ? <span className="text-slate-500">{formatDateDisplay(log.date)}</span> : null}
        <StatusPill status={log.status} />
        {minutes > 0 && !day?.minutes && !day?.open ? (
          fromTasks ? <FromTasksTag /> : (
            <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{t("hoursReport.noClockIn")}</span>
          )
        ) : null}
        {where ? <span className="inline-flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" /> {where}</span> : null}
        {log.editedAfterFinishAt ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700">
            <History className="h-3 w-3" /> {t("workLog.updatedAt", { time: formatStamp(log.editedAfterFinishAt, locale) })}
          </span>
        ) : null}
        <span className="ms-auto flex items-center gap-3 text-xs text-slate-600">
          <span>{t("workLog.reported")}: <b className="tabular-nums">{formatHoursMinutes(minutes)}</b></span>
          <span>{t("workLog.attendance")}: <b className="tabular-nums">{day ? formatHoursMinutes(day.minutes) : "—"}</b></span>
          {showGap && day ? (
            <span>
              {t("workLog.gap")}: <b><GapValue gap={gap.gap} flagged={gap.flagged} /></b>
            </span>
          ) : null}
        </span>
      </button>
      {open ? (
        <div className="border-t border-slate-100 px-3 py-2">
          {entries.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-1.5 text-start">{t("workLog.target")}</th>
                    <th className="py-1.5 text-start">{t("workLog.task")}</th>
                    <th className="py-1.5 text-start">{t("workLog.description")}</th>
                    <th className="py-1.5 text-start">{t("workLog.activityType")}</th>
                    <th className="py-1.5 text-start">{t("workLog.time")}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 pe-3">{entryTargetLabel(entry) || "—"}</td>
                      <td className="py-1.5 pe-3">{entry.taskTitle || "—"}</td>
                      <td className="py-1.5 pe-3 whitespace-pre-wrap">{entry.description || "—"}</td>
                      <td className="py-1.5 pe-3">{entry.activityType ? t(`workLog.activity.${entry.activityType}` as MessageKey) : "—"}</td>
                      <td className="py-1.5 tabular-nums">
                        {formatHoursMinutes(entryMinutes(entry))}
                        {entry.startTime && entry.endTime ? <span className="block text-xs text-slate-500">{entry.startTime}–{entry.endTime}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="py-2 text-sm text-slate-500">{t("workLog.emptyDay")}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {log.status === "AUTO_SAVED" ? t("workLog.autoSavedNote") : log.status === "DRAFT" ? t("workLog.draftNote") : ""}
            </span>
            {log.historyCount > 0 ? (
              <GhostButton onClick={onHistory}>
                <History className="h-4 w-4" /> {t("workLog.showChanges")}
              </GhostButton>
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}

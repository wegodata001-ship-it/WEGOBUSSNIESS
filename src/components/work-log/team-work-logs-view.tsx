"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, CloudOff, Download, FolderKanban, History, NotebookPen, RefreshCw, Users } from "lucide-react";
import { GhostButton, PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiCard } from "@/components/ui/kpi-card";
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
import { attendanceGap, entryMinutes, entryTargetLabel, toCsv, totalsByTarget } from "@/lib/work-log/rules";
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
  const { t, locale } = useI18n();
  const { business } = useBusinessContext();
  const businessId = business?.id ?? null;
  const today = todayInTimeZone(business?.timezone);

  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState("");
  const [target, setTarget] = useState("");
  const [logs, setLogs] = useState<WorkLog[]>([]);
  const [attendance, setAttendance] = useState<Record<string, DayAttendance>>({});
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [clients, setClients] = useState<PickerClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [historyLog, setHistoryLog] = useState<WorkLog | null>(null);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    const result = await fetchTeamLogs(businessId, from, to);
    if (result.ok) {
      setLogs(result.logs);
      setAttendance(result.attendance);
      setError("");
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [businessId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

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
  const totalMinutes = allEntries.reduce((sum, entry) => sum + entryMinutes(entry), 0);
  const byTarget = useMemo(() => totalsByTarget(allEntries), [allEntries]);
  const byEmployee = useMemo(() => {
    const map = new Map<string, { employeeId: string; reported: number; attendance: number; days: number }>();
    for (const { log, entries } of visible) {
      const row = map.get(log.employeeId) ?? { employeeId: log.employeeId, reported: 0, attendance: 0, days: 0 };
      row.reported += entries.reduce((sum, entry) => sum + entryMinutes(entry), 0);
      row.attendance += attendance[`${log.employeeId}_${log.date}`]?.minutes ?? 0;
      row.days += 1;
      map.set(log.employeeId, row);
    }
    return [...map.values()].sort((left, right) => right.reported - left.reported);
  }, [attendance, visible]);
  const drafts = visible.filter((item) => item.log.status === "DRAFT").length;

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
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard label={t("workLog.reported")} value={formatHoursMinutes(totalMinutes)} icon={NotebookPen} />
            <KpiCard label={t("workLog.logsCount")} value={visible.length} icon={Users} tone="info" />
            <KpiCard label={t("workLog.draftsCount")} value={drafts} icon={FolderKanban} tone={drafts ? "warn" : "success"} />
          </div>

          {visible.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title={t("workLog.byProject")}>
                <ul className="divide-y divide-slate-100 text-sm">
                  {byTarget.map((item) => (
                    <li key={item.key} className="flex items-center justify-between gap-3 py-2">
                      <span className="truncate">{item.label}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{formatHoursMinutes(item.minutes)}</span>
                    </li>
                  ))}
                </ul>
              </SectionCard>
              <SectionCard title={t("workLog.byEmployee")}>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="text-xs text-slate-500">
                      <tr>
                        <th className="py-2 text-start">{t("common.employee")}</th>
                        <th className="py-2 text-start">{t("workLog.reported")}</th>
                        <th className="py-2 text-start">{t("workLog.attendance")}</th>
                        <th className="py-2 text-start">{t("workLog.gap")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byEmployee.map((row) => {
                        const gap = attendanceGap(row.reported, row.attendance);
                        return (
                          <tr key={row.employeeId} className="border-t border-slate-100">
                            <td className="py-2">{nameOf(row.employeeId)}</td>
                            <td className="py-2 tabular-nums">{formatHoursMinutes(row.reported)}</td>
                            <td className="py-2 tabular-nums">{formatHoursMinutes(row.attendance)}</td>
                            <td className="py-2 font-semibold">
                              {target ? "—" : <GapValue gap={gap.gap} flagged={gap.flagged} />}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </div>
          ) : null}

          <SectionCard title={t("workLog.logsTitle")}>
            {visible.length ? (
              <div className="space-y-2">
                {visible.map(({ log, entries }) => {
                  const minutes = entries.reduce((sum, entry) => sum + entryMinutes(entry), 0);
                  const day = attendance[`${log.employeeId}_${log.date}`];
                  const gap = attendanceGap(minutes, day?.minutes ?? 0);
                  const open = expanded[log.id] ?? false;
                  return (
                    <article key={log.id} className="rounded-xl border border-[var(--line)]">
                      <button
                        type="button"
                        onClick={() => setExpanded((current) => ({ ...current, [log.id]: !open }))}
                        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-start text-sm"
                        aria-expanded={open}
                      >
                        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
                        <span className="font-semibold text-slate-900">{nameOf(log.employeeId)}</span>
                        <span className="text-slate-500">{formatDateDisplay(log.date)}</span>
                        <StatusPill status={log.status} />
                        {log.editedAfterFinishAt ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700">
                            <History className="h-3 w-3" /> {t("workLog.updatedAt", { time: formatStamp(log.editedAfterFinishAt, locale) })}
                          </span>
                        ) : null}
                        <span className="ms-auto flex items-center gap-3 text-xs text-slate-600">
                          <span>{t("workLog.reported")}: <b className="tabular-nums">{formatHoursMinutes(minutes)}</b></span>
                          <span>{t("workLog.attendance")}: <b className="tabular-nums">{day ? formatHoursMinutes(day.minutes) : "—"}</b></span>
                          {!target && day ? (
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
                                      <td className="py-1.5 pe-3">{entryTargetLabel(entry)}</td>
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
                              <GhostButton onClick={() => setHistoryLog(log)}>
                                <History className="h-4 w-4" /> {t("workLog.showChanges")}
                              </GhostButton>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            ) : <EmptyState icon={NotebookPen} title={t("workLog.noLogs")} />}
          </SectionCard>
        </>
      )}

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

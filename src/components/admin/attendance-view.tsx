"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AttendanceCard } from "@/components/admin/attendance-card";
import { AttendanceGapReport } from "@/components/admin/attendance-gap-report";
import { AttendanceRequestsPanel } from "@/components/attendance/attendance-requests-panel";
import { fetchAttendanceRequests } from "@/lib/attendance/requests-client";
import { isManualShift } from "@/lib/attendance/manual-request";
import { previousMonthRange, rangeSummary } from "@/lib/attendance/range-summary";
import { AttendanceRangeSummary } from "@/components/attendance/attendance-range-summary";
import { fetchOwnLogs, fetchTeamLogs } from "@/lib/work-log/client";
import type { WorkLogEntry } from "@/types/work-log";
import type { TaskSlot } from "@/lib/attendance/task-days";
import { MapLink, WorkplaceBadge } from "@/components/admin/workplace-badge";
import { Field, GhostButton, Modal, PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { DateRangeField } from "@/components/ui/date-fields";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { postAttendance } from "@/lib/admin/api";
import {
  attendanceSessions,
  attendanceStatusLabel,
  formatDurationForExport,
  formatDurationWords,
  sessionMinutes,
} from "@/lib/admin/attendance";
import { employeeName, useBusinessCatalog } from "@/lib/admin/catalog";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { Spinner } from "@/components/ui/spinner";
import type { WorkSession } from "@/types/work-hours";
import { useWindowDraft } from "@/components/ui/use-window-draft";

function csvEscape(value: string) {
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

export function AttendanceView() {
  const { t, locale } = useI18n();
  const { business, membership, can, isSuperAdmin } = useBusinessContext();
  const searchParams = useSearchParams();
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const today = todayInTimeZone(business?.timezone);
  const weekFrom = shiftDateOnly(today, -6);
  const monthFrom = `${today.slice(0, 7)}-01`;
  const canManage = can("workHours.manage") || membership?.role === "BUSINESS_OWNER";
  const viewAll = can("workHours.viewAll") || canManage;
  // Completion requests: owners, managers and whoever manages work hours.
  const canReview = isSuperAdmin || canManage || membership?.role === "MANAGER";
  const myEmployeeId = membership?.employeeId ?? null;
  // Opens on "this month" (1st → today); the cards and the table follow the same range.
  const [from, setFrom] = useState(monthFrom);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState(viewAll ? "" : myEmployeeId ?? "");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<WorkSession | null>(null);
  const [reason, setReason] = useState("");
  const [clockIn, setClockIn] = useState("");
  const [clockOut, setClockOut] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"sheet" | "gaps" | "requests">(() => (searchParams.get("tab") === "requests" ? "requests" : "sheet"));
  const [pendingCount, setPendingCount] = useState(0);
  /** Work-log days in the chosen range — for "days with a log but no clock-in" (null = not available). */
  const [loadedLogs, setLoadedLogs] = useState<{ key: string; logs: Array<{ employeeId: string; date: string; entries: WorkLogEntry[] }>; taskSlots: TaskSlot[] } | null>(null);
  const rangeKey = `${from}|${to}`;
  // Only logs of the range on screen count (never the previous range's while the new one loads).
  const rangeLogs = loadedLogs?.key === rangeKey ? loadedLogs.logs : null;
  const rangeTaskSlots = loadedLogs?.key === rangeKey ? loadedLogs.taskSlots : [];
  const onPendingCount = useCallback((count: number) => setPendingCount(count), []);
  const businessIdForCount = business?.id ?? null;
  useEffect(() => {
    if (!canReview || !businessIdForCount) return;
    let alive = true;
    void fetchAttendanceRequests(businessIdForCount, "all").then((result) => {
      if (alive && result.ok) setPendingCount(result.pendingCount);
    });
    return () => {
      alive = false;
    };
  }, [businessIdForCount, canReview]);
  useEffect(() => {
    if (!businessIdForCount || !from || !to || to < from) return;
    let alive = true;
    const load = viewAll ? fetchTeamLogs(businessIdForCount, from, to) : fetchOwnLogs(businessIdForCount, from, to);
    void load.then((result) => {
      if (!alive) return;
      setLoadedLogs(result.ok
        ? { key: `${from}|${to}`, logs: result.logs.map((log) => ({ employeeId: log.employeeId, date: log.date, entries: log.entries })), taskSlots: result.taskSlots }
        : null);
    });
    return () => {
      alive = false;
    };
  }, [businessIdForCount, from, to, viewAll]);
  const tabs = [
    "sheet" as const,
    ...(viewAll ? ["gaps" as const] : []),
    ...(canReview ? ["requests" as const] : []),
  ];
  const editWin = useWindowDraft({
    form: "attendanceEdit",
    recordId: edit?.id,
    enabled: Boolean(edit),
    value: { clockIn, clockOut, note, reason },
    baseline: { clockIn: edit?.startTime ?? "", clockOut: edit?.endTime ?? "", note: edit?.note ?? "", reason: "" },
    onRestore: (draft) => {
      setClockIn(draft.clockIn);
      setClockOut(draft.clockOut);
      setNote(draft.note);
      setReason(draft.reason);
    },
    onClose: () => setEdit(null),
  });

  const records = useMemo(() => {
    return attendanceSessions(data.sessions).filter((session) => {
      if (session.date < from || session.date > to) return false;
      if (!viewAll && session.employeeId !== myEmployeeId) return false;
      if (employeeId && session.employeeId !== employeeId) return false;
      if (status && session.status !== status) return false;
      const employee = data.employees.find((item) => item.id === session.employeeId);
      if (search && !employee?.displayName.toLowerCase().includes(search.trim().toLowerCase())) return false;
      return true;
    });
  }, [data.employees, data.sessions, employeeId, from, myEmployeeId, search, status, to, viewAll]);

  if (loading) return <Spinner label={t("common.loading")} />;
  if (!business?.id) return null;
  const businessId = business.id;

  const todaySessions = attendanceSessions(data.sessions).filter((item) => {
    if (item.date !== today) return false;
    if (!viewAll && item.employeeId !== myEmployeeId) return false;
    return true;
  });
  const present = todaySessions.filter((item) => item.status === "OPEN").length;
  const finished = todaySessions.filter((item) => item.status === "CLOSED").length;
  const clockedIds = new Set(todaySessions.map((item) => item.employeeId));
  const notIn = viewAll
    ? data.employees.filter((item) => item.status === "ACTIVE" && !clockedIds.has(item.id)).length
    : (myEmployeeId && !clockedIds.has(myEmployeeId) ? 1 : 0);
  const minutesToday = todaySessions.reduce((sum, item) => sum + sessionMinutes(item), 0);
  const wordsLocale = locale === "ar" ? "ar" : "he";
  const formatMinutes = (minutes: number) => formatDurationWords(minutes, wordsLocale);

  const selectedEmployee = employeeId || (!viewAll ? myEmployeeId : "");
  // The cards follow the chosen range: one employee, or the whole team (viewAll, none chosen).
  const summaryScope = selectedEmployee ? "employee" : viewAll ? "team" : null;
  const summary = summaryScope
    ? rangeSummary({
      sessions: viewAll ? data.sessions : data.sessions.filter((item) => item.employeeId === myEmployeeId),
      logs: rangeLogs ?? [],
      taskSlots: rangeTaskSlots,
      from,
      to,
      employeeId: selectedEmployee || undefined,
    })
    : null;
  const hoursReportHref = `/work-hours?${new URLSearchParams({ from, to, ...(viewAll && selectedEmployee ? { employee: selectedEmployee } : {}) })}`;

  function applyQuick(kind: "today" | "week" | "month" | "prevMonth") {
    if (kind === "prevMonth") {
      const range = previousMonthRange(today);
      setFrom(range.from);
      setTo(range.to);
      return;
    }
    if (kind === "today") {
      setFrom(today);
      setTo(today);
      return;
    }
    if (kind === "week") {
      setFrom(weekFrom);
      setTo(today);
      return;
    }
    setFrom(monthFrom);
    setTo(today);
  }

  function exportCsv() {
    const header = [t("attendance.employee"), t("attendance.date"), t("attendance.in"), t("attendance.out"), t("attendance.total"), t("attendance.status"), t("attendance.note")];
    const lines = [header];
    const groups = new Map<string, WorkSession[]>();
    for (const row of records) {
      const list = groups.get(row.employeeId) ?? [];
      list.push(row);
      groups.set(row.employeeId, list);
    }
    for (const [id, rows] of groups) {
      let total = 0;
      for (const session of rows) {
        const minutes = sessionMinutes(session);
        total += minutes;
        lines.push([
          employeeName(data.employees, session.employeeId),
          session.date,
          session.startTime,
          session.endTime ?? "—",
          formatDurationForExport(minutes, wordsLocale),
          attendanceStatusLabel(session.status, wordsLocale),
          session.note ?? "",
        ]);
      }
      lines.push([employeeName(data.employees, id), "", "", t("attendance.total"), formatDurationForExport(total, wordsLocale), "", ""]);
    }
    const blob = new Blob([`\uFEFF${lines.map((row) => row.map(csvEscape).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "wego-attendance.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function saveEdit() {
    if (!edit || !reason.trim()) return;
    setBusy(true);
    try {
      await postAttendance("correct", {
        businessId,
        sessionId: edit.id,
        date: edit.date,
        clockIn,
        clockOut,
        reason: reason.trim(),
        note,
      });
      editWin.forget();
      setEdit(null);
      setReason("");
      await reload({ silent: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={viewAll ? t("attendance.titleSheet") : t("attendance.titleMine")}
        actions={
          viewAll && tab === "sheet" ? (
            <>
              <PrimaryButton onClick={exportCsv}>{t("attendance.exportExcel")}</PrimaryButton>
              <PrimaryButton onClick={() => window.print()}>{t("attendance.exportPdf")}</PrimaryButton>
            </>
          ) : null
        }
      />

      {tabs.length > 1 ? (
        <div className="flex gap-1 rounded-2xl border border-slate-200 bg-white p-1" role="tablist">
          {tabs.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              data-testid={`attendance-tab-${key}`}
              onClick={() => setTab(key)}
              className={`flex-1 rounded-xl px-3 py-2 text-sm font-medium transition ${
                tab === key ? "bg-[var(--brand-primary)] text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {t(key === "sheet" ? "attendance.tab.sheet" : key === "gaps" ? "attendance.tab.gaps" : "attReq.tab")}
              {key === "requests" && pendingCount ? (
                <span className={`ms-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${tab === key ? "bg-white/25 text-white" : "bg-amber-100 text-amber-800"}`} data-testid="attendance-requests-count">
                  {pendingCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {canReview && tab === "requests" ? (
        <AttendanceRequestsPanel
          businessId={businessId}
          employees={data.employees}
          onApproved={() => void reload({ silent: true })}
          onPendingCount={onPendingCount}
        />
      ) : viewAll && tab === "gaps" ? (
        <AttendanceGapReport businessId={businessId} today={today} employees={data.employees} sessions={data.sessions} />
      ) : (
      <>
      <AttendanceCard
        businessId={business.id}
        employeeId={myEmployeeId}
        sessions={data.sessions}
        onChanged={() => reload({ silent: true })}
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Summary label={t("attendance.presentNow")} value={present} />
        <Summary label={t("attendance.notInToday")} value={notIn} />
        <Summary label={t("attendance.finishedToday")} value={finished} />
        <Summary label={t("attendance.hoursToday")} value={formatMinutes(minutesToday)} />
      </div>

      <AttendanceRangeSummary
        today={today}
        from={from}
        to={to}
        onRange={(range) => {
          setFrom(range.from);
          setTo(range.to);
        }}
        onQuick={applyQuick}
        summary={summary}
        scope={summaryScope}
        employeeLabel={selectedEmployee ? employeeName(data.employees, selectedEmployee) : ""}
        logsLoaded={Boolean(rangeLogs)}
        hoursReportHref={hoursReportHref}
        formatMinutes={formatMinutes}
      />

      <FilterBar
        testId="attendance-filters"
        activeCount={[from !== monthFrom || to !== today, viewAll && employeeId, status, search].filter(Boolean).length}
        onClear={() => {
          setFrom(monthFrom);
          setTo(today);
          if (viewAll) setEmployeeId("");
          setStatus("");
          setSearch("");
        }}
      >
        <FilterField label={t("filters.dates")}>
          <DateRangeField
            today={today}
            max={today}
            from={from}
            to={to}
            onChange={(range) => {
              setFrom(range.from);
              setTo(range.to);
            }}
          />
        </FilterField>
        {viewAll ? (
          <FilterField label={t("attendance.employee")}>
            <select className={inputClass} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
              <option value="">{t("common.all")}</option>
              {data.employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          </FilterField>
        ) : null}
        <FilterField label={t("attendance.status")}>
          <select className={inputClass} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t("common.all")}</option>
            <option value="OPEN">{t("attendance.working")}</option>
            <option value="CLOSED">{t("attendance.completed")}</option>
          </select>
        </FilterField>
        {viewAll ? (
          <FilterField label={t("filters.search")}>
            <input className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("attendance.search")} />
          </FilterField>
        ) : null}
      </FilterBar>

      <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white md:block">
        <table className="min-w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start">{t("attendance.employee")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.date")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.in")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.out")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.total")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.status")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.workplace.label")}</th>
              <th className="px-3 py-2 text-start">{t("attendance.note")}</th>
              {canManage ? <th className="px-3 py-2" /> : null}
            </tr>
          </thead>
          <tbody>
            {records.map((session) => (
              <tr key={session.id} className="border-t border-slate-100">
                <td className="px-3 py-2">{employeeName(data.employees, session.employeeId)}</td>
                <td className="px-3 py-2">{session.date}</td>
                <td className="px-3 py-2 tabular-nums">{session.startTime}</td>
                <td className="px-3 py-2 tabular-nums">{session.endTime ?? "—"}</td>
                <td className="px-3 py-2">{formatMinutes(sessionMinutes(session))}</td>
                <td className="px-3 py-2">
                  {attendanceStatusLabel(session.status, wordsLocale)}
                  {isManualShift(session) ? <ManualTag /> : null}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <WorkplaceBadge workplace={session.workplace} clientName={session.workplaceClientName} />
                    <MapLink geo={session.geo} />
                  </div>
                </td>
                <td className="px-3 py-2">{session.note ?? "—"}</td>
                {canManage ? (
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      className="text-xs font-medium text-[var(--brand-primary)]"
                      onClick={() => {
                        setEdit(session);
                        setClockIn(session.startTime);
                        setClockOut(session.endTime ?? "");
                        setNote(session.note ?? "");
                        setReason("");
                      }}
                    >
                      {t("attendance.edit")}
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:hidden">
        {records.map((session) => (
          <button
            key={session.id}
            type="button"
            disabled={!canManage}
            onClick={() => {
              if (!canManage) return;
              setEdit(session);
              setClockIn(session.startTime);
              setClockOut(session.endTime ?? "");
              setNote(session.note ?? "");
              setReason("");
            }}
            className="rounded-2xl border border-[#E2E8F0] bg-white p-4 text-start"
          >
            <p className="font-semibold text-[#0F172A]">{employeeName(data.employees, session.employeeId)}</p>
            <p className="text-xs text-[#64748B]">{session.date}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-[#64748B]">{t("attendance.in")}</p>
                <p className="font-medium tabular-nums">{session.startTime}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">{t("attendance.out")}</p>
                <p className="font-medium tabular-nums">{session.endTime ?? "—"}</p>
              </div>
            </div>
            {session.workplace ? (
              <div className="mt-3"><WorkplaceBadge workplace={session.workplace} clientName={session.workplaceClientName} /></div>
            ) : null}
            <p className="mt-3 text-sm">{t("attendance.total")}: {formatDurationWords(sessionMinutes(session), wordsLocale)}</p>
            <p className="mt-1 text-xs text-emerald-700">
              {session.status === "CLOSED" ? `✓ ${t("attendance.completed")}` : t("attendance.working")}
              {isManualShift(session) ? <ManualTag /> : null}
            </p>
          </button>
        ))}
      </div>

      </>
      )}

      {edit ? (
        <Modal title={t("attendance.edit")} onClose={editWin.requestClose}>
          <div className="grid gap-3">
            {editWin.notice}
            <Field label={t("attendance.in")}>
              <input className={inputClass} dir="ltr" value={clockIn} onChange={(event) => setClockIn(event.target.value)} />
            </Field>
            <Field label={t("attendance.out")}>
              <input className={inputClass} dir="ltr" value={clockOut} onChange={(event) => setClockOut(event.target.value)} />
            </Field>
            <Field label={t("attendance.note")}>
              <input className={inputClass} value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <Field label={t("attendance.reason")}>
              <input className={inputClass} value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {editWin.unsavedLabel ? <div className="me-auto">{editWin.unsavedLabel}</div> : null}
            <GhostButton onClick={editWin.requestClose}>{t("attendance.cancel")}</GhostButton>
            <PrimaryButton disabled={busy || !reason.trim()} onClick={() => void saveEdit()}>
              {t("attendance.save")}
            </PrimaryButton>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** "Completed manually": the shift came from an approved completion request. */
function ManualTag() {
  const { t } = useI18n();
  return (
    <span className="ms-1.5 inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
      {t("hoursReport.manual")}
    </span>
  );
}

function Summary({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3">
      <p className="text-xs text-[#64748B]">{label}</p>
      <p className="mt-1 text-xl font-semibold text-[#0F172A]">{value}</p>
    </div>
  );
}

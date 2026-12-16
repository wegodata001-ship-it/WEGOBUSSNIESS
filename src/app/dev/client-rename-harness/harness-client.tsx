"use client";

import { useState } from "react";
import { AttendanceRangeSummary, type QuickRange } from "@/components/attendance/attendance-range-summary";
import { ClientRenameDialog } from "@/components/clients/client-rename-dialog";
import { useI18n } from "@/components/providers/i18n-provider";
import { formatDurationWords } from "@/lib/admin/attendance";
import { monthRange, previousMonthRange, rangeSummary } from "@/lib/attendance/range-summary";
import { emptyEntry } from "@/lib/work-log/rules";
import type { WorkSession } from "@/types/work-hours";

/**
 * "Rename a client everywhere" window and the attendance range cards, without Firebase.
 * The rename calls go to /api/business/work-catalog, which the UI test answers itself. Nothing is saved.
 */
const TODAY = "2026-12-16";
const base: WorkSession = {
  id: "s", businessId: "harness", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-11-03",
  startTime: "08:00", endTime: "16:00", startedAt: null, endedAt: null, durationMinutes: 480, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const SESSIONS: WorkSession[] = [
  { ...base, id: "a" },
  { ...base, id: "b", date: "2026-11-04", durationMinutes: 420 },
  { ...base, id: "m", date: "2026-11-05", durationMinutes: 300, source: "MANUAL_REQUEST", requestId: "r1" },
  { ...base, id: "d", date: "2026-12-14", durationMinutes: 450 },
  { ...base, id: "o", employeeId: "e2", date: "2026-11-03", durationMinutes: 360 },
];
const LOGS = [
  { employeeId: "e1", date: "2026-11-12", entries: [{ ...emptyEntry("r1aaa"), clientName: "לקוח", description: "x", minutes: 90 }] },
];

export function ClientRenameHarnessClient() {
  const { locale } = useI18n();
  const [range, setRange] = useState(() => monthRange(TODAY.slice(0, 7), TODAY));
  const [team, setTeam] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("אקמה");
  const summary = rangeSummary({ sessions: SESSIONS, logs: LOGS, from: range.from, to: range.to, employeeId: team ? undefined : "e1" });

  function quick(kind: QuickRange) {
    if (kind === "prevMonth") setRange(previousMonthRange(TODAY));
    else if (kind === "today") setRange({ from: TODAY, to: TODAY });
    else setRange(monthRange(TODAY.slice(0, 7), TODAY));
  }

  return (
    <main className="min-h-screen space-y-4 bg-[var(--bg,#F8FAFC)] p-3 md:p-8" data-testid="client-rename-harness">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold" data-testid="harness-client-name">{name}</span>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" data-testid="harness-open-rename" onClick={() => setRenaming(true)}>rename</button>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" data-testid="harness-toggle-team" onClick={() => setTeam((value) => !value)}>team</button>
      </div>
      <AttendanceRangeSummary
        today={TODAY}
        from={range.from}
        to={range.to}
        onRange={setRange}
        onQuick={quick}
        summary={summary}
        scope={team ? "team" : "employee"}
        employeeLabel="דנה"
        logsLoaded
        hoursReportHref={`/work-hours?from=${range.from}&to=${range.to}`}
        formatMinutes={(minutes) => formatDurationWords(minutes, locale === "ar" ? "ar" : "he")}
      />
      {renaming ? (
        <ClientRenameDialog
          businessId="harness"
          client={{ id: "c1", name }}
          onClose={() => setRenaming(false)}
          onRenamed={setName}
        />
      ) : null}
    </main>
  );
}

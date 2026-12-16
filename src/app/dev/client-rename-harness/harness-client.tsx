"use client";

import { useState } from "react";
import { AttendanceRangeSummary, type QuickRange } from "@/components/attendance/attendance-range-summary";
import { AttendanceRequestsPanel } from "@/components/attendance/attendance-requests-panel";
import { BulkCompletionModal } from "@/components/attendance/bulk-completion-modal";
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
const BULK_DAYS = [
  {
    date: "2026-12-08",
    taskSlots: [
      { employeeId: "e1", date: "2026-12-08", taskId: "t1", title: "סידור יומי – הנהלת חשבונות ללקוח עם שם ארוך מאוד", projectId: null, startTime: "07:30", endTime: "09:00", minutes: 90 },
      { employeeId: "e1", date: "2026-12-08", taskId: "t2", title: "פגישת לקוח", projectId: null, startTime: "11:00", endTime: "13:15", minutes: 135 },
    ],
    entries: [],
  },
  {
    date: "2026-12-09",
    taskSlots: [{ employeeId: "e1", date: "2026-12-09", taskId: "t3", title: "דוח חודשי", projectId: null, startTime: "08:00", endTime: "10:00", minutes: 120 }],
    entries: [{ startTime: "15:00", endTime: "16:30" }],
  },
];
const EMPLOYEES = [
  { id: "e1", displayName: "דנה" },
  { id: "e2", displayName: "יוסי" },
] as unknown as Parameters<typeof AttendanceRequestsPanel>[0]["employees"];
const LOGS = [
  { employeeId: "e1", date: "2026-11-12", entries: [{ ...emptyEntry("r1aaa"), clientName: "לקוח", description: "x", minutes: 90 }] },
];

export function ClientRenameHarnessClient() {
  const { locale } = useI18n();
  const [range, setRange] = useState(() => monthRange(TODAY.slice(0, 7), TODAY));
  const [team, setTeam] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("אקמה");
  const [bulk, setBulk] = useState(false);
  const [panel, setPanel] = useState(false);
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
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" data-testid="harness-open-bulk" onClick={() => setBulk(true)}>bulk</button>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" data-testid="harness-open-panel" onClick={() => setPanel(true)}>panel</button>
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
      {panel ? <AttendanceRequestsPanel businessId="harness" employees={EMPLOYEES} onApproved={() => undefined} /> : null}
      {bulk ? <BulkCompletionModal businessId="harness" days={BULK_DAYS} onClose={() => setBulk(false)} onSent={() => undefined} /> : null}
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

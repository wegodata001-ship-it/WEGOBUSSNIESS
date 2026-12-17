"use client";

import { AttendanceRangeSummary } from "@/components/attendance/attendance-range-summary";
import { AttendanceRequestsPanel } from "@/components/attendance/attendance-requests-panel";
import { ClockStartSettings } from "@/components/attendance/clock-start-settings";
import { FromTasksTag } from "@/components/attendance/from-tasks-tag";
import { useI18n } from "@/components/providers/i18n-provider";
import { formatDurationWords, formatHoursMinutes } from "@/lib/admin/attendance";
import { buildDayRows } from "@/lib/attendance/day-report";
import { rangeSummary } from "@/lib/attendance/range-summary";
import type { TaskSlot } from "@/lib/attendance/task-days";
import type { WorkSession } from "@/types/work-hours";

/**
 * "Work days by the tasks" without Firebase: cards with "of them X by the tasks", day rows with the
 * tag, the clock-start setting and the requests note. The UI test answers the API calls. Nothing is saved.
 */
const TODAY = "2026-12-17";
/** Dana's first shift: her own clock start (no override). */
const STARTS = { override: null, byEmployee: { e1: "2026-12-15" } };
const base: WorkSession = {
  id: "s", businessId: "harness", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-12-15",
  startTime: "08:00", endTime: "16:00", startedAt: null, endedAt: null, durationMinutes: 480, status: "CLOSED", note: null,
  workplace: "OFFICE", workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const SESSIONS: WorkSession[] = [{ ...base, id: "a" }, { ...base, id: "b", date: "2026-12-16", durationMinutes: 420 }];
const slot = (date: string, taskId: string, title: string, startTime: string, endTime: string, minutes: number): TaskSlot =>
  ({ employeeId: "e1", date, taskId, title, projectId: null, startTime, endTime, minutes });
const SLOTS: TaskSlot[] = [
  slot("2026-12-08", "t1", "סידור יומי – הנהלת חשבונות ללקוח עם שם ארוך מאוד", "08:00", "11:00", 180),
  slot("2026-12-08", "t2", "פגישת לקוח", "10:30", "13:00", 150),
  slot("2026-12-09", "t3", "דוח חודשי", "09:00", "12:00", 180),
];
const EMPLOYEES = [{ id: "e1", displayName: "דנה" }] as unknown as Parameters<typeof AttendanceRequestsPanel>[0]["employees"];

export function WorkdaysHarnessClient() {
  const { locale } = useI18n();
  const words = locale === "ar" ? "ar" : "he";
  const input = { sessions: SESSIONS, logs: [], taskSlots: SLOTS, clockStarts: STARTS, from: "2026-12-01", to: TODAY, employeeId: "e1" };
  const summary = rangeSummary(input);
  const rows = buildDayRows(input);
  return (
    <main className="min-h-screen space-y-4 bg-[var(--bg,#F8FAFC)] p-3 md:p-8" data-testid="workdays-harness">
      <AttendanceRangeSummary
        today={TODAY}
        from="2026-12-01"
        to={TODAY}
        onRange={() => undefined}
        onQuick={() => undefined}
        summary={summary}
        scope="employee"
        employeeLabel="דנה"
        logsLoaded
        hoursReportHref="/work-hours"
        formatMinutes={(minutes) => formatDurationWords(minutes, words)}
        clockStart={STARTS.byEmployee.e1}
      />
      <ul className="grid gap-2" data-testid="harness-day-rows">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line)] bg-white p-3 text-sm">
            <span className="font-medium">{row.date}</span>
            <span className="tabular-nums" dir="ltr">{formatHoursMinutes(row.attendanceMinutes)}</span>
            {row.fromTasks ? <FromTasksTag /> : null}
            {row.fromTasks ? <span className="tabular-nums text-slate-500" dir="ltr">{row.taskDayStart}–{row.taskDayEnd}</span> : null}
          </li>
        ))}
      </ul>
      <ClockStartSettings businessId="harness" today={TODAY} />
      <AttendanceRequestsPanel businessId="harness" employees={EMPLOYEES} onApproved={() => undefined} />
    </main>
  );
}

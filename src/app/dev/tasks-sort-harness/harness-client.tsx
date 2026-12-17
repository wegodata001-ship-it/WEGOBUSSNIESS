"use client";

import { useMemo, useState } from "react";
import { inputClass } from "@/components/admin/ui";
import { I18nProvider, useI18n } from "@/components/providers/i18n-provider";
import { DateSortButton, TaskDateRangeFilter } from "@/components/tasks/task-date-range-filter";
import { MonthField } from "@/components/ui/date-fields";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { taskMatchesDateFilters } from "@/lib/admin/task-date-filter";
import { taskTableDateLabel } from "@/lib/tasks/task-schedule";
import { readDateRange, sortTasksByDate, type DateSortDir } from "@/lib/tasks/task-sort-range";
import type { Task } from "@/types/task";

/**
 * The tasks page's sort by date and "מתאריך" / "עד תאריך" filter without Firebase: the same filter
 * bar parts, the same sort and range functions, a table on desktop and cards on phones. Nothing is saved.
 */
const TODAY = "2026-12-17";

function mock(partial: Partial<Task>): Task {
  return {
    id: "t", businessId: "harness", title: "משימה", description: "", status: "TODO", assigneeId: null, collaboratorIds: [],
    assigneeEmployeeIds: [], projectId: null, scheduledDate: null, startDate: null, dueDate: null, startTime: null, endTime: null,
    createdByUserId: "u", ...partial,
  } as Task;
}

const ROWS: Task[] = [
  mock({ id: "no-date", title: "בלי תאריך" }),
  mock({ id: "nov-20", title: "דוח נובמבר", scheduledDate: "2026-11-20", startTime: "10:00" }),
  mock({ id: "dec-01", title: "פתיחת חודש", scheduledDate: "2026-12-01", startTime: "09:00" }),
  mock({ id: "dec-17-late", title: "שיחת סיכום", scheduledDate: TODAY, startTime: "15:00" }),
  mock({ id: "dec-17-early", title: "פגישת בוקר", scheduledDate: TODAY, startTime: "08:00" }),
  mock({ id: "dec-24", title: "הגשת דוח שנתי ללקוח עם שם ארוך מאוד", dueDate: "2026-12-24" }),
  // Weekly on Sunday (from 06/12) → its next day is 20/12.
  mock({ id: "weekly", title: "ישיבת צוות שבועית", scheduledDate: "2026-12-06", startTime: "09:30", repeat: { kind: "WEEKLY", weekdays: [], dates: [], until: null } }),
];

export function TasksSortHarnessClient() {
  return (
    <I18nProvider locale="he" persist={false}>
      <Harness />
    </I18nProvider>
  );
}

function Harness() {
  const { t } = useI18n();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState("");
  const [query, setQuery] = useState("");
  const [dir, setDir] = useState<DateSortDir>("desc");
  const toggle = () => setDir((current) => (current === "desc" ? "asc" : "desc"));
  const rows = useMemo(
    () => sortTasksByDate(ROWS.filter((task) => (!query || task.title.includes(query)) && taskMatchesDateFilters(task, { dateFrom: from, dateTo: to, monthYear: month })), dir, TODAY),
    [dir, from, month, query, to],
  );
  const active = [query, readDateRange(from, to).active, month].filter(Boolean).length;

  return (
    <main className="min-h-screen space-y-4 bg-[var(--bg,#F8FAFC)] p-3 md:p-8" data-testid="tasks-sort-harness">
      <FilterBar testId="tasks-filters" activeCount={active} onClear={() => { setQuery(""); setFrom(""); setTo(""); setMonth(""); }}>
        <FilterField label={t("filters.search")} wide>
          <input className={inputClass} placeholder={t("common.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
        </FilterField>
        <FilterField label={t("work.pickMonthYear")}>
          <MonthField clearable today={TODAY} value={month} onChange={setMonth} testId="tasks-month" />
        </FilterField>
        <TaskDateRangeFilter from={from} to={to} today={TODAY} testId="tasks-range" onChange={(range) => { setFrom(range.from); setTo(range.to); }} />
      </FilterBar>

      <div className="flex justify-end md:hidden">
        <DateSortButton
          dir={dir}
          onToggle={toggle}
          label={dir === "desc" ? t("tasksSort.newest") : t("tasksSort.oldest")}
          testId="tasks-sort-mobile"
          className="h-9 rounded-full bg-white px-3 text-xs font-medium text-slate-600 ring-1 ring-slate-200"
        />
      </div>
      <ul className="grid gap-2 md:hidden" data-testid="harness-cards">
        {rows.map((task) => (
          <li key={task.id} data-row={task.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 text-sm">
            <p className="font-medium">{task.title}</p>
            <bdi dir="ltr" className="tabular-nums text-xs text-slate-500">{taskTableDateLabel(task, TODAY)} {task.startTime ?? ""}</bdi>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
        <table className="w-full text-sm" data-testid="harness-table">
          <thead className="bg-slate-50 text-start text-xs text-slate-500">
            <tr>
              <th className="px-3 py-3 font-medium">{t("work.task")}</th>
              <th className="px-3 py-3 font-medium" aria-sort={dir === "desc" ? "descending" : "ascending"}>
                <DateSortButton dir={dir} onToggle={toggle} label={t("work.dateColumn")} testId="tasks-sort-date" className="font-medium text-slate-600 hover:text-slate-900" />
              </th>
              <th className="px-3 py-3 font-medium">{t("work.time")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((task) => (
              <tr key={task.id} data-row={task.id} className="border-t border-slate-100">
                <td className="px-3 py-3">{task.title}</td>
                <td className="px-3 py-3"><bdi dir="ltr" className="tabular-nums">{taskTableDateLabel(task, TODAY)}</bdi></td>
                <td className="px-3 py-3"><bdi dir="ltr" className="tabular-nums">{task.startTime ?? "—"}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

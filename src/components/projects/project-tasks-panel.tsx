"use client";

import { CheckCircle2, Circle, ClipboardList, Plus } from "lucide-react";
import { StatusBadge } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { ClientTypeTags } from "@/components/tasks/client-picker";
import { isCompletedTaskStatus } from "@/lib/admin/project-progress";
import { labelOf } from "@/lib/admin/labels";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import type { ClientType } from "@/lib/clients/client-types";
import type { Task } from "@/types/task";

function taskDate(task: Task) {
  return task.dueDate || task.scheduledDate || task.startDate || null;
}

function shortDate(date: string | null) {
  if (!date) return "—";
  const [year, month, day] = date.split("-");
  return `${Number(day)}.${Number(month)}.${year.slice(2)}`;
}

/** Open tasks first (earliest date first), then completed ones (latest first). */
export function sortProjectTasks(tasks: Task[]) {
  const open = tasks.filter((task) => !isCompletedTaskStatus(task.status))
    .sort((left, right) => (taskDate(left) ?? "9999").localeCompare(taskDate(right) ?? "9999"));
  const done = tasks.filter((task) => isCompletedTaskStatus(task.status))
    .sort((left, right) => (right.completedDate ?? taskDate(right) ?? "").localeCompare(left.completedDate ?? taskDate(left) ?? ""));
  return { open, done };
}

/**
 * The project's tasks: who does it, status, date and time spent (from the work log).
 * Tasks without a reported row show "—" (not 0).
 */
export function ProjectTasksPanel({
  tasks,
  minutesByTask,
  nameOf,
  clientTypes,
  onNewTask,
}: {
  tasks: Task[];
  /** Null while the hours are loading. */
  minutesByTask: Record<string, number> | null;
  nameOf: (employeeId: string | null) => string;
  clientTypes?: ClientType[];
  onNewTask?: () => void;
}) {
  const { t } = useI18n();
  const { open, done } = sortProjectTasks(tasks);

  const row = (task: Task, isDone: boolean) => {
    const minutes = minutesByTask?.[task.id];
    return (
      <li key={task.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 border-t border-[var(--line)] py-2.5 first:border-0 sm:grid-cols-[auto_minmax(0,1fr)_9rem_8rem_4.5rem_4.5rem]" data-testid="project-task-row">
        {isDone ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> : <Circle className="h-4 w-4 text-[var(--brand-gold-deep)]" aria-hidden />}
        <span className="min-w-0">
          <span className={`block truncate text-sm font-medium ${isDone ? "text-slate-500" : "text-slate-900"}`}>{task.title}</span>
          <span className="block truncate text-xs text-slate-500 sm:hidden">
            {nameOf(task.assigneeId)} · {shortDate(taskDate(task))}
          </span>
        </span>
        <span className="hidden truncate text-sm text-slate-600 sm:block">{nameOf(task.assigneeId)}</span>
        <span className="justify-self-end sm:justify-self-start"><StatusBadge value={task.status} label={labelOf(task.status)} /></span>
        <span className="hidden text-sm tabular-nums text-slate-600 sm:block">{shortDate(taskDate(task))}</span>
        <span className="col-start-2 text-xs tabular-nums text-slate-600 sm:col-start-auto sm:text-end sm:text-sm" dir="ltr" title={t("pc.tasks.timeHint")}>
          <span className="me-1 text-slate-400 sm:hidden">{t("pc.tasks.time")}:</span>
          {minutesByTask === null ? "…" : minutes ? formatHoursMinutes(minutes) : "—"}
        </span>
      </li>
    );
  };

  return (
    <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-[var(--shadow)]" data-testid="project-tasks-panel">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          {t("work.tabTasks")}
          <ClientTypeTags types={clientTypes} />
        </h2>
        {onNewTask ? (
          <button
            type="button"
            onClick={onNewTask}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            data-testid="project-new-task"
          >
            <Plus className="h-4 w-4" /> {t("pc.tasks.new")}
          </button>
        ) : null}
      </div>
      {tasks.length ? (
        <>
          <div className="hidden grid-cols-[auto_minmax(0,1fr)_9rem_8rem_4.5rem_4.5rem] gap-x-3 border-b border-[var(--line)] pb-1.5 text-xs text-slate-500 sm:grid">
            <span className="w-4" />
            <span>{t("pc.tasks.task")}</span>
            <span>{t("pc.tasks.doer")}</span>
            <span>{t("common.status")}</span>
            <span>{t("pc.tasks.date")}</span>
            <span className="text-end">{t("pc.tasks.time")}</span>
          </div>
          {open.length ? (
            <div className="mt-2">
              <p className="text-xs font-semibold text-slate-500">{t("pc.tasks.open", { count: String(open.length) })}</p>
              <ul>{open.map((task) => row(task, false))}</ul>
            </div>
          ) : null}
          {done.length ? (
            <div className="mt-4">
              <p className="text-xs font-semibold text-slate-500">{t("pc.tasks.done", { count: String(done.length) })}</p>
              <ul>{done.map((task) => row(task, true))}</ul>
            </div>
          ) : null}
        </>
      ) : <EmptyState icon={ClipboardList} title={t("projects.noProjectTasks")} />}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useWindowDraft } from "@/components/ui/use-window-draft";
import Link from "next/link";
import { X } from "lucide-react";
import { Field, GhostButton, PrimaryButton, inputClass } from "@/components/admin/ui";
import { progressFromStatus, statusFromProgress } from "@/components/admin/work-task-panel";
import { useI18n } from "@/components/providers/i18n-provider";
import { employeeName, projectName } from "@/lib/admin/catalog";
import { labelOf } from "@/lib/admin/labels";
import { displayTaskStatus, TASK_WRITE_STATUSES, type Task, type TaskWriteStatus } from "@/types/task";
import type { Employee } from "@/types/employee";
import type { Project } from "@/types/department";
import { DateField } from "@/components/ui/date-fields";
import { TaskTimeCell } from "@/components/tasks/task-time";

export function EmployeeTaskSheet({
  task,
  employees,
  projects,
  canWork,
  canEdit = false,
  canDelete = false,
  busy,
  error,
  onClose,
  onFinish,
  onStatus,
  onSaveWork,
  onEdit,
  onDelete,
  businessId,
  day,
  today,
  canEditTimes = false,
  onTimesSaved,
}: {
  task: Task;
  employees: Employee[];
  projects: Project[];
  canWork: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onFinish: () => void;
  onStatus: (status: TaskWriteStatus) => void;
  onSaveWork: (data: { scheduledDate?: string | null; startTime?: string | null; description?: string }) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  businessId?: string | null;
  /** The day the sheet was opened on: a repeating task shows (and edits) that day's hours. */
  day?: string;
  today?: string;
  canEditTimes?: boolean;
  onTimesSaved?: () => void;
}) {
  const { t } = useI18n();
  const project = projects.find((item) => item.id === task.projectId);
  const [scheduledDate, setScheduledDate] = useState(task.scheduledDate || task.startDate || task.dueDate || "");
  const [notes, setNotes] = useState(task.description || "");
  // Date and time save at once; the note waits for "save note", so it is kept as a draft.
  const win = useWindowDraft({
    form: "taskNote",
    recordId: task.id,
    enabled: canWork,
    value: { notes },
    baseline: { notes: task.description || "" },
    onRestore: (draft) => setNotes(draft.notes),
    onClose,
  });

  useEffect(() => {
    setScheduledDate(task.scheduledDate || task.startDate || task.dueDate || "");
    setNotes(task.description || "");
  }, [task]);


  const progress = progressFromStatus(task.status);
  const status = displayTaskStatus(task.status);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-end">
      <div aria-hidden className="absolute inset-0 bg-slate-900/30" data-window-backdrop />
      <aside className="relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl lg:h-full lg:max-h-none lg:max-w-md lg:rounded-none">
        <div className="modal-head flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-xs text-slate-500">{t("work.taskDetails")}</p>
            <h2 className="text-lg font-semibold text-[#0F172A]">{task.title}</h2>
          </div>
          <button type="button" onClick={win.requestClose} className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <p><span className="block text-xs text-slate-500">{t("common.project")}</span>{projectName(projects, task.projectId)}</p>
            <p><span className="block text-xs text-slate-500">{t("common.client")}</span>{project?.clientName?.trim() || "—"}</p>
            <p><span className="block text-xs text-slate-500">{t("common.assignee")}</span>{employeeName(employees, task.assigneeId)}</p>
            <p><span className="block text-xs text-slate-500">{t("common.deadline")}</span>{task.dueDate || "—"}</p>
          </div>

          <Field label={t("work.moveDay")}>
            <DateField
              clearable
              value={scheduledDate}
              disabled={!canWork}
              onChange={(next) => {
                setScheduledDate(next);
                onSaveWork({ scheduledDate: next || null });
              }}
            />
          </Field>
          <Field label={t("work.time")}>
            <div className="text-sm text-slate-700" data-testid="sheet-task-time">
              <TaskTimeCell
                task={task}
                day={day ?? today ?? ""}
                today={today ?? day ?? ""}
                businessId={businessId}
                canEdit={canEditTimes}
                onSaved={() => onTimesSaved?.()}
              />
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("common.status")}>
              <select
                className={inputClass}
                value={status}
                disabled={!canWork}
                onChange={(event) => onStatus(event.target.value as TaskWriteStatus)}
              >
                {TASK_WRITE_STATUSES.filter((item) => item !== "ARCHIVED").map((item) => (
                  <option key={item} value={item}>
                    {labelOf(item)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("common.progress")}>
              <select
                className={inputClass}
                value={progress >= 100 ? 100 : progress >= 25 ? 50 : 0}
                disabled={!canWork}
                onChange={(event) => onStatus(statusFromProgress(Number(event.target.value)))}
              >
                <option value={0}>0%</option>
                <option value={50}>50%</option>
                <option value={100}>100%</option>
              </select>
            </Field>
          </div>
          {win.notice}
          <Field label={t("common.notes")}>
            <textarea className={`${inputClass} h-28 py-2`} value={notes} disabled={!canWork} onChange={(event) => setNotes(event.target.value)} />
          </Field>
          {canWork ? (
            <div className="flex flex-wrap items-center gap-2">
              <GhostButton onClick={() => onSaveWork({ description: notes })}>{t("work.saveNote")}</GhostButton>
              {win.unsavedLabel}
            </div>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>

        <div className="space-y-2 border-t border-slate-100 px-5 py-4">
          {canWork && status !== "DONE" ? (
            <PrimaryButton disabled={busy} onClick={onFinish}>{t("work.markDone")}</PrimaryButton>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {canEdit && onEdit ? (
              <GhostButton disabled={busy} onClick={onEdit}>{t("common.edit")}</GhostButton>
            ) : null}
            {canDelete && onDelete ? (
              <GhostButton disabled={busy} onClick={onDelete}>
                <span className="text-rose-700">{t("common.delete")}</span>
              </GhostButton>
            ) : null}
            <Link href={`/tasks?taskId=${task.id}`} className="inline-flex h-10 items-center rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700">
              {t("work.openFull")}
            </Link>
            <GhostButton onClick={win.requestClose}>{t("common.close")}</GhostButton>
          </div>
        </div>
      </aside>
    </div>
  );
}

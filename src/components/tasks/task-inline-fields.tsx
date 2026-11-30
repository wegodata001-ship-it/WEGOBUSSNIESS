"use client";

import { InlineChoiceBadge } from "@/components/tasks/inline-choice-badge";
import { useI18n } from "@/components/providers/i18n-provider";
import { labelOf } from "@/lib/admin/labels";
import { taskStatusLabel } from "@/lib/admin/task-status-label";
import { workStatusOptions } from "@/lib/admin/task-status-resolve";
import { isOverdue, isTaskWorkDone } from "@/lib/admin/time";
import { isPendingApproval, TASK_PRIORITIES, type Task, type TaskPriority, type TaskStatus } from "@/types/task";
import { logicalStatusFromType, type TaskStatusDefinition } from "@/types/task-status";

export function TaskStatusPicker({
  task,
  today,
  statuses,
  canManage,
  canChange,
  busy,
  onStatus,
  onDecide,
}: {
  task: Task;
  today: string;
  statuses: TaskStatusDefinition[];
  canManage: boolean;
  canChange: boolean;
  busy?: boolean;
  onStatus: (status: TaskStatus, statusId: string) => void;
  onDecide?: (action: "approve" | "reject") => void;
}) {
  const { t, locale } = useI18n();
  const done = isTaskWorkDone(task, statuses);
  const overdue = !done && isOverdue(task, today, statuses);
  const pending = isPendingApproval(task.status);
  const displayLabel = done
    ? `✓ ${taskStatusLabel(task, statuses, locale)}`
    : overdue
      ? labelOf("OVERDUE")
      : taskStatusLabel(task, statuses, locale);
  const displayValue = done ? "COMPLETED" : overdue ? "OVERDUE" : task.status;

  // Non-managers cannot change work status while pending approval.
  if (pending && !canManage) {
    return <InlineChoiceBadge value={task.status} label={labelOf(task.status)} options={[]} disabled onSelect={() => undefined} />;
  }

  if (!canChange) {
    return <InlineChoiceBadge value={displayValue} label={displayLabel} options={[]} disabled onSelect={() => undefined} />;
  }

  // Managers may set work status (e.g. COMPLETED) even while pending approval.
  // Approve/reject remain available as explicit decision actions when provided.
  const options = workStatusOptions(statuses, canManage);
  const decisionOptions = pending && canManage && onDecide
    ? [
      { id: "APPROVE", label: t("work.approve") },
      { id: "REJECT", label: t("work.reject") },
    ]
    : [];
  return (
    <InlineChoiceBadge
      value={task.statusId || task.status}
      toneValue={displayValue}
      label={displayLabel}
      title={t("work.changeStatus")}
      hint={overdue ? `${t("work.statusNow", { status: taskStatusLabel(task, statuses, locale) })} · ${t("work.overdueFlag")}` : undefined}
      options={[
        ...decisionOptions,
        ...options.map((item) => ({ id: item.id, label: locale === "ar" && item.nameAr ? item.nameAr : item.name })),
      ]}
      busy={busy}
      onSelect={(id) => {
        if (id === "APPROVE" || id === "REJECT") {
          onDecide?.(id === "REJECT" ? "reject" : "approve");
          return;
        }
        const def = options.find((item) => item.id === id);
        if (!def) return;
        onStatus(logicalStatusFromType(def.type, def.id), def.id);
      }}
    />
  );
}

export function TaskPriorityPicker({
  task,
  canEdit,
  busy,
  onPriority,
}: {
  task: Task;
  canEdit: boolean;
  busy?: boolean;
  onPriority: (priority: TaskPriority) => void;
}) {
  const { t } = useI18n();
  const value = task.priority === "MEDIUM" ? "NORMAL" : task.priority;
  return (
    <InlineChoiceBadge
      value={value}
      label={labelOf(value)}
      title={t("work.changePriority")}
      options={TASK_PRIORITIES.filter((item) => item !== "MEDIUM").map((id) => ({ id, label: labelOf(id) }))}
      disabled={!canEdit}
      busy={busy}
      onSelect={(id) => onPriority(id as TaskPriority)}
    />
  );
}

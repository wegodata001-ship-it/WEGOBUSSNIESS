import { toTimestamp } from "@/lib/dates/timestamp";
import { isActiveTaskStatus, isArchivedTaskStatus, isDoneTaskStatus, isHiddenFromWorkMetrics, type Task, type TaskStatus } from "@/types/task";
import type { TaskStatusDefinition } from "@/types/task-status";
import { isRepeating, missedOccurrences } from "@/lib/tasks/recurrence";
import { DEFAULT_TIMEZONE } from "@/lib/env";

export { isArchivedTaskStatus, isDoneTaskStatus, isActiveTaskStatus };
import type { WorkSession } from "@/types/work-hours";

export function daysBetween(from: string, to: string) {
  const start = Date.parse(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / 86400000);
}

export function elapsedLabel(startedAt: unknown) {
  const started = toTimestamp(startedAt);
  if (!started) return "—";
  const minutes = Math.max(0, Math.round((Date.now() - started) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}:${String(rest).padStart(2, "0")}` : `${rest} דק׳`;
}

/**
 * Work completion for overdue/display: prefer logical status, then statusId,
 * then catalog type (custom "הושלם" ids with type COMPLETED).
 */
export function isTaskWorkDone(
  task: Pick<Task, "status" | "statusId">,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
) {
  if (isDoneTaskStatus(task.status as TaskStatus)) return true;
  if (task.statusId === "COMPLETED" || task.statusId === "DONE") return true;
  if (task.statusId && statuses?.length) {
    const def = statuses.find((item) => item.id === task.statusId);
    if (def?.type === "COMPLETED") return true;
  }
  return false;
}

function dayAdded(createdAt: Date | null | undefined) {
  const time = toTimestamp(createdAt);
  if (!time) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIMEZONE || "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(time));
  } catch {
    return new Date(time).toISOString().slice(0, 10);
  }
}

/** Past days a repeating task was not marked "בוצע" (each day on its own; see missedOccurrences). */
export function missedTaskDays(
  task: Pick<Task, "repeat" | "occurrenceDone" | "scheduledDate" | "startDate" | "dueDate" | "createdAt">,
  today: string,
) {
  return missedOccurrences({
    repeat: task.repeat,
    firstDay: task.scheduledDate || task.startDate || task.dueDate || null,
    occurrenceDone: task.occurrenceDone,
    today,
    addedOn: dayAdded(task.createdAt),
  });
}

/**
 * Late and still open — never for completed work (even if the due date was missed).
 * A one-time task: past its deadline. A repeating task: a past day of it was not marked "בוצע"
 * (the first day's deadline does not count).
 */
export function isOverdue(
  task: Task,
  today: string,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
) {
  if (isArchivedTaskStatus(task.status) || isHiddenFromWorkMetrics(task.status)) return false;
  if (isTaskWorkDone(task, statuses)) return false;
  if (isRepeating(task.repeat)) return missedTaskDays(task, today).length > 0;
  return Boolean(task.dueDate) && task.dueDate! < today;
}

/** The day a task is late from: its deadline, or a repeating task's oldest missed day. */
export function overdueSince(task: Task, today: string) {
  if (isRepeating(task.repeat)) return missedTaskDays(task, today)[0] ?? null;
  return task.dueDate && task.dueDate < today ? task.dueDate : null;
}

export function isUrgentTask(task: Task, today: string) {
  return task.priority === "URGENT" || task.priority === "HIGH" || isOverdue(task, today);
}

export function actualHoursForTask(sessions: WorkSession[], taskId: string) {
  const minutes = sessions
    .filter((session) => session.taskId === taskId)
    .reduce((sum, session) => sum + (session.durationMinutes ?? 0), 0);
  return Math.round((minutes / 60) * 10) / 10;
}

export function openSessions(sessions: WorkSession[]) {
  return sessions.filter((session) => session.status === "OPEN");
}

export function taskIsActive(task: Task) {
  return isActiveTaskStatus(task.status);
}

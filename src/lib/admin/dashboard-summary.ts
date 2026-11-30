import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import { displayProjectProgress } from "@/lib/admin/project-progress";
import { yearMonthOf } from "@/lib/admin/task-date-filter";
import { isOverdue, isTaskWorkDone } from "@/lib/admin/time";
import { workDate } from "@/lib/admin/work-date";
import { employeeName } from "@/lib/admin/catalog";
import { toTimestamp } from "@/lib/dates/timestamp";
import type { ActivityLog } from "@/types/notification";
import type { Employee } from "@/types/employee";
import type { Meeting } from "@/types/meeting";
import type { Project } from "@/types/department";
import type { Task } from "@/types/task";
import {
  isArchivedTaskStatus,
  isHiddenFromWorkMetrics,
  isPendingApproval,
  type TaskStatus,
} from "@/types/task";
import type { TaskStatusDefinition } from "@/types/task-status";

const NOT_STARTED: TaskStatus[] = ["TODO", "OPEN", "PENDING"];

export type DashboardSummaryCounts = {
  tasksToday: number;
  todo: number;
  inProgress: number;
  overdue: number;
  completedThisMonth: number;
  activeProjects: number;
};

export type DashboardAttentionTask = {
  id: string;
  title: string;
  assigneeName: string;
  dueDate: string | null;
  status: TaskStatus;
};

export type DashboardProjectRow = {
  id: string;
  name: string;
  status: string;
  progress: number;
};

export type DashboardMeetingRow = {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
};

function isoDate(value: Date | null | undefined) {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

/** Exclude soft-deleted, cancelled, archived from operational counts. */
export function isDashboardTaskEligible(
  task: Task,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
) {
  if (isTaskSoftDeleted(task)) return false;
  if (isArchivedTaskStatus(task.status)) return false;
  if (isHiddenFromWorkMetrics(task.status)) return false;
  // Rejected / pending approval stay out of work KPIs.
  void statuses;
  return true;
}

export function taskCompletedDateOnly(
  task: Pick<Task, "completedDate" | "completedAt" | "updatedAt" | "status" | "statusId">,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
) {
  if (!isTaskWorkDone(task, statuses)) return null;
  if (task.completedDate) return task.completedDate;
  return isoDate(task.completedAt) ?? isoDate(task.updatedAt);
}

export function isNotStartedTask(task: Pick<Task, "status">) {
  return NOT_STARTED.includes(task.status);
}

export function isInProgressTask(task: Pick<Task, "status">) {
  return task.status === "IN_PROGRESS";
}

export function isActiveProject(project: Project) {
  return project.isActive !== false && project.status === "ACTIVE";
}

/**
 * Period definitions:
 * - tasksToday: workDate === today (scheduled/start/due), eligible tasks
 * - todo: not started (TODO|OPEN|PENDING), eligible
 * - inProgress: IN_PROGRESS, eligible
 * - overdue: isOverdue (incomplete + past due), eligible
 * - completedThisMonth: work done with completed date in YYYY-MM of today
 * - activeProjects: ACTIVE + isActive
 */
export function buildDashboardSummaryCounts(
  tasks: Task[],
  projects: Project[],
  today: string,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
): DashboardSummaryCounts {
  const month = yearMonthOf(today) ?? today.slice(0, 7);
  const eligible = tasks.filter((task) => isDashboardTaskEligible(task, statuses));

  return {
    tasksToday: eligible.filter((task) => workDate(task) === today).length,
    todo: eligible.filter((task) => isNotStartedTask(task)).length,
    inProgress: eligible.filter((task) => isInProgressTask(task)).length,
    overdue: tasks.filter((task) => !isTaskSoftDeleted(task) && isOverdue(task, today, statuses)).length,
    completedThisMonth: tasks.filter((task) => {
      if (isTaskSoftDeleted(task)) return false;
      const completed = taskCompletedDateOnly(task, statuses);
      return Boolean(completed && yearMonthOf(completed) === month);
    }).length,
    activeProjects: projects.filter(isActiveProject).length,
  };
}

export function buildAttentionTasks(
  tasks: Task[],
  employees: Employee[],
  today: string,
  statuses?: Array<Pick<TaskStatusDefinition, "id" | "type">>,
  limit = 5,
): DashboardAttentionTask[] {
  const scored = tasks
    .filter((task) => !isTaskSoftDeleted(task) && !isArchivedTaskStatus(task.status))
    .map((task) => {
      const overdue = isOverdue(task, today, statuses);
      const dueToday = workDate(task) === today && !isTaskWorkDone(task, statuses);
      const pending = isPendingApproval(task.status);
      let score = 0;
      if (overdue) score += 300;
      if (pending) score += 200;
      if (dueToday) score += 100;
      if (!score) return null;
      return {
        score,
        due: task.dueDate || workDate(task) || "9999-99-99",
        row: {
          id: task.id,
          title: task.title,
          assigneeName: employeeName(employees, task.assigneeId ?? task.assigneeEmployeeId),
          dueDate: task.dueDate ?? workDate(task),
          status: task.status,
        } satisfies DashboardAttentionTask,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((left, right) => right.score - left.score || left.due.localeCompare(right.due));

  return scored.slice(0, limit).map((item) => item.row);
}

export function buildActiveProjectRows(projects: Project[], limit = 5): DashboardProjectRow[] {
  return projects
    .filter(isActiveProject)
    .map((project) => ({
      id: project.id,
      name: project.name,
      status: project.status,
      progress: displayProjectProgress(project),
      updated: toTimestamp(project.updatedAt),
    }))
    .sort((left, right) => right.updated - left.updated || left.name.localeCompare(right.name, "he"))
    .slice(0, limit)
    .map(({ id, name, status, progress }) => ({ id, name, status, progress }));
}

export function buildUpcomingMeetingRows(
  meetings: Meeting[],
  today: string,
  clock: string,
  limit = 5,
): DashboardMeetingRow[] {
  return meetings
    .filter((meeting) => {
      if (meeting.status === "CANCELLED") return false;
      if (meeting.date > today) return true;
      if (meeting.date < today) return false;
      const start = meeting.startTime || "00:00";
      return start >= clock;
    })
    .sort((left, right) => {
      const byDate = left.date.localeCompare(right.date);
      if (byDate) return byDate;
      return (left.startTime || "").localeCompare(right.startTime || "");
    })
    .slice(0, limit)
    .map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      date: meeting.date,
      startTime: meeting.startTime,
    }));
}

export function buildRecentActivityRows(activity: ActivityLog[], limit = 8) {
  return [...activity]
    .sort((left, right) => toTimestamp(right.createdAt) - toTimestamp(left.createdAt))
    .slice(0, limit);
}

export function nowClockInTimeZone(timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

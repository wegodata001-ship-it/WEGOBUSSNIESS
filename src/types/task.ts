import type { OccurrenceMark, TaskRepeat } from "@/lib/tasks/recurrence";
import type { OccurrenceTime } from "@/lib/tasks/task-schedule";
import type { ProjectBaseVatMode } from "@/types/department";
import type { TaskPaymentStatus } from "@/types/payment";

export const TASK_STATUSES = [
  "PENDING_APPROVAL",
  "TODO",
  "OPEN",
  "PENDING",
  "IN_PROGRESS",
  "WAITING",
  "DONE",
  "COMPLETED",
  "REJECTED",
  "OVERDUE",
  "CANCELLED",
  "ARCHIVED",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_WRITE_STATUSES = ["TODO", "IN_PROGRESS", "WAITING", "DONE", "ARCHIVED"] as const;
export type TaskWriteStatus = (typeof TASK_WRITE_STATUSES)[number];

export const TASK_BILLING_MODES = ["INCLUDED", "BILLABLE"] as const;
export type TaskBillingMode = (typeof TASK_BILLING_MODES)[number];

export const ACTIVE_TASK_STATUSES: TaskStatus[] = ["TODO", "OPEN", "PENDING", "IN_PROGRESS", "WAITING"];
export const DONE_TASK_STATUSES: TaskStatus[] = ["DONE", "COMPLETED"];
export const ARCHIVED_TASK_STATUSES: TaskStatus[] = ["ARCHIVED", "CANCELLED"];
export const HIDDEN_WORK_STATUSES: TaskStatus[] = ["PENDING_APPROVAL", "REJECTED"];

export function isActiveTaskStatus(status: TaskStatus) {
  return ACTIVE_TASK_STATUSES.includes(status);
}

export function isDoneTaskStatus(status: TaskStatus) {
  return DONE_TASK_STATUSES.includes(status);
}

export function isArchivedTaskStatus(status: TaskStatus) {
  return ARCHIVED_TASK_STATUSES.includes(status);
}

export function isPendingApproval(status: TaskStatus) {
  return status === "PENDING_APPROVAL";
}

export function isRejectedTaskStatus(status: TaskStatus) {
  return status === "REJECTED";
}

export function isHiddenFromWorkMetrics(status: TaskStatus) {
  return HIDDEN_WORK_STATUSES.includes(status);
}

export function displayTaskStatus(status: TaskStatus): TaskWriteStatus {
  if (status === "IN_PROGRESS") return "IN_PROGRESS";
  if (status === "WAITING") return "WAITING";
  if (DONE_TASK_STATUSES.includes(status)) return "DONE";
  if (ARCHIVED_TASK_STATUSES.includes(status)) return "ARCHIVED";
  return "TODO";
}

export type Task = {
  id: string;
  businessId: string;
  seedKey: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  statusId: string | null;
  priority: TaskPriority;
  color: string;
  /** "סוג משימה": an id from the business's list (see lib/tasks/task-types). "GENERAL" = no type. */
  taskType: string;
  templateId: string | null;
  assigneeId: string | null;
  collaboratorIds: string[];
  assigneeEmployeeId: string | null;
  assigneeEmployeeIds: string[];
  departmentId: string | null;
  projectId: string | null;
  estimatedHours: number | null;
  actualHours: number | null;
  startDate: string | null;
  dueDate: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  endTime: string | null;
  startAt: Date | null;
  endAt: Date | null;
  createdByUserId: string;
  createdByEmployeeId: string | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  rejectedByUserId: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  commentCount: number;
  /** INCLUDED = no extra charge (default). BILLABLE = optional paid task. */
  billingMode: TaskBillingMode;
  priceBeforeVat: number | null;
  vatRate: number | null;
  vatAmount: number | null;
  priceIncludingVat: number | null;
  /** How the entered billable amount is interpreted. Legacy default: EXCLUDING_VAT. */
  priceVatMode: ProjectBaseVatMode;
  paidAmount: number;
  balanceDue: number | null;
  paymentStatus: TaskPaymentStatus | null;
  paymentIds: string[];
  legacyId: string | null;
  legacyProjectId: string | null;
  legacyAssignee: string | null;
  legacyCreatorEmail: string | null;
  legacyApprovalStatus: "APPROVED" | "PENDING" | null;
  legacyStatus: string | null;
  legacyPriority: string | null;
  legacyCategory: string | null;
  completedDate: string | null;
  completedAt: Date | null;
  completedByUserId: string | null;
  recurrence: string | null;
  /** Repeat rule (Dec 2026). Missing on older tasks = one-time. */
  repeat?: TaskRepeat;
  /** Per-day "done" for repeating tasks: date → who/when. */
  occurrenceDone?: Record<string, OccurrenceMark>;
  /** Hours changed "רק להיום" on a repeating task: date → that day's start/end. The series keeps its own. */
  occurrenceTimes?: Record<string, OccurrenceTime>;
  /** Created by an employee: active right away, shown to managers "for review". */
  needsManagerReview?: boolean;
  reviewedByUserId?: string | null;
  reviewedAt?: Date | null;
  /** Client the task is for ("למי?"). The project, when set, belongs to the same client. */
  clientId?: string | null;
  clientName?: string | null;
  isSent: boolean | null;
  /** Soft-delete timestamp. Null/undefined = active task. */
  deletedAt: Date | null;
  deletedByUserId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export type TaskComment = {
  id: string;
  businessId: string;
  taskId: string;
  authorUserId: string;
  authorEmployeeId: string | null;
  body: string;
  mentions: string[];
  attachments: Array<{ name: string; url?: string | null; id?: string | null }>;
  linkUrl: string | null;
  linkTitle: string | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  legacyId: string | null;
  legacyAuthorEmail: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export type TaskAttachment = {
  id: string;
  businessId: string;
  taskId: string;
  projectId: string | null;
  name: string;
  fileName: string;
  contentType: string;
  size: number;
  storagePath: string;
  uploadedByUserId: string;
  uploadedByEmployeeId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export type TaskLink = {
  id: string;
  businessId: string;
  taskId: string;
  projectId: string | null;
  title: string;
  url: string;
  description: string;
  createdByUserId: string;
  createdByEmployeeId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export type TaskActivity = {
  id: string;
  businessId: string;
  taskId: string;
  actorUserId: string;
  actorEmployeeId: string | null;
  type: string;
  message: string;
  createdAt: Date | null;
};

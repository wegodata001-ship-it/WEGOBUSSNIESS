export const WORK_LOG_STATUSES = ["DRAFT", "SAVED", "AUTO_SAVED"] as const;
export type WorkLogStatus = (typeof WORK_LOG_STATUSES)[number];

export const WORK_LOG_ACTIVITY_TYPES = ["WORK", "ZOOM", "PHONE", "MEETING"] as const;
export type WorkLogActivityType = (typeof WORK_LOG_ACTIVITY_TYPES)[number];

export const WORK_LOG_TIME_MODES = ["DURATION", "RANGE"] as const;
export type WorkLogTimeMode = (typeof WORK_LOG_TIME_MODES)[number];

/** One row in an employee's daily work log. Names are stored next to ids so reports survive renames. */
export type WorkLogEntry = {
  id: string;
  clientId: string | null;
  clientName: string;
  projectId: string | null;
  projectName: string;
  taskId: string | null;
  taskTitle: string;
  /** Task-timer session this row was created from, so the same timer is never offered (or counted) twice. */
  sourceSessionId: string | null;
  description: string;
  activityType: WorkLogActivityType | null;
  timeMode: WorkLogTimeMode;
  /** HH:MM, only for RANGE. */
  startTime: string | null;
  endTime: string | null;
  /** Always set: entered directly (DURATION) or derived from the range (RANGE). */
  minutes: number;
};

/** businesses/{bid}/workLogs/{employeeId}_{date} */
export type WorkLog = {
  id: string;
  businessId: string;
  employeeId: string;
  userId: string;
  date: string;
  status: WorkLogStatus;
  entries: WorkLogEntry[];
  /** Ids of rows deleted on any device — keeps a stale device from bringing them back. */
  deletedEntryIds: string[];
  /** Incremented on every write; saves carry the version they were based on. */
  version: number;
  totalMinutes: number;
  projectIds: string[];
  clientIds: string[];
  savedAt: Date | null;
  savedByUserId: string | null;
  autoSavedAt: Date | null;
  reopenedAt: Date | null;
  reopenedByUserId: string | null;
  /** Business-zone date of the last reopen; a reopened log stays editable through that day. */
  reopenedOn: string | null;
  reminderDismissedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

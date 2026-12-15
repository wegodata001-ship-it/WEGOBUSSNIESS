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
  /** HH:MM. Both set → RANGE; one of them may also sit on a DURATION row (a start with a typed duration). */
  startTime: string | null;
  endTime: string | null;
  /** Always set: entered directly (DURATION) or derived from the range (RANGE). */
  minutes: number;
  /**
   * The employee typed, picked or cleared a time field of this row. From then on nothing fills
   * its times automatically (task hours, previous row, clock-in). Missing on older rows = false.
   */
  timeEdited?: boolean;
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
  /** Last change made after the day was finished (SAVED / AUTO_SAVED) or on a past day. Drives the "updated at" tag. */
  editedAfterFinishAt: Date | null;
  editedAfterFinishByUserId: string | null;
  /** Number of history records (businesses/{bid}/workLogs/{id}/history). */
  historyCount: number;
  reminderDismissedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

/**
 * businesses/{bid}/workLogs/{logId}/history/{id} — one record per editing session
 * (edits by the same person within a few minutes are folded into one record).
 */
export type WorkLogHistoryItem = {
  id: string;
  startedAt: Date | null;
  at: Date | null;
  byUserId: string;
  byEmployeeId: string | null;
  statusBefore: WorkLogStatus;
  beforeEntries: WorkLogEntry[];
  afterEntries: WorkLogEntry[];
};

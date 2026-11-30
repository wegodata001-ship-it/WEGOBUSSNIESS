/**
 * Shared work-status permission helpers (safe for client + server).
 * Keep this module free of firebase-admin / server-actor imports.
 */

export type WorkStatusTask = {
  createdByUserId?: string | null;
  assigneeId?: string | null;
  assigneeEmployeeId?: string | null;
};

/**
 * Employee work-status permission (shared by API + UI).
 * - Creator of the task may change status (self-documented work).
 * - Primary assignee may change status (manager-assigned work).
 * - Other collaborators/participants do NOT get status-edit rights.
 */
export function employeeCanChangeWorkStatus(
  task: WorkStatusTask,
  userId: string,
  employeeId: string | null | undefined,
) {
  if (task.createdByUserId && task.createdByUserId === userId) return true;
  if (!employeeId) return false;
  return task.assigneeId === employeeId || task.assigneeEmployeeId === employeeId;
}

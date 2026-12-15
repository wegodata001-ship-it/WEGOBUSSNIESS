/**
 * Undoing "בוצע" / "בוצע היום".
 *
 * - Repeating task: only that one day's mark (occurrenceDone[date]) is removed; other days and the
 *   task's own status are untouched.
 * - One-time task: back to the status it had right before it was marked done (saved at that moment
 *   in statusBeforeDone / statusIdBeforeDone), or "לביצוע" when that is not known.
 */
import { isCompletedTaskStatus } from "@/lib/admin/project-progress";
import { isDoneOn, isRepeating, sanitizeRepeat } from "@/lib/tasks/recurrence";

const RESTORABLE = new Set(["TODO", "IN_PROGRESS", "WAITING", "OPEN", "PENDING"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/** The status to go back to: the one before "בוצע" when it is an open status, else "TODO". */
export function statusAfterUndo(before: unknown) {
  const value = text(before);
  return RESTORABLE.has(value) ? value : "TODO";
}

/**
 * Fields to save when a one-time task is being marked done now, so undo can return to exactly the
 * status it had. Nothing for repeating tasks (their status never changes) or a task already done.
 */
export function beforeDoneFields(existing: Record<string, unknown>, nextStatus: string): Record<string, unknown> {
  if (isRepeating(sanitizeRepeat(existing.repeat))) return {};
  const next = nextStatus === "DONE" ? "COMPLETED" : nextStatus;
  if (!isCompletedTaskStatus(next) || isCompletedTaskStatus(text(existing.status))) return {};
  return {
    statusBeforeDone: text(existing.status) || "TODO",
    statusIdBeforeDone: text(existing.statusId) || null,
  };
}

export type UndoDonePlan =
  | { ok: true; kind: "day"; date: string; patch: Record<string, unknown> }
  | { ok: true; kind: "task"; restored: string; patch: Record<string, unknown> }
  | { ok: false; error: "NOT_DONE" | "INVALID_DATE" };

/** What undo writes. `remove` is the database's "delete this field" marker (passed in for testing). */
export function undoDonePlan(existing: Record<string, unknown>, input: { date: string; remove: unknown }): UndoDonePlan {
  if (isRepeating(sanitizeRepeat(existing.repeat))) {
    if (!DATE.test(input.date)) return { ok: false, error: "INVALID_DATE" };
    const done = existing.occurrenceDone && typeof existing.occurrenceDone === "object"
      ? existing.occurrenceDone as Record<string, unknown>
      : {};
    if (!isDoneOn(done, input.date)) return { ok: false, error: "NOT_DONE" };
    return { ok: true, kind: "day", date: input.date, patch: { occurrenceDone: { [input.date]: input.remove } } };
  }
  if (!isCompletedTaskStatus(text(existing.status))) return { ok: false, error: "NOT_DONE" };
  const restored = statusAfterUndo(existing.statusBeforeDone);
  const savedId = text(existing.statusIdBeforeDone);
  // The saved status id goes back only with the status it belonged to.
  const statusId = savedId && text(existing.statusBeforeDone) === restored ? savedId : restored;
  return {
    ok: true,
    kind: "task",
    restored,
    patch: {
      status: restored,
      statusId,
      completedAt: null,
      completedByUserId: null,
      completedDate: null,
      statusBeforeDone: input.remove,
      statusIdBeforeDone: input.remove,
    },
  };
}

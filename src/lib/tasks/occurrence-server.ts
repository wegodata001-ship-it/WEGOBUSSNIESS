import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { canonicalTaskStatus } from "@/lib/admin/task-completion";
import { isCompletedTaskStatus } from "@/lib/admin/project-progress";
import { todayInTimeZone } from "@/lib/dates/format";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { businessDocPath } from "@/lib/firebase/paths";
import { isRepeating, sanitizeRepeat } from "@/lib/tasks/recurrence";

export async function businessToday(db: Firestore, businessId: string) {
  const snap = await db.doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  return todayInTimeZone(typeof zone === "string" && zone.trim() ? zone : DEFAULT_TIMEZONE);
}

/**
 * Status change on a repeating task: "done" is recorded for today only
 * (occurrenceDone[today]) and the task itself stays open, so it comes back on its next day.
 * Returns null for one-time tasks — callers then use the normal completion patch.
 */
export async function repeatingStatusPatch(input: {
  db: Firestore;
  businessId: string;
  existing: Record<string, unknown>;
  nextStatus: string;
  actorUserId: string;
  now: Date;
  date?: string;
}): Promise<Record<string, unknown> | null> {
  if (!isRepeating(sanitizeRepeat(input.existing.repeat))) return null;
  const date = input.date ?? await businessToday(input.db, input.businessId);
  const next = canonicalTaskStatus(input.nextStatus);
  const current = typeof input.existing.status === "string" ? input.existing.status : "TODO";
  // The task document never closes; an old "completed" repeating task is reopened.
  const openStatus = isCompletedTaskStatus(current) ? "TODO" : current;
  if (isCompletedTaskStatus(next)) {
    return {
      status: openStatus,
      completedAt: null,
      completedByUserId: null,
      completedDate: null,
      occurrenceDone: { [date]: { at: input.now.toISOString(), byUserId: input.actorUserId } },
    };
  }
  return {
    status: next,
    occurrenceDone: { [date]: FieldValue.delete() },
  };
}

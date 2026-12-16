import { suggestedShift, type TaskSlot } from "@/lib/attendance/task-days";
import type { Workplace } from "@/types/work-hours";

/** One day in "complete attendance from tasks": what is suggested, and what the employee changed. */
export type BulkDraft = {
  date: string;
  include: boolean;
  startTime: string;
  endTime: string;
  workplace: Workplace;
  /** The day's tasks with hours, to show what the times came from. */
  tasks: Array<{ taskId: string; title: string; startTime: string; endTime: string }>;
  /** Logged work-log rows on the day (count only). */
  loggedRows: number;
};

type DayLike = {
  date: string;
  taskSlots: TaskSlot[];
  entries: Array<{ startTime: string | null; endTime: string | null }>;
};

/** Days with work and no clock-in → drafts: in = earliest start, out = latest end, place "from home". */
export function bulkDrafts(days: DayLike[]): BulkDraft[] {
  return [...days]
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((day) => ({
      date: day.date,
      include: true,
      ...suggestedShift({ slots: day.taskSlots, entries: day.entries }),
      workplace: "HOME" as Workplace,
      tasks: day.taskSlots.map((slot) => ({ taskId: slot.taskId, title: slot.title, startTime: slot.startTime, endTime: slot.endTime })),
      loggedRows: day.entries.length,
    }));
}

export type BulkDraftError = "INVALID_TIME" | "END_BEFORE_START";

/** Checks before sending (the server checks each day again, including overlaps). */
export function bulkDraftError(draft: Pick<BulkDraft, "startTime" | "endTime">): BulkDraftError | null {
  if (!draft.startTime || !draft.endTime) return "INVALID_TIME";
  if (draft.endTime <= draft.startTime) return "END_BEFORE_START";
  return null;
}

/** What is sent: the included days only; the reason is required. */
export function bulkPayload(drafts: BulkDraft[], reason: string) {
  const days = drafts
    .filter((draft) => draft.include)
    .map((draft) => ({ date: draft.date, startTime: draft.startTime, endTime: draft.endTime, workplace: draft.workplace }));
  const trimmed = reason.trim();
  if (!days.length) return { ok: false as const, error: "NO_DAYS" as const };
  if (!trimmed) return { ok: false as const, error: "REASON_REQUIRED" as const };
  const bad = drafts.find((draft) => draft.include && bulkDraftError(draft));
  if (bad) return { ok: false as const, error: bulkDraftError(bad)!, date: bad.date };
  return { ok: true as const, days, reason: trimmed };
}

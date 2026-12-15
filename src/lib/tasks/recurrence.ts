/**
 * Task repetition ("חזרתיות"). Stored on the task as `repeat`; a repeating task keeps
 * one document and records "done" per day in `occurrenceDone`, so a daily task comes
 * back tomorrow. Older tasks have no `repeat` and behave as one-time tasks.
 */

export const REPEAT_KINDS = ["ONCE", "DAILY", "WEEKLY", "WEEKDAYS", "DATES"] as const;
export type RepeatKind = (typeof REPEAT_KINDS)[number];

export type TaskRepeat = {
  kind: RepeatKind;
  /** 0 = Sunday … 6 = Saturday. Used by WEEKDAYS. */
  weekdays: number[];
  /** "YYYY-MM-DD" list. Used by DATES. */
  dates: string[];
  /** Optional last day (inclusive). */
  until: string | null;
};

export type OccurrenceMark = { at: string; byUserId: string };

export const ONCE: TaskRepeat = { kind: "ONCE", weekdays: [], dates: [], until: null };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DATES = 60;

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function weekdayOf(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Accepts anything (old docs, request bodies) and returns a valid repeat rule. */
export function sanitizeRepeat(value: unknown): TaskRepeat {
  if (!value || typeof value !== "object") return ONCE;
  const raw = value as Record<string, unknown>;
  const kind = (REPEAT_KINDS as readonly string[]).includes(String(raw.kind)) ? (raw.kind as RepeatKind) : "ONCE";
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : [];
  const dates = Array.isArray(raw.dates)
    ? [...new Set(raw.dates.filter(isDate))].sort().slice(0, MAX_DATES)
    : [];
  const until = isDate(raw.until) ? raw.until : null;
  if (kind === "WEEKDAYS" && !weekdays.length) return ONCE;
  if (kind === "DATES" && !dates.length) return ONCE;
  return {
    kind,
    weekdays: kind === "WEEKDAYS" ? weekdays : [],
    dates: kind === "DATES" ? dates : [],
    until: kind === "ONCE" || kind === "DATES" ? null : until,
  };
}

export function isRepeating(repeat: TaskRepeat | null | undefined) {
  return Boolean(repeat && repeat.kind !== "ONCE");
}

/**
 * Does a repeating task come up on `date`? `startDate` is the task's first day
 * (scheduled/start date). One-time tasks answer by their own date.
 */
export function occursOn(repeat: TaskRepeat | null | undefined, startDate: string | null, date: string) {
  const rule = repeat ?? ONCE;
  if (rule.kind === "DATES") return rule.dates.includes(date);
  if (rule.kind === "ONCE") return startDate === date;
  if (startDate && date < startDate) return false;
  if (rule.until && date > rule.until) return false;
  if (rule.kind === "DAILY") return true;
  if (rule.kind === "WEEKLY") return startDate ? weekdayOf(startDate) === weekdayOf(date) : false;
  return rule.weekdays.includes(weekdayOf(date));
}

export function isDoneOn(occurrenceDone: Record<string, unknown> | null | undefined, date: string) {
  return Boolean(occurrenceDone && occurrenceDone[date]);
}

/** Reads the stored `occurrenceDone` map, keeping only real dates. */
export function sanitizeOccurrenceDone(value: unknown): Record<string, OccurrenceMark> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, OccurrenceMark> = {};
  for (const [date, mark] of Object.entries(value as Record<string, unknown>)) {
    if (!isDate(date) || !mark) continue;
    const raw = typeof mark === "object" ? (mark as Record<string, unknown>) : {};
    out[date] = {
      at: typeof raw.at === "string" ? raw.at : "",
      byUserId: typeof raw.byUserId === "string" ? raw.byUserId : "",
    };
  }
  return out;
}

/** How far back a missed day of a repeating task still counts as "באיחור". */
export const MISSED_LOOKBACK_DAYS = 7;

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Past days of a repeating task that were not marked "בוצע" (oldest first). Each day is checked on its
 * own — the first day's deadline plays no part. Only days from the task's first day (and not before it
 * was added) and at most MISSED_LOOKBACK_DAYS back count; today never does, it is not over yet.
 */
export function missedOccurrences(input: {
  repeat: TaskRepeat | null | undefined;
  firstDay: string | null;
  occurrenceDone: Record<string, unknown> | null | undefined;
  today: string;
  /** Day the task was added ("YYYY-MM-DD"), when known. */
  addedOn?: string | null;
}): string[] {
  if (!isRepeating(input.repeat) || !isDate(input.today)) return [];
  let from = addDays(input.today, -MISSED_LOOKBACK_DAYS);
  if (input.firstDay && isDate(input.firstDay) && input.firstDay > from) from = input.firstDay;
  if (input.addedOn && isDate(input.addedOn) && input.addedOn > from) from = input.addedOn;
  const out: string[] = [];
  for (let date = from; date < input.today; date = addDays(date, 1)) {
    if (occursOn(input.repeat, input.firstDay, date) && !isDoneOn(input.occurrenceDone, date)) out.push(date);
  }
  return out;
}

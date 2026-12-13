/** "YYYY-MM" plus/minus whole months. */
export function shiftMonth(month: string, delta: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Cells of a Sunday-first month grid ("YYYY-MM"): leading nulls for the days
 * before the 1st, then one "YYYY-MM-DD" per day.
 */
export function monthGrid(month: string): Array<string | null> {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(monthNumber) || monthNumber < 1 || monthNumber > 12) return [];
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const lead = first.getUTCDay();
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`),
  ];
}

const DATE_VALUE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_VALUE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A real calendar day as "YYYY-MM-DD" (rejects 2026-02-30). */
export function isDateValue(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_VALUE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isMonthValue(value: unknown): value is string {
  return typeof value === "string" && MONTH_VALUE.test(value);
}

/** "YYYY-MM-DD" plus/minus whole days. */
export function addDays(date: string, delta: number) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + delta));
  return next.toISOString().slice(0, 10);
}

/** Keeps a day inside optional [min, max] bounds. */
export function clampDate(date: string, min?: string, max?: string) {
  if (min && date < min) return min;
  if (max && date > max) return max;
  return date;
}

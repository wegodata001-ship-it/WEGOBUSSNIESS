/**
 * Planning view of the daily summary (today / a future day / next week): the planned lead
 * actions by employee and time, the free time between them and overlaps. Pure — the browser
 * feeds it the agenda; tests call it directly.
 */
import { actionDate, actionTime, isMeetingKind, MISSED_GRACE_MINUTES } from "@/lib/crm/lead-actions";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import type { LeadAction } from "@/types/lead";

const MINUTE = 60_000;
/** Free time shorter than this between two items is not shown. */
export const MIN_GAP_MINUTES = 15;

export type PlanItem = {
  action: LeadAction;
  start: Date;
  end: Date;
  /** True when it overlaps another item of the same employee. */
  overlap: boolean;
};

export type PlanGap = { from: Date; to: Date; minutes: number };

export type EmployeePlan = {
  /** "" = no owner. */
  employeeId: string;
  items: PlanItem[];
  gaps: PlanGap[];
  overlaps: number;
  meetingMinutes: number;
};

export type DayPlan = {
  employees: EmployeePlan[];
  total: number;
  meetings: number;
  calls: number;
  other: number;
  overlaps: number;
};

/** A call / message with no length takes a short slot (same grace as "missed"). */
export function planSlot(action: Pick<LeadAction, "at" | "durationMinutes">) {
  if (!action.at) return null;
  const minutes = action.durationMinutes > 0 ? action.durationMinutes : MISSED_GRACE_MINUTES;
  return { start: action.at, end: new Date(action.at.getTime() + minutes * MINUTE) };
}

/** Pairs of items of one employee whose times overlap (sorted by start). */
export function overlappingPairs(items: Array<{ start: Date; end: Date }>) {
  const pairs: Array<[number, number]> = [];
  for (let left = 0; left < items.length; left += 1) {
    for (let right = left + 1; right < items.length; right += 1) {
      if (items[right]!.start.getTime() >= items[left]!.end.getTime()) break;
      pairs.push([left, right]);
    }
  }
  return pairs;
}

/**
 * Planned (and done) actions of one day, by employee: sorted by time, free time between
 * them, overlap warnings. Cancelled actions are left out.
 */
export function buildDayPlan(actions: LeadAction[], options: { minGapMinutes?: number } = {}): DayPlan {
  const minGap = options.minGapMinutes ?? MIN_GAP_MINUTES;
  const byEmployee = new Map<string, PlanItem[]>();
  const plan: DayPlan = { employees: [], total: 0, meetings: 0, calls: 0, other: 0, overlaps: 0 };
  for (const action of actions) {
    if (action.status === "CANCELLED") continue;
    const slot = planSlot(action);
    if (!slot) continue;
    const key = action.assigneeEmployeeId ?? "";
    byEmployee.set(key, [...(byEmployee.get(key) ?? []), { action, ...slot, overlap: false }]);
    plan.total += 1;
    if (isMeetingKind(action.kind)) plan.meetings += 1;
    else if (action.kind === "CALL") plan.calls += 1;
    else plan.other += 1;
  }

  for (const [employeeId, list] of byEmployee) {
    const items = list.sort((left, right) => left.start.getTime() - right.start.getTime() || left.action.id.localeCompare(right.action.id));
    const pairs = overlappingPairs(items);
    for (const [left, right] of pairs) {
      items[left]!.overlap = true;
      items[right]!.overlap = true;
    }
    const gaps: PlanGap[] = [];
    let busyUntil = items[0]?.end ?? null;
    for (const item of items.slice(1)) {
      if (busyUntil && item.start.getTime() - busyUntil.getTime() >= minGap * MINUTE) {
        gaps.push({ from: busyUntil, to: item.start, minutes: Math.round((item.start.getTime() - busyUntil.getTime()) / MINUTE) });
      }
      if (!busyUntil || item.end > busyUntil) busyUntil = item.end;
    }
    const meetingMinutes = items
      .filter((item) => isMeetingKind(item.action.kind))
      .reduce((sum, item) => sum + Math.round((item.end.getTime() - item.start.getTime()) / MINUTE), 0);
    plan.overlaps += pairs.length;
    plan.employees.push({ employeeId, items, gaps, overlaps: pairs.length, meetingMinutes });
  }
  // Employees with the earliest start first; "no owner" last.
  plan.employees.sort((left, right) => {
    if (!left.employeeId !== !right.employeeId) return left.employeeId ? -1 : 1;
    return (left.items[0]?.start.getTime() ?? 0) - (right.items[0]?.start.getTime() ?? 0);
  });
  return plan;
}

export type WeekPlanDay = { date: string; total: number; meetings: number; calls: number; overlaps: number; first: string; last: string };

/** Next week in short: per day how many actions / meetings, first and last time, overlaps. */
export function buildWeekPlan(actions: LeadAction[], dates: string[], timeZone = DEFAULT_TIMEZONE): WeekPlanDay[] {
  return dates.map((date) => {
    const ofDay = actions.filter((action) => action.at && actionDate(action, timeZone) === date);
    const plan = buildDayPlan(ofDay);
    const times = ofDay.filter((action) => action.status !== "CANCELLED").map((action) => actionTime(action, timeZone)).sort();
    return {
      date,
      total: plan.total,
      meetings: plan.meetings,
      calls: plan.calls,
      overlaps: plan.overlaps,
      first: times[0] ?? "",
      last: times[times.length - 1] ?? "",
    };
  });
}

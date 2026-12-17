/**
 * Daily summary and lead-handling analysis — pure functions over leads, their activity
 * and their follow-up actions. The server feeds them; tests call them directly.
 */
import { shiftDateOnly } from "@/lib/dates/format";
import { isMeetingKind, needsNextStep, STUCK_AFTER_DAYS } from "@/lib/crm/lead-actions";
import {
  CALL_OUTCOMES,
  CLOSED_LEAD_STATUSES,
  LEAD_STATUSES,
  type CallOutcome,
  type Lead,
  type LeadAction,
  type LeadActivity,
  type LeadStatus,
} from "@/types/lead";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type ReportRange = { from: Date; to: Date };

function inRange(date: Date | null, range: ReportRange) {
  return Boolean(date) && date!.getTime() >= range.from.getTime() && date!.getTime() < range.to.getTime();
}

// ---------------------------------------------------------------- ranges

export const REPORT_PRESETS = ["today", "week", "month", "prevMonth", "custom"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/** Inclusive date-only range for a preset. Weeks start on Sunday (as in the meetings calendar). */
export function presetRange(preset: ReportPreset, today: string, custom?: { from: string; to: string }) {
  if (preset === "today") return { from: today, to: today };
  if (preset === "week") {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    const from = shiftDateOnly(today, -weekday);
    return { from, to: shiftDateOnly(from, 6) };
  }
  const [year, month] = today.split("-").map(Number);
  const firstOf = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}-01`;
  if (preset === "month") {
    const from = firstOf(year, month);
    const next = month === 12 ? firstOf(year + 1, 1) : firstOf(year, month + 1);
    return { from, to: shiftDateOnly(next, -1) };
  }
  if (preset === "prevMonth") {
    const from = month === 1 ? firstOf(year - 1, 12) : firstOf(year, month - 1);
    return { from, to: shiftDateOnly(firstOf(year, month), -1) };
  }
  const from = custom?.from || today;
  const to = custom?.to && custom.to >= from ? custom.to : from;
  return { from, to };
}

// ---------------------------------------------------------------- daily summary

export type SummaryLeadRow = {
  leadId: string;
  name: string;
  phone: string;
  status: LeadStatus;
  entries: LeadActivity[];
};

export type DailySummary = {
  newLeads: number;
  calls: number;
  callsByOutcome: Record<CallOutcome, number>;
  meetingsScheduled: number;
  meetingsHeld: number;
  actionsDone: number;
  statusChanges: number;
  statusChangesTo: Record<LeadStatus, number>;
  won: number;
  lost: number;
  leads: SummaryLeadRow[];
};

function emptyCounts<T extends string>(keys: readonly T[]) {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;
}

/**
 * What happened with the leads in a range (usually one day): new leads, calls by outcome,
 * meetings set and held, status changes, wins / losses, and per lead what was done.
 */
export function buildDailySummary(input: {
  leads: Lead[];
  activity: Map<string, LeadActivity[]>;
  actions: LeadAction[];
  range: ReportRange;
}): DailySummary {
  const { range } = input;
  const actionsById = new Map(input.actions.map((action) => [action.id, action]));
  const summary: DailySummary = {
    newLeads: 0,
    calls: 0,
    callsByOutcome: emptyCounts(CALL_OUTCOMES),
    meetingsScheduled: 0,
    meetingsHeld: 0,
    actionsDone: 0,
    statusChanges: 0,
    statusChangesTo: emptyCounts(LEAD_STATUSES),
    won: 0,
    lost: 0,
    leads: [],
  };

  for (const lead of input.leads) {
    if (inRange(lead.createdAt, range)) summary.newLeads += 1;
    const entries = (input.activity.get(lead.id) ?? [])
      .filter((entry) => inRange(entry.createdAt, range))
      .sort((left, right) => (left.createdAt?.getTime() ?? 0) - (right.createdAt?.getTime() ?? 0));
    let won = false;
    let lost = false;
    for (const entry of entries) {
      if (entry.type === "CALL") {
        summary.calls += 1;
        if (entry.outcome) summary.callsByOutcome[entry.outcome] += 1;
      }
      // A call can change the status too (CALL entries carry the status after the call).
      if (entry.type === "STATUS" && entry.status) {
        summary.statusChanges += 1;
        summary.statusChangesTo[entry.status] += 1;
      }
      const closedTo = entry.type === "STATUS" || entry.type === "CALL" ? entry.status : null;
      if (closedTo === "WON") won = true;
      if (closedTo === "LOST") lost = true;
      if (entry.type === "ACTION_PLANNED") {
        const action = entry.actionId ? actionsById.get(entry.actionId) : null;
        if (action && isMeetingKind(action.kind)) summary.meetingsScheduled += 1;
      }
      if (entry.type === "ACTION_DONE") summary.actionsDone += 1;
    }
    if (won) summary.won += 1;
    else if (lost) summary.lost += 1;
    if (entries.length) {
      summary.leads.push({ leadId: lead.id, name: lead.name, phone: lead.phone, status: lead.status, entries });
    }
  }

  // Meetings that took place in the range (their time is in the range and they were marked done).
  summary.meetingsHeld = input.actions.filter(
    (action) => isMeetingKind(action.kind) && action.status === "DONE" && inRange(action.at, range),
  ).length;

  summary.leads.sort((left, right) => {
    const leftFirst = left.entries[0]?.createdAt?.getTime() ?? 0;
    const rightFirst = right.entries[0]?.createdAt?.getTime() ?? 0;
    return leftFirst - rightFirst;
  });
  return summary;
}

// ---------------------------------------------------------------- analysis

export const FUNNEL_STAGES = ["NEW", "IN_PROGRESS", "MEETING", "WON", "LOST"] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];
export type FunnelRow = { stage: FunnelStage; count: number; percent: number };

export type GroupRow = {
  key: string;
  leads: number;
  won: number;
  lost: number;
  winRate: number;
  avgFirstCallHours: number | null;
  avgCloseHours: number | null;
};

export type StuckLead = { leadId: string; name: string; reason: "NO_NEXT_STEP" | "IDLE"; idleDays: number; assignedEmployeeId: string | null };

export type LeadAnalytics = {
  total: number;
  funnel: FunnelRow[];
  bySource: GroupRow[];
  byCategory: GroupRow[];
  byIndustry: GroupRow[];
  byAssignee: GroupRow[];
  avgFirstCallHours: number | null;
  avgCloseHours: number | null;
  stuck: StuckLead[];
};

function firstTime(entries: LeadActivity[], test: (entry: LeadActivity) => boolean) {
  let best: Date | null = null;
  for (const entry of entries) {
    if (!entry.createdAt || !test(entry)) continue;
    if (!best || entry.createdAt.getTime() < best.getTime()) best = entry.createdAt;
  }
  return best;
}

type LeadFacts = {
  lead: Lead;
  reachedProgress: boolean;
  reachedMeeting: boolean;
  firstCallHours: number | null;
  closeHours: number | null;
};

function leadFacts(lead: Lead, entries: LeadActivity[], meetingLeadIds: Set<string>): LeadFacts {
  const closed = CLOSED_LEAD_STATUSES.includes(lead.status);
  const reachedMeeting =
    lead.status === "MEETING" ||
    lead.status === "WON" ||
    meetingLeadIds.has(lead.id) ||
    entries.some((entry) => entry.status === "MEETING" && (entry.type === "STATUS" || entry.type === "CALL"));
  const reachedProgress = reachedMeeting || closed || lead.status !== "NEW" || lead.callCount > 0 ||
    entries.some((entry) => entry.type === "CALL" || entry.type === "STATUS");

  const created = lead.createdAt?.getTime() ?? null;
  const firstCall = firstTime(entries, (entry) => entry.type === "CALL") ?? (lead.callCount === 1 ? lead.lastCallAt : null);
  const closedAt = closed
    ? firstTime(entries, (entry) => (entry.type === "STATUS" || entry.type === "CALL") && entry.status === lead.status)
    : null;
  const hours = (date: Date | null) => (created !== null && date ? Math.max(0, (date.getTime() - created) / HOUR) : null);
  return { lead, reachedProgress, reachedMeeting, firstCallHours: hours(firstCall), closeHours: hours(closedAt) };
}

function average(values: Array<number | null>) {
  const list = values.filter((value): value is number => value !== null);
  if (!list.length) return null;
  return Math.round((list.reduce((sum, value) => sum + value, 0) / list.length) * 10) / 10;
}

function percent(part: number, total: number) {
  return total ? Math.round((part / total) * 1000) / 10 : 0;
}

function groupBy(facts: LeadFacts[], keyOf: (lead: Lead) => string): GroupRow[] {
  const groups = new Map<string, LeadFacts[]>();
  for (const fact of facts) {
    const key = keyOf(fact.lead);
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const won = list.filter((fact) => fact.lead.status === "WON").length;
      const lost = list.filter((fact) => fact.lead.status === "LOST").length;
      return {
        key,
        leads: list.length,
        won,
        lost,
        winRate: percent(won, list.length),
        avgFirstCallHours: average(list.map((fact) => fact.firstCallHours)),
        avgCloseHours: average(list.map((fact) => fact.closeHours)),
      };
    })
    .sort((left, right) => right.leads - left.leads || left.key.localeCompare(right.key));
}

/** Last time anything happened with the lead (edit, call, note, action). */
export function lastTouch(lead: Lead, entries: LeadActivity[]) {
  const times = [lead.updatedAt, lead.lastCallAt, lead.createdAt, ...entries.map((entry) => entry.createdAt)]
    .filter((date): date is Date => Boolean(date))
    .map((date) => date.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

/**
 * Funnel and breakdowns for the leads created in the range; "stuck" looks at every open
 * lead (no next step, or nothing done for STUCK_AFTER_DAYS days).
 */
export function buildLeadAnalytics(input: {
  leads: Lead[];
  activity: Map<string, LeadActivity[]>;
  actions: LeadAction[];
  range: ReportRange;
  now: Date;
}): LeadAnalytics {
  const meetingLeadIds = new Set(input.actions.filter((action) => isMeetingKind(action.kind) && action.status !== "CANCELLED").map((action) => action.leadId));
  const cohort = input.leads.filter((lead) => inRange(lead.createdAt, input.range));
  const facts = cohort.map((lead) => leadFacts(lead, input.activity.get(lead.id) ?? [], meetingLeadIds));
  const total = facts.length;
  const count = (test: (fact: LeadFacts) => boolean) => facts.filter(test).length;
  const funnelCounts: Record<FunnelStage, number> = {
    NEW: total,
    IN_PROGRESS: count((fact) => fact.reachedProgress),
    MEETING: count((fact) => fact.reachedMeeting),
    WON: count((fact) => fact.lead.status === "WON"),
    LOST: count((fact) => fact.lead.status === "LOST"),
  };

  const stuck: StuckLead[] = [];
  for (const lead of input.leads) {
    if (CLOSED_LEAD_STATUSES.includes(lead.status)) continue;
    const touched = lastTouch(lead, input.activity.get(lead.id) ?? []);
    const idleDays = touched ? Math.floor((input.now.getTime() - touched.getTime()) / DAY) : 0;
    if (needsNextStep(lead)) {
      stuck.push({ leadId: lead.id, name: lead.name || lead.phone, reason: "NO_NEXT_STEP", idleDays, assignedEmployeeId: lead.assignedEmployeeId });
    } else if (idleDays > STUCK_AFTER_DAYS) {
      stuck.push({ leadId: lead.id, name: lead.name || lead.phone, reason: "IDLE", idleDays, assignedEmployeeId: lead.assignedEmployeeId });
    }
  }
  stuck.sort((left, right) => right.idleDays - left.idleDays);

  return {
    total,
    funnel: FUNNEL_STAGES.map((stage) => ({ stage, count: funnelCounts[stage], percent: percent(funnelCounts[stage], total) })),
    bySource: groupBy(facts, (lead) => lead.source),
    byCategory: groupBy(facts, (lead) => lead.categoryId ?? ""),
    byIndustry: groupBy(facts, (lead) => lead.industryId ?? ""),
    byAssignee: groupBy(facts, (lead) => lead.assignedEmployeeId ?? ""),
    avgFirstCallHours: average(facts.map((fact) => fact.firstCallHours)),
    avgCloseHours: average(facts.map((fact) => fact.closeHours)),
    stuck,
  };
}

// ---------------------------------------------------------------- export helpers

export function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: Array<Array<string | number>>) {
  // BOM so Excel opens Hebrew / Arabic correctly.
  return `﻿${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

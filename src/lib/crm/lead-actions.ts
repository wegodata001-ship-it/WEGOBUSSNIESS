/**
 * Follow-up actions ("הצעד הבא") and the business lead lists — pure rules shared by
 * the server and the browser (no Firebase here).
 */
import { dateTimeInZone } from "@/lib/admin/meeting-time";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import {
  CLOSED_LEAD_STATUSES,
  LEAD_ACTION_KINDS,
  LEAD_ACTION_STATUSES,
  LEAD_LIST_NAMES,
  MEETING_ACTION_KINDS,
  type Lead,
  type LeadAction,
  type LeadActionKind,
  type LeadActionState,
  type LeadActionStatus,
  type LeadListItem,
  type LeadListName,
  type LeadLists,
} from "@/types/lead";

const MINUTE = 60_000;

/** A call / message with no duration counts as missed this long after its time. */
export const MISSED_GRACE_MINUTES = 15;
/** Reminder in the bell this many minutes before a planned action. */
export const ACTION_REMINDER_MINUTES = 15;
/** An open lead with no activity for this long is "stuck". */
export const STUCK_AFTER_DAYS = 7;

// ---------------------------------------------------------------- lists

/** Built-in action types — one per kind. Ids are stable; names come from translations. */
export const DEFAULT_ACTION_TYPES: LeadListItem[] = [
  { id: "CALL", label: "", active: true, builtin: true, kind: "CALL" },
  { id: "MEETING_OFFICE", label: "", active: true, builtin: true, kind: "MEETING_OFFICE" },
  { id: "MEETING_SITE", label: "", active: true, builtin: true, kind: "MEETING_SITE" },
  { id: "MEETING_ZOOM", label: "", active: true, builtin: true, kind: "MEETING_ZOOM" },
  { id: "WHATSAPP", label: "", active: true, builtin: true, kind: "WHATSAPP" },
  { id: "QUOTE", label: "", active: true, builtin: true, kind: "QUOTE" },
  { id: "OTHER", label: "", active: true, builtin: true, kind: "OTHER" },
];

export const DEFAULT_INDUSTRIES: LeadListItem[] = [
  "FRAME_CONTRACTOR",
  "EARTHWORKS",
  "RENOVATIONS",
  "SURVEYING",
  "RESTAURANT",
  "OTHER",
].map((id) => ({ id, label: "", active: true, builtin: true }));

/** "סיבת אי-המרה" when a lead is closed as not relevant. */
export const DEFAULT_LOST_REASONS: LeadListItem[] = ["PRICE", "NO_ANSWER", "NOT_FIT", "COMPETITOR", "OTHER"].map((id) => ({
  id,
  label: "",
  active: true,
  builtin: true,
}));

export const DEFAULT_LEAD_LISTS: LeadLists = {
  categories: [],
  industries: DEFAULT_INDUSTRIES,
  actionTypes: DEFAULT_ACTION_TYPES,
  lostReasons: DEFAULT_LOST_REASONS,
};

/** Translation-key prefix of a list's built-in values. */
export function listLabelPrefix(list: LeadListName) {
  if (list === "actionTypes") return "leadAction.type";
  if (list === "industries") return "leadList.industry";
  if (list === "lostReasons") return "leadList.lostReason";
  return "leadList.category";
}

export const DEFAULT_ACTION_TYPE_ID = "CALL";
export const MAX_LIST_ITEMS = 100;
export const MAX_LABEL_LENGTH = 60;

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function cleanLabel(value: unknown) {
  return str(value).replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH);
}

function isKind(value: unknown): value is LeadActionKind {
  return LEAD_ACTION_KINDS.includes(value as LeadActionKind);
}

function sanitizeList(name: LeadListName, raw: unknown): LeadListItem[] {
  const defaults = DEFAULT_LEAD_LISTS[name];
  if (!Array.isArray(raw)) return defaults.map((item) => ({ ...item }));
  const seen = new Set<string>();
  const items: LeadListItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const data = entry as Record<string, unknown>;
    const id = str(data.id).trim().slice(0, 80);
    if (!id || seen.has(id)) continue;
    const builtin = defaults.some((item) => item.id === id);
    const label = cleanLabel(data.label);
    if (!builtin && !label) continue;
    seen.add(id);
    const item: LeadListItem = { id, label, active: data.active !== false, builtin };
    if (name === "actionTypes") {
      const fallback = defaults.find((def) => def.id === id)?.kind ?? "OTHER";
      item.kind = builtin ? fallback : isKind(data.kind) ? data.kind : "OTHER";
    }
    items.push(item);
  }
  // A built-in value is never lost (it may only be renamed or turned off).
  for (const def of defaults) {
    if (!seen.has(def.id)) items.push({ ...def });
  }
  return items.slice(0, MAX_LIST_ITEMS + defaults.length);
}

/** Lists as stored (or missing → the defaults). Works on Firestore data and JSON. */
export function sanitizeLeadLists(raw: unknown): LeadLists {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    categories: sanitizeList("categories", data.categories),
    industries: sanitizeList("industries", data.industries),
    actionTypes: sanitizeList("actionTypes", data.actionTypes),
    lostReasons: sanitizeList("lostReasons", data.lostReasons),
  };
}

export type LeadListOp =
  | { op: "add"; list: LeadListName; label: string; kind?: LeadActionKind }
  | { op: "rename"; list: LeadListName; id: string; label: string }
  | { op: "toggle"; list: LeadListName; id: string; active: boolean }
  | { op: "kind"; list: "actionTypes"; id: string; kind: LeadActionKind }
  | { op: "delete"; list: LeadListName; id: string };

export function readLeadListOp(body: Record<string, unknown>): LeadListOp | null {
  const list = LEAD_LIST_NAMES.includes(body.list as LeadListName) ? (body.list as LeadListName) : null;
  if (!list) return null;
  const id = str(body.id).trim();
  switch (body.op) {
    case "add":
      return { op: "add", list, label: cleanLabel(body.label), kind: isKind(body.kind) ? body.kind : undefined };
    case "rename":
      return id ? { op: "rename", list, id, label: cleanLabel(body.label) } : null;
    case "toggle":
      return id ? { op: "toggle", list, id, active: body.active !== false } : null;
    case "kind":
      return id && list === "actionTypes" && isKind(body.kind) ? { op: "kind", list, id, kind: body.kind } : null;
    case "delete":
      return id ? { op: "delete", list, id } : null;
    default:
      return null;
  }
}

export type ListOpError = "EMPTY_LABEL" | "DUPLICATE" | "NOT_FOUND" | "BUILTIN" | "IN_USE" | "TOO_MANY";

function sameLabel(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/**
 * Applies one change to the lists. `displayLabel` resolves a built-in's translated name
 * (so "+ new" cannot add a second "שיפוצים"). `inUse` says whether a value is used by a lead / action.
 */
export function applyLeadListOp(
  lists: LeadLists,
  op: LeadListOp,
  options: { newId: () => string; inUse?: boolean; displayLabel?: (list: LeadListName, item: LeadListItem) => string },
): { ok: true; lists: LeadLists; id: string } | { ok: false; error: ListOpError } {
  const items = lists[op.list].map((item) => ({ ...item }));
  const shown = (item: LeadListItem) => item.label || options.displayLabel?.(op.list, item) || item.id;
  const next = (updated: LeadListItem[], id: string) => ({ ok: true as const, lists: { ...lists, [op.list]: updated }, id });

  if (op.op === "add") {
    if (!op.label) return { ok: false, error: "EMPTY_LABEL" };
    const existing = items.find((item) => sameLabel(shown(item), op.label));
    if (existing) {
      // Adding a value that exists (maybe turned off) just turns it back on.
      if (!existing.active) {
        existing.active = true;
        return next(items, existing.id);
      }
      return { ok: false, error: "DUPLICATE" };
    }
    if (items.filter((item) => !item.builtin).length >= MAX_LIST_ITEMS) return { ok: false, error: "TOO_MANY" };
    const id = options.newId();
    const item: LeadListItem = { id, label: op.label, active: true, builtin: false };
    if (op.list === "actionTypes") item.kind = op.kind ?? "OTHER";
    return next([...items, item], id);
  }

  const target = items.find((item) => item.id === op.id);
  if (!target) return { ok: false, error: "NOT_FOUND" };

  if (op.op === "rename") {
    if (!op.label) return { ok: false, error: "EMPTY_LABEL" };
    if (items.some((item) => item.id !== target.id && sameLabel(shown(item), op.label))) return { ok: false, error: "DUPLICATE" };
    target.label = op.label;
    return next(items, target.id);
  }
  if (op.op === "toggle") {
    target.active = op.active;
    return next(items, target.id);
  }
  if (op.op === "kind") {
    if (target.builtin) return { ok: false, error: "BUILTIN" };
    target.kind = op.kind;
    return next(items, target.id);
  }
  // delete
  if (target.builtin) return { ok: false, error: "BUILTIN" };
  if (options.inUse) return { ok: false, error: "IN_USE" };
  return next(items.filter((item) => item.id !== target.id), target.id);
}

export function findListItem(lists: LeadLists, list: LeadListName, id: string | null | undefined) {
  if (!id) return null;
  return lists[list].find((item) => item.id === id) ?? null;
}

/** The kind of an action type; unknown types behave like "other". */
export function actionKindOf(lists: LeadLists, typeId: string | null | undefined): LeadActionKind {
  return findListItem(lists, "actionTypes", typeId)?.kind ?? (isKind(typeId) ? typeId : "OTHER");
}

// ---------------------------------------------------------------- actions

export function isMeetingKind(kind: LeadActionKind) {
  return MEETING_ACTION_KINDS.includes(kind);
}

export function actionEnd(action: Pick<LeadAction, "at" | "durationMinutes">) {
  if (!action.at) return null;
  const minutes = action.durationMinutes > 0 ? action.durationMinutes : MISSED_GRACE_MINUTES;
  return new Date(action.at.getTime() + minutes * MINUTE);
}

/** Planned + time passed (after the meeting ends / a short grace for calls) = missed. */
export function actionState(action: Pick<LeadAction, "status" | "at" | "durationMinutes">, now: Date): LeadActionState {
  if (action.status !== "PLANNED") return action.status;
  const end = actionEnd(action);
  return end && end.getTime() < now.getTime() ? "MISSED" : "PLANNED";
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "object" && "toDate" in value && typeof (value as { toDate: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

function nullable(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

export function toLeadAction(id: string, data: Record<string, unknown>): LeadAction {
  const duration = typeof data.durationMinutes === "number" && Number.isFinite(data.durationMinutes) ? Math.max(0, Math.round(data.durationMinutes)) : 0;
  return {
    id,
    leadId: str(data.leadId),
    typeId: str(data.typeId) || DEFAULT_ACTION_TYPE_ID,
    kind: isKind(data.kind) ? data.kind : "OTHER",
    at: toDate(data.at),
    durationMinutes: duration,
    assigneeEmployeeId: nullable(data.assigneeEmployeeId),
    location: str(data.location),
    note: str(data.note),
    status: LEAD_ACTION_STATUSES.includes(data.status as LeadActionStatus) ? (data.status as LeadActionStatus) : "PLANNED",
    doneAt: toDate(data.doneAt),
    doneNote: str(data.doneNote),
    meetingId: nullable(data.meetingId),
    legacy: data.legacy === true,
    createdByUserId: nullable(data.createdByUserId),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function legacyActionId(leadId: string) {
  return `legacy-${leadId}`;
}

export function isLegacyActionId(id: string) {
  return id.startsWith("legacy-");
}

/**
 * An old lead's nextFollowUpAt (set before follow-up actions existed) is shown as a planned
 * "call". Nothing is written until someone acts on it.
 */
export function legacyActionFor(
  lead: Pick<Lead, "id" | "status" | "nextFollowUpAt" | "nextActionId" | "assignedEmployeeId" | "updatedAt">,
): LeadAction | null {
  if (lead.nextActionId || !lead.nextFollowUpAt || CLOSED_LEAD_STATUSES.includes(lead.status)) return null;
  return {
    id: legacyActionId(lead.id),
    leadId: lead.id,
    typeId: DEFAULT_ACTION_TYPE_ID,
    kind: "CALL",
    at: lead.nextFollowUpAt,
    durationMinutes: 0,
    assigneeEmployeeId: lead.assignedEmployeeId,
    location: "",
    note: "",
    status: "PLANNED",
    doneAt: null,
    doneNote: "",
    meetingId: null,
    legacy: true,
    createdByUserId: null,
    createdAt: null,
    updatedAt: lead.updatedAt,
  };
}

/** The earliest planned action decides the lead's nextFollowUpAt. */
export function nextPlannedAction<T extends Pick<LeadAction, "status" | "at" | "id">>(actions: T[]): T | null {
  return actions
    .filter((action) => action.status === "PLANNED" && action.at)
    .sort((left, right) => left.at!.getTime() - right.at!.getTime() || left.id.localeCompare(right.id))[0] ?? null;
}

/** Lead fields kept in step with its planned actions. */
export function leadNextStepFields(actions: Array<Pick<LeadAction, "status" | "at" | "id" | "typeId">>) {
  const next = nextPlannedAction(actions);
  return {
    nextFollowUpAt: next?.at ?? null,
    nextActionId: next?.id ?? null,
    nextActionTypeId: next?.typeId ?? null,
  };
}

/** An open lead must always have a next step; closed leads never need one. */
export function needsNextStep(lead: Pick<Lead, "status" | "nextFollowUpAt">) {
  return !CLOSED_LEAD_STATUSES.includes(lead.status) && !lead.nextFollowUpAt;
}

export type ActionInput = {
  typeId: string;
  at: Date;
  durationMinutes: number;
  assigneeEmployeeId: string | null;
  location: string;
  note: string;
};

export type ActionInputError = "TYPE" | "WHEN";

/** Validates the "next step" form sent by the browser. */
export function readActionInput(
  raw: unknown,
  lists: LeadLists,
  fallbackAssignee: string | null,
): { ok: true; input: ActionInput; kind: LeadActionKind } | { ok: false; error: ActionInputError } {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const typeId = str(data.typeId).trim();
  const type = findListItem(lists, "actionTypes", typeId);
  if (!type) return { ok: false, error: "TYPE" };
  const at = toDate(data.at);
  if (!at) return { ok: false, error: "WHEN" };
  const kind = type.kind ?? "OTHER";
  const rawDuration = typeof data.durationMinutes === "number" ? data.durationMinutes : Number(data.durationMinutes);
  const durationMinutes = isMeetingKind(kind)
    ? Math.min(Math.max(Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 60, 5), 12 * 60)
    : 0;
  const assignee = typeof data.assigneeEmployeeId === "string" ? data.assigneeEmployeeId.trim() : "";
  return {
    ok: true,
    kind,
    input: {
      typeId,
      at,
      durationMinutes,
      assigneeEmployeeId: assignee || fallbackAssignee,
      location: str(data.location).trim().slice(0, 300),
      note: str(data.note).trim().slice(0, 2000),
    },
  };
}

// ---------------------------------------------------------------- maps & agenda

export function wazeLink(address: string) {
  return `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes`;
}

export function mapsLink(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function actionDate(action: Pick<LeadAction, "at">, timeZone = DEFAULT_TIMEZONE) {
  return action.at ? dateTimeInZone(action.at, timeZone)?.date ?? "" : "";
}

export function actionTime(action: Pick<LeadAction, "at">, timeZone = DEFAULT_TIMEZONE) {
  return action.at ? dateTimeInZone(action.at, timeZone)?.time ?? "" : "";
}

export type AgendaCounts = { calls: number; meetings: number; missed: number; done: number; other: number };

/** Cards above the agenda: calls / meetings still to do, missed and done. */
export function agendaCounts(actions: LeadAction[], now: Date): AgendaCounts {
  const counts: AgendaCounts = { calls: 0, meetings: 0, missed: 0, done: 0, other: 0 };
  for (const action of actions) {
    const state = actionState(action, now);
    if (state === "MISSED") counts.missed += 1;
    else if (state === "DONE") counts.done += 1;
    else if (state === "PLANNED") {
      if (isMeetingKind(action.kind)) counts.meetings += 1;
      else if (action.kind === "CALL") counts.calls += 1;
      else counts.other += 1;
    }
  }
  return counts;
}

/** Today's list: missed first, then by time. Cancelled actions are left out. */
export function sortAgendaDay(actions: LeadAction[], now: Date) {
  return actions
    .filter((action) => action.status !== "CANCELLED")
    .sort((left, right) => {
      const leftMissed = actionState(left, now) === "MISSED" ? 0 : 1;
      const rightMissed = actionState(right, now) === "MISSED" ? 0 : 1;
      if (leftMissed !== rightMissed) return leftMissed - rightMissed;
      return (left.at?.getTime() ?? 0) - (right.at?.getTime() ?? 0);
    });
}

export type AgendaDayCount = { calls: number; meetings: number; other: number; missed: number; done: number };

/** Week / month boards: per day, how many calls and meetings. */
export function agendaByDay(actions: LeadAction[], now: Date, timeZone = DEFAULT_TIMEZONE) {
  const days = new Map<string, AgendaDayCount>();
  for (const action of actions) {
    if (action.status === "CANCELLED" || !action.at) continue;
    const date = actionDate(action, timeZone);
    const day = days.get(date) ?? { calls: 0, meetings: 0, other: 0, missed: 0, done: 0 };
    const state = actionState(action, now);
    if (isMeetingKind(action.kind)) day.meetings += 1;
    else if (action.kind === "CALL") day.calls += 1;
    else day.other += 1;
    if (state === "MISSED") day.missed += 1;
    if (state === "DONE") day.done += 1;
    days.set(date, day);
  }
  return days;
}

/** Agenda filters: owner and action type ("" = all). */
export function filterAgenda(actions: LeadAction[], filters: { employeeId?: string; typeId?: string }) {
  return actions.filter((action) => {
    if (filters.employeeId === "none" && action.assigneeEmployeeId) return false;
    if (filters.employeeId && filters.employeeId !== "none" && action.assigneeEmployeeId !== filters.employeeId) return false;
    if (filters.typeId && action.typeId !== filters.typeId) return false;
    return true;
  });
}

/**
 * What the notifications job sends for an action now: "reminder" in the 15 minutes before a
 * planned call / message (meetings have their own reminder), "missed" once its time passed.
 */
export function actionReminderDue(action: Pick<LeadAction, "status" | "at" | "durationMinutes" | "kind">, now: Date): "reminder" | "missed" | null {
  if (action.status !== "PLANNED" || !action.at) return null;
  if (actionState(action, now) === "MISSED") return "missed";
  const minutes = (action.at.getTime() - now.getTime()) / MINUTE;
  if (!isMeetingKind(action.kind) && minutes > 0 && minutes <= ACTION_REMINDER_MINUTES) return "reminder";
  return null;
}

import {
  CALL_OUTCOMES,
  CLOSED_LEAD_STATUSES,
  LEAD_ACTIVITY_TYPES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  UNREACHED_OUTCOMES,
  type CallOutcome,
  type Lead,
  type LeadActivity,
  type LeadActivityType,
  type LeadField,
  type LeadSource,
  type LeadStatus,
} from "@/types/lead";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Delay before the next try after the Nth call in a row that did not reach the lead. */
export const UNREACHED_RETRY_DELAYS_MS = [2 * HOUR, DAY, 2 * DAY, 3 * DAY] as const;

/** A NEW lead nobody called within this time is shown as "waiting too long". */
export const NEW_LEAD_STALE_MS = HOUR;

export function isClosedStatus(status: LeadStatus) {
  return CLOSED_LEAD_STATUSES.includes(status);
}

export function isUnreached(outcome: CallOutcome) {
  return UNREACHED_OUTCOMES.includes(outcome);
}

export function retryDelayFor(unreachedCount: number) {
  const index = Math.min(Math.max(unreachedCount, 1), UNREACHED_RETRY_DELAYS_MS.length) - 1;
  return UNREACHED_RETRY_DELAYS_MS[index];
}

/**
 * What changes on a lead after a call is logged.
 * - Not reached (no answer / busy / voicemail): status NO_ANSWER and an automatic
 *   callback time, so the lead comes back to the "call now" list by itself.
 * - Reached: the caller picks the new status and, optionally, a follow-up time.
 * - Wrong number: lead is closed as LOST.
 */
export function applyCallOutcome(
  lead: Pick<Lead, "status" | "callCount" | "unreachedCount">,
  input: {
    outcome: CallOutcome;
    now: Date;
    nextStatus?: LeadStatus | null;
    followUpAt?: Date | null;
  },
) {
  const callCount = lead.callCount + 1;

  if (isUnreached(input.outcome)) {
    const unreachedCount = lead.unreachedCount + 1;
    const keepStatus = isClosedStatus(lead.status) || lead.status === "MEETING" || lead.status === "INTERESTED";
    return {
      callCount,
      unreachedCount,
      status: keepStatus ? lead.status : ("NO_ANSWER" as LeadStatus),
      lastCallOutcome: input.outcome,
      lastCallAt: input.now,
      nextFollowUpAt: input.followUpAt ?? new Date(input.now.getTime() + retryDelayFor(unreachedCount)),
    };
  }

  if (input.outcome === "WRONG_NUMBER") {
    return {
      callCount,
      unreachedCount: lead.unreachedCount,
      status: "LOST" as LeadStatus,
      lastCallOutcome: input.outcome,
      lastCallAt: input.now,
      nextFollowUpAt: null,
    };
  }

  const status: LeadStatus =
    input.nextStatus ?? (lead.status === "NEW" || lead.status === "NO_ANSWER" ? "FOLLOW_UP" : lead.status);
  return {
    callCount,
    unreachedCount: 0,
    status,
    lastCallOutcome: input.outcome,
    lastCallAt: input.now,
    nextFollowUpAt: isClosedStatus(status) ? null : input.followUpAt ?? null,
  };
}

export type LeadBucket = "new" | "due" | "scheduled" | "open" | "closed";

export function leadBucket(lead: Pick<Lead, "status" | "callCount" | "nextFollowUpAt">, now: Date): LeadBucket {
  if (isClosedStatus(lead.status)) return "closed";
  if (lead.status === "NEW" && lead.callCount === 0) return "new";
  if (lead.nextFollowUpAt && lead.nextFollowUpAt.getTime() <= now.getTime()) return "due";
  if (lead.nextFollowUpAt) return "scheduled";
  return "open";
}

/** Leads someone should call now: never called + callbacks whose time has come. */
export function needsCallNow(lead: Pick<Lead, "status" | "callCount" | "nextFollowUpAt">, now: Date) {
  const bucket = leadBucket(lead, now);
  return bucket === "new" || bucket === "due";
}

export function isStaleNewLead(lead: Pick<Lead, "status" | "callCount" | "createdAt">, now: Date) {
  return lead.status === "NEW" && lead.callCount === 0 && Boolean(lead.createdAt) &&
    now.getTime() - lead.createdAt!.getTime() > NEW_LEAD_STALE_MS;
}

/** Order for the "call now" list: overdue callbacks first (oldest first), then new leads (oldest first). */
export function compareCallQueue(left: Lead, right: Lead) {
  const leftTime = (left.nextFollowUpAt ?? left.createdAt)?.getTime() ?? 0;
  const rightTime = (right.nextFollowUpAt ?? right.createdAt)?.getTime() ?? 0;
  return leftTime - rightTime;
}

/** Israeli-friendly phone cleanup used for de-duplication and tel:/WhatsApp links. */
export function normalizePhone(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  return plus ? `+${digits}` : digits;
}

/** International format without "+" for wa.me links (05X… → 9725X…). */
export function whatsappNumber(phone: string) {
  const normalized = normalizePhone(phone).replace(/^\+/, "");
  if (normalized.startsWith("0")) return `972${normalized.slice(1)}`;
  return normalized;
}

/** Category / industry filter: "" = all, "none" = leads without a value. */
export function matchesListFilter(value: string | null, filter: string) {
  if (!filter) return true;
  if (filter === "none") return !value;
  return value === filter;
}

export function matchesLeadSearch(lead: Pick<Lead, "name" | "phone" | "email" | "interest" | "campaignName">, query: string) {
  const value = query.trim().toLowerCase();
  if (!value) return true;
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 3 && normalizePhone(lead.phone).includes(digits)) return true;
  return [lead.name, lead.email, lead.interest, lead.campaignName].some((field) => field.toLowerCase().includes(value));
}

// ---------------------------------------------------------------- conversion

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as { toDate: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function nullableStr(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function num(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function fields(value: unknown): LeadField[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({ name: str((item as LeadField)?.name), value: str((item as LeadField)?.value) }))
    .filter((item) => item.name);
}

/** Works for Firestore Admin data, client data and JSON (ISO date strings). */
export function toLead(id: string, data: Record<string, unknown>): Lead {
  return {
    id,
    businessId: str(data.businessId),
    name: str(data.name),
    phone: str(data.phone),
    email: str(data.email),
    source: oneOf<LeadSource>(data.source, LEAD_SOURCES, "OTHER"),
    status: oneOf<LeadStatus>(data.status, LEAD_STATUSES, "NEW"),
    interest: str(data.interest),
    notes: str(data.notes),
    assignedEmployeeId: nullableStr(data.assignedEmployeeId),
    metaLeadId: nullableStr(data.metaLeadId),
    metaPageId: nullableStr(data.metaPageId),
    metaFormId: nullableStr(data.metaFormId),
    campaignName: str(data.campaignName),
    adName: str(data.adName),
    formName: str(data.formName),
    metaPlatform: str(data.metaPlatform),
    extraFields: fields(data.extraFields),
    callCount: num(data.callCount),
    unreachedCount: num(data.unreachedCount),
    lastCallAt: toDate(data.lastCallAt),
    lastCallOutcome: data.lastCallOutcome ? oneOf<CallOutcome>(data.lastCallOutcome, CALL_OUTCOMES, "NO_ANSWER") : null,
    nextFollowUpAt: toDate(data.nextFollowUpAt),
    nextActionId: nullableStr(data.nextActionId),
    nextActionTypeId: nullableStr(data.nextActionTypeId),
    categoryId: nullableStr(data.categoryId),
    industryId: nullableStr(data.industryId),
    lostReason: str(data.lostReason),
    lostReasonId: nullableStr(data.lostReasonId),
    estimatedValue: typeof data.estimatedValue === "number" && Number.isFinite(data.estimatedValue) && data.estimatedValue >= 0 ? data.estimatedValue : null,
    clientId: nullableStr(data.clientId),
    convertedAt: toDate(data.convertedAt),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function toLeadActivity(id: string, data: Record<string, unknown>): LeadActivity {
  return {
    id,
    type: oneOf<LeadActivityType>(data.type, LEAD_ACTIVITY_TYPES, "NOTE"),
    outcome: data.outcome ? oneOf<CallOutcome>(data.outcome, CALL_OUTCOMES, "NO_ANSWER") : null,
    status: data.status ? oneOf<LeadStatus>(data.status, LEAD_STATUSES, "NEW") : null,
    note: str(data.note),
    actionId: nullableStr(data.actionId),
    actionTypeId: nullableStr(data.actionTypeId),
    actionAt: toDate(data.actionAt),
    byUserId: nullableStr(data.byUserId),
    byName: str(data.byName),
    createdAt: toDate(data.createdAt),
  };
}

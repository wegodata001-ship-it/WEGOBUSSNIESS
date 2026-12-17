export const LEAD_STATUSES = [
  "NEW",
  "NO_ANSWER",
  "FOLLOW_UP",
  "INTERESTED",
  "MEETING",
  "WON",
  "LOST",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Statuses where the lead is finished and no longer needs calls. */
export const CLOSED_LEAD_STATUSES: readonly LeadStatus[] = ["WON", "LOST"];

export const LEAD_SOURCES = ["META", "WEBSITE", "PHONE", "WHATSAPP", "REFERRAL", "OTHER"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const CALL_OUTCOMES = ["ANSWERED", "NO_ANSWER", "BUSY", "VOICEMAIL", "WRONG_NUMBER"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** Outcomes that mean "we did not reach the person" → goes back to the callback queue. */
export const UNREACHED_OUTCOMES: readonly CallOutcome[] = ["NO_ANSWER", "BUSY", "VOICEMAIL"];

export type LeadField = { name: string; value: string };

export type Lead = {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  email: string;
  source: LeadSource;
  status: LeadStatus;
  interest: string;
  notes: string;
  assignedEmployeeId: string | null;
  /** Meta Lead Ads details (empty for manual leads). */
  metaLeadId: string | null;
  metaPageId: string | null;
  metaFormId: string | null;
  campaignName: string;
  adName: string;
  formName: string;
  /** "facebook" / "instagram" for Meta leads, "" otherwise. */
  metaPlatform: string;
  extraFields: LeadField[];
  /** Call tracking */
  callCount: number;
  unreachedCount: number;
  lastCallAt: Date | null;
  lastCallOutcome: CallOutcome | null;
  nextFollowUpAt: Date | null;
  /** The planned follow-up action that nextFollowUpAt points to (null for old leads). */
  nextActionId: string | null;
  nextActionTypeId: string | null;
  /** Values from the business lead lists (null = "ללא"). */
  categoryId: string | null;
  industryId: string | null;
  lostReason: string;
  /** "סיבת אי-המרה" from the business list (null = not set). */
  lostReasonId: string | null;
  /** Optional estimated deal value (₪). */
  estimatedValue: number | null;
  /** Set when the lead was turned into a client ("הפיכה ללקוח"). */
  clientId: string | null;
  convertedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export const LEAD_ACTIVITY_TYPES = [
  "CREATED",
  "CALL",
  "NOTE",
  "STATUS",
  "ASSIGN",
  "ACTION_PLANNED",
  "ACTION_DONE",
  "ACTION_CANCELLED",
  "ACTION_UPDATED",
  "CONVERTED",
] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

export type LeadActivity = {
  id: string;
  type: LeadActivityType;
  outcome: CallOutcome | null;
  status: LeadStatus | null;
  note: string;
  /** For ACTION_* entries: which action, its type and its planned time. */
  actionId: string | null;
  actionTypeId: string | null;
  actionAt: Date | null;
  byUserId: string | null;
  byName: string;
  createdAt: Date | null;
};

// ---------------------------------------------------------------- follow-up actions

/** How an action type behaves. Meeting kinds also create a meeting in the meetings module. */
export const LEAD_ACTION_KINDS = ["CALL", "MEETING_OFFICE", "MEETING_SITE", "MEETING_ZOOM", "WHATSAPP", "QUOTE", "OTHER"] as const;
export type LeadActionKind = (typeof LEAD_ACTION_KINDS)[number];
export const MEETING_ACTION_KINDS: readonly LeadActionKind[] = ["MEETING_OFFICE", "MEETING_SITE", "MEETING_ZOOM"];

export const LEAD_ACTION_STATUSES = ["PLANNED", "DONE", "CANCELLED"] as const;
export type LeadActionStatus = (typeof LEAD_ACTION_STATUSES)[number];
/** What the UI shows: MISSED = still planned but its time has passed. */
export type LeadActionState = LeadActionStatus | "MISSED";

export type LeadAction = {
  id: string;
  leadId: string;
  typeId: string;
  kind: LeadActionKind;
  at: Date | null;
  durationMinutes: number;
  assigneeEmployeeId: string | null;
  location: string;
  note: string;
  status: LeadActionStatus;
  doneAt: Date | null;
  doneNote: string;
  meetingId: string | null;
  /** True for an old lead's nextFollowUpAt shown as a "call" action (no document yet). */
  legacy: boolean;
  createdByUserId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

// ---------------------------------------------------------------- business lists

export const LEAD_LIST_NAMES = ["categories", "industries", "actionTypes", "lostReasons"] as const;
export type LeadListName = (typeof LEAD_LIST_NAMES)[number];

export type LeadListItem = {
  id: string;
  /** Empty for a built-in value that was never renamed: the UI shows its translated name. */
  label: string;
  active: boolean;
  builtin: boolean;
  /** Only for action types. */
  kind?: LeadActionKind;
};

export type LeadLists = Record<LeadListName, LeadListItem[]>;

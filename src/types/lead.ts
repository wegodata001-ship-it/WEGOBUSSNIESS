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
  lostReason: string;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export const LEAD_ACTIVITY_TYPES = ["CREATED", "CALL", "NOTE", "STATUS", "ASSIGN"] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

export type LeadActivity = {
  id: string;
  type: LeadActivityType;
  outcome: CallOutcome | null;
  status: LeadStatus | null;
  note: string;
  byUserId: string | null;
  byName: string;
  createdAt: Date | null;
};

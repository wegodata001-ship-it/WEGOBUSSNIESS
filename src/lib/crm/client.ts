"use client";

import { sanitizeLeadLists, toLeadAction } from "@/lib/crm/lead-actions";
import type { DailySummary, LeadAnalytics } from "@/lib/crm/lead-report";
import { toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import type {
  CallOutcome,
  Lead,
  LeadAction,
  LeadActionKind,
  LeadActivity,
  LeadListName,
  LeadLists,
  LeadStatus,
} from "@/types/lead";

export type LeadsAccess = { viewAll: boolean; manage: boolean; employeeId: string | null };

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok || payload.error) return { ok: false, error: payload.error || "LOAD_FAILED" };
    return { ok: true, data: payload };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

export async function fetchLeads(businessId: string) {
  const result = await call<{ data: Record<string, unknown>[]; access: LeadsAccess }>(
    `/api/business/leads?businessId=${encodeURIComponent(businessId)}`,
  );
  if (!result.ok) return result;
  return {
    ok: true as const,
    leads: result.data.data.map((item) => toLead(String(item.id), item)),
    access: result.data.access,
  };
}

export async function fetchLeadDetail(businessId: string, leadId: string) {
  const result = await call<{ data: { lead: Record<string, unknown>; activity: Record<string, unknown>[]; actions?: Record<string, unknown>[] } }>(
    `/api/business/leads/${encodeURIComponent(leadId)}?businessId=${encodeURIComponent(businessId)}`,
  );
  if (!result.ok) return result;
  return {
    ok: true as const,
    lead: toLead(leadId, result.data.data.lead),
    activity: result.data.data.activity.map((item) => toLeadActivity(String(item.id), item)) as LeadActivity[],
    actions: (result.data.data.actions ?? []).map((item) => toLeadAction(String(item.id), item)),
  };
}

export function createLeadRequest(businessId: string, input: Partial<Lead>) {
  return call<{ id: string }>("/api/business/leads", {
    method: "POST",
    body: JSON.stringify({ businessId, ...input }),
  });
}

export function updateLeadRequest(businessId: string, leadId: string, patch: Record<string, unknown>) {
  return call<{ id: string }>(`/api/business/leads/${encodeURIComponent(leadId)}`, {
    method: "PATCH",
    body: JSON.stringify({ businessId, ...patch }),
  });
}

export function deleteLeadRequest(businessId: string, leadId: string) {
  return call<{ id: string }>(
    `/api/business/leads/${encodeURIComponent(leadId)}?businessId=${encodeURIComponent(businessId)}`,
    { method: "DELETE" },
  );
}

export function logCallRequest(
  businessId: string,
  leadId: string,
  input: {
    outcome: CallOutcome;
    note?: string;
    nextStatus?: LeadStatus | null;
    followUpAt?: string | null;
    /** The planned call this log closes (from the agenda). */
    actionId?: string | null;
    nextStep?: NextStepPayload | null;
  },
) {
  return call<{ status: LeadStatus; nextFollowUpAt: string | null; nextError: string | null }>(
    `/api/business/leads/${encodeURIComponent(leadId)}/calls`,
    { method: "POST", body: JSON.stringify({ businessId, ...input }) },
  );
}

export function addNoteRequest(businessId: string, leadId: string, note: string) {
  return call<{ id: string }>(`/api/business/leads/${encodeURIComponent(leadId)}/notes`, {
    method: "POST",
    body: JSON.stringify({ businessId, note }),
  });
}

// ---------------------------------------------------------------- follow-up actions

/** The "next step" form as sent to the server. */
export type NextStepPayload = {
  typeId: string;
  at: string;
  durationMinutes?: number;
  assigneeEmployeeId?: string | null;
  location?: string;
  note?: string;
};

export function createActionRequest(businessId: string, leadId: string, step: NextStepPayload) {
  return call<{ id: string; meetingId: string | null }>(`/api/business/leads/${encodeURIComponent(leadId)}/actions`, {
    method: "POST",
    body: JSON.stringify({ businessId, ...step }),
  });
}

export function changeActionRequest(
  businessId: string,
  leadId: string,
  actionId: string,
  input: { op: "done"; note?: string; next?: NextStepPayload | null } | { op: "cancel"; note?: string } | { op: "update"; action: Partial<NextStepPayload> },
) {
  return call<{ id: string; nextId: string | null }>(
    `/api/business/leads/${encodeURIComponent(leadId)}/actions/${encodeURIComponent(actionId)}`,
    { method: "PATCH", body: JSON.stringify({ businessId, ...input }) },
  );
}

export type AgendaLead = Pick<Lead, "id" | "name" | "phone" | "status" | "assignedEmployeeId">;

export async function fetchAgenda(businessId: string, from: Date, to: Date, mine = false) {
  const params = new URLSearchParams({ businessId, from: from.toISOString(), to: to.toISOString() });
  if (mine) params.set("mine", "1");
  const result = await call<{ data: Record<string, unknown>[]; leads: AgendaLead[]; viewAll: boolean }>(`/api/business/leads/agenda?${params}`);
  if (!result.ok) return result;
  return {
    ok: true as const,
    actions: result.data.data.map((item) => toLeadAction(String(item.id), item)) as LeadAction[],
    leads: result.data.leads,
    viewAll: result.data.viewAll,
  };
}

function reviveSummary(raw: DailySummary): DailySummary {
  return {
    ...raw,
    leads: raw.leads.map((row) => ({
      ...row,
      entries: row.entries.map((entry) => toLeadActivity(String(entry.id), entry as unknown as Record<string, unknown>)),
    })),
  };
}

export type LeadReport = { timezone: string; truncated: boolean; summary: DailySummary; analytics: LeadAnalytics; actions: LeadAction[] };

export async function fetchLeadReport(businessId: string, from: string, to: string, employeeId = ""): Promise<{ ok: true; report: LeadReport } | { ok: false; error: string }> {
  const params = new URLSearchParams({ businessId, from, to });
  if (employeeId) params.set("employeeId", employeeId);
  const result = await call<{ data: LeadReport & { actions: Record<string, unknown>[] } }>(`/api/business/leads/report?${params}`);
  if (!result.ok) return result;
  const data = result.data.data;
  return {
    ok: true,
    report: {
      timezone: data.timezone,
      truncated: data.truncated,
      summary: reviveSummary(data.summary),
      analytics: data.analytics,
      actions: data.actions.map((item) => toLeadAction(String(item.id), item)),
    },
  };
}

// ---------------------------------------------------------------- lists

export async function fetchLeadLists(businessId: string) {
  const result = await call<{ data: unknown; canEdit: boolean }>(`/api/business/leads/lists?businessId=${encodeURIComponent(businessId)}`);
  if (!result.ok) return result;
  return { ok: true as const, lists: sanitizeLeadLists(result.data.data), canEdit: result.data.canEdit };
}

export type LeadListChange =
  | { op: "add"; list: LeadListName; label: string; kind?: LeadActionKind }
  | { op: "rename"; list: LeadListName; id: string; label: string }
  | { op: "toggle"; list: LeadListName; id: string; active: boolean }
  | { op: "kind"; list: "actionTypes"; id: string; kind: LeadActionKind }
  | { op: "delete"; list: LeadListName; id: string };

export async function changeLeadListRequest(businessId: string, change: LeadListChange): Promise<{ ok: true; id: string; lists: LeadLists } | { ok: false; error: string }> {
  const result = await call<{ id: string; data: unknown }>("/api/business/leads/lists", {
    method: "POST",
    body: JSON.stringify({ businessId, ...change }),
  });
  if (!result.ok) return result;
  return { ok: true, id: result.data.id, lists: sanitizeLeadLists(result.data.data) };
}

export type MetaStatus = {
  verifyToken: boolean;
  appSecret: boolean;
  pageAccessToken: boolean;
  ready: boolean;
  connectedToThisBusiness: boolean;
};

export async function fetchMetaStatus(businessId: string) {
  const result = await call<{ data: MetaStatus }>(`/api/business/leads/meta-sync?businessId=${encodeURIComponent(businessId)}`);
  return result.ok ? result.data.data : null;
}

export function runMetaSync(businessId: string, days = 30) {
  return call<{ imported: number; repaired: number; scanned: number }>("/api/business/leads/meta-sync", {
    method: "POST",
    body: JSON.stringify({ businessId, days }),
  });
}

/** "2026-12-10T14:30" for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInputValue(date: Date | null) {
  if (!date) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInputValue(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function followUpPreset(kind: "hour" | "tomorrow" | "twoDays" | "week", now = new Date()) {
  const date = new Date(now);
  if (kind === "hour") return new Date(now.getTime() + 60 * 60 * 1000);
  date.setDate(date.getDate() + (kind === "tomorrow" ? 1 : kind === "twoDays" ? 2 : 7));
  date.setHours(10, 0, 0, 0);
  return date;
}

// ---------------------------------------------------------------- "הפיכה ללקוח"

export type SimilarClient = { id: string; name: string; phone: string | null; taxId: string | null; email: string | null; reasons: Array<"PHONE" | "TAX_ID" | "NAME"> };

export async function fetchSimilarClients(businessId: string, input: { name?: string; phone?: string; taxId?: string }) {
  const params = new URLSearchParams({ businessId, name: input.name ?? "", phone: input.phone ?? "", taxId: input.taxId ?? "" });
  const result = await call<{ data: SimilarClient[] }>(`/api/business/leads/similar-clients?${params}`);
  return result.ok ? result.data.data : [];
}

export type ConvertResult =
  | { ok: true; clientId: string; clientName: string; projectId: string | null; taskIds: string[]; taskErrors: string[]; documentId: string | null; needsManagerReview: boolean }
  | { ok: false; error: string; matches?: SimilarClient[]; clientId?: string };

/** Sends the wizard (and the quote file, if one was picked) in one request. */
export async function convertLeadRequest(businessId: string, leadId: string, payload: Record<string, unknown>, file: File | null): Promise<ConvertResult> {
  const form = new FormData();
  form.set("businessId", businessId);
  form.set("payload", JSON.stringify(payload));
  if (file) form.set("file", file);
  try {
    const response = await fetch(`/api/business/leads/${encodeURIComponent(leadId)}/convert`, { method: "POST", credentials: "include", body: form });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || data.error) {
      return { ok: false, error: String(data.error || "SAVE_FAILED"), matches: data.matches as SimilarClient[] | undefined, clientId: data.clientId as string | undefined };
    }
    return data as ConvertResult;
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

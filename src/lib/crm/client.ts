"use client";

import { toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import type { CallOutcome, Lead, LeadActivity, LeadStatus } from "@/types/lead";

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
  const result = await call<{ data: { lead: Record<string, unknown>; activity: Record<string, unknown>[] } }>(
    `/api/business/leads/${encodeURIComponent(leadId)}?businessId=${encodeURIComponent(businessId)}`,
  );
  if (!result.ok) return result;
  return {
    ok: true as const,
    lead: toLead(leadId, result.data.data.lead),
    activity: result.data.data.activity.map((item) => toLeadActivity(String(item.id), item)) as LeadActivity[],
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
  input: { outcome: CallOutcome; note?: string; nextStatus?: LeadStatus | null; followUpAt?: string | null },
) {
  return call<{ status: LeadStatus; nextFollowUpAt: string | null }>(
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

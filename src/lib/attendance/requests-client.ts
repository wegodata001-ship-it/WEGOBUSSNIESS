"use client";

import { ATTENDANCE_REQUEST_STATUSES, type AttendanceRequest, type AttendanceRequestStatus, type Workplace } from "@/types/work-hours";

function readRequest(raw: Record<string, unknown>): AttendanceRequest {
  const date = (value: unknown) => (typeof value === "string" && value ? new Date(value) : null);
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id: str(raw.id),
    businessId: str(raw.businessId),
    employeeId: str(raw.employeeId),
    userId: str(raw.userId),
    date: str(raw.date),
    startTime: str(raw.startTime),
    endTime: str(raw.endTime),
    workplace: (str(raw.workplace) || "OFFICE") as Workplace,
    reason: str(raw.reason),
    status: ATTENDANCE_REQUEST_STATUSES.includes(raw.status as AttendanceRequestStatus) ? (raw.status as AttendanceRequestStatus) : "PENDING",
    reviewedByUserId: str(raw.reviewedByUserId) || null,
    reviewedAt: date(raw.reviewedAt),
    reviewNote: str(raw.reviewNote),
    sessionId: str(raw.sessionId) || null,
    createdAt: date(raw.createdAt),
    updatedAt: date(raw.updatedAt),
  };
}

async function call(url: string, init?: RequestInit) {
  try {
    const response = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || payload.error) return { ok: false as const, error: String(payload.error || "LOAD_FAILED") };
    return { ok: true as const, payload };
  } catch {
    return { ok: false as const, error: "NETWORK" };
  }
}

export async function fetchAttendanceRequests(businessId: string, scope: "mine" | "all") {
  const params = new URLSearchParams({ businessId });
  if (scope === "all") params.set("scope", "all");
  const result = await call(`/api/attendance/requests?${params}`);
  if (!result.ok) return result;
  const list = Array.isArray(result.payload.requests) ? (result.payload.requests as Record<string, unknown>[]) : [];
  const counted = Array.isArray(result.payload.countedFromTasks) ? (result.payload.countedFromTasks as unknown[]).filter((id): id is string => typeof id === "string") : [];
  return {
    ok: true as const,
    requests: list.map(readRequest),
    pendingCount: Number(result.payload.pendingCount ?? 0),
    /** Ids of pending requests for days that already count "by the tasks" (before the clock start). */
    countedFromTasks: counted,
  };
}

export type AttendanceRequestForm = {
  date: string;
  startTime: string;
  endTime: string;
  workplace: Workplace;
  reason: string;
};

export async function createAttendanceRequestCall(businessId: string, form: AttendanceRequestForm) {
  const result = await call("/api/attendance/requests", { method: "POST", body: JSON.stringify({ businessId, action: "create", ...form }) });
  if (!result.ok) return result;
  return { ok: true as const, request: readRequest(result.payload.request as Record<string, unknown>) };
}

export async function reviewAttendanceRequestCall(businessId: string, requestId: string, action: "approve" | "reject", note: string) {
  const result = await call("/api/attendance/requests", { method: "POST", body: JSON.stringify({ businessId, action, requestId, note }) });
  if (!result.ok) return result;
  return { ok: true as const, request: readRequest(result.payload.request as Record<string, unknown>) };
}

export type BulkDayForm = { date: string; startTime: string; endTime: string; workplace: Workplace };
export type BulkCreateOutcome = { date: string; ok: true; request: AttendanceRequest } | { date: string; ok: false; error: string };

/** One separate request per day, one reason for all ("complete attendance from tasks"). */
export async function createAttendanceRequestsCall(businessId: string, days: BulkDayForm[], reason: string) {
  const result = await call("/api/attendance/requests", { method: "POST", body: JSON.stringify({ businessId, action: "createMany", days, reason }) });
  if (!result.ok) return result;
  const list = Array.isArray(result.payload.results) ? (result.payload.results as Record<string, unknown>[]) : [];
  return {
    ok: true as const,
    results: list.map((item): BulkCreateOutcome => (item.ok
      ? { date: String(item.date ?? ""), ok: true, request: readRequest(item.request as Record<string, unknown>) }
      : { date: String(item.date ?? ""), ok: false, error: String(item.error ?? "generic") })),
  };
}

export type BulkApproveOutcome = { requestId: string; ok: true; request: AttendanceRequest } | { requestId: string; ok: false; error: string };

/** "Approve selected" (managers): each request is approved on its own, like a single approval. */
export async function approveAttendanceRequestsCall(businessId: string, requestIds: string[]) {
  const result = await call("/api/attendance/requests", { method: "POST", body: JSON.stringify({ businessId, action: "approveMany", requestIds }) });
  if (!result.ok) return result;
  const list = Array.isArray(result.payload.results) ? (result.payload.results as Record<string, unknown>[]) : [];
  return {
    ok: true as const,
    results: list.map((item): BulkApproveOutcome => (item.ok
      ? { requestId: String(item.requestId ?? ""), ok: true, request: readRequest(item.request as Record<string, unknown>) }
      : { requestId: String(item.requestId ?? ""), ok: false, error: String(item.error ?? "generic") })),
  };
}

"use client";

import type { TaskSlot } from "@/lib/attendance/task-days";
import { sanitizeClockStarts } from "@/lib/attendance/clock-start";
import { toWorkLog, toWorkLogHistoryItem } from "@/lib/work-log/rules";
import type { WorkLog, WorkLogEntry, WorkLogStatus } from "@/types/work-log";

export type { DayAttendance } from "@/lib/work-log/server";
import type { DayAttendance } from "@/lib/work-log/server";

export type TimerSuggestion = {
  sessionId: string;
  taskId: string;
  taskTitle: string;
  projectId: string | null;
  projectName: string;
  clientName: string;
  startTime: string;
  endTime: string | null;
  minutes: number;
};

import type { PickerClient, PickerTask } from "@/lib/work-log/server";

// Type-only: the shapes come from the server module, nothing of it is bundled.
export type { PickerClient, PickerProject, PickerTask } from "@/lib/work-log/server";

export type OwnLogState = {
  today: string;
  date: string;
  log: WorkLog | null;
  editable: boolean;
  attendance: DayAttendance;
  timers: TimerSuggestion[];
  reminderDate: string | null;
  days: Array<{ date: string; status: WorkLogStatus }>;
  /** First day with a work session or log entry; null when there is none yet. */
  firstActivityDate?: string | null;
};

type FailureBody = { log?: Record<string, unknown>; problems?: Array<{ id: string; problem: string }> };

type CallResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number; data: FailureBody };

async function call<T>(url: string, init?: RequestInit): Promise<CallResult<T>> {
  try {
    const response = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok || payload.error) {
      return { ok: false, error: payload.error || "LOAD_FAILED", status: response.status, data: payload as FailureBody };
    }
    return { ok: true, data: payload };
  } catch {
    return { ok: false, error: "NETWORK", status: 0, data: {} };
  }
}

function readLog(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  return toWorkLog(String(data.id ?? ""), data);
}

export async function fetchOwnLog(businessId: string, date: string | null) {
  const params = new URLSearchParams({ businessId });
  if (date) params.set("date", date);
  const result = await call<Omit<OwnLogState, "log"> & { log: Record<string, unknown> | null }>(`/api/business/work-logs/me?${params}`);
  if (!result.ok) return { ok: false as const, error: result.error };
  return { ok: true as const, state: { ...result.data, log: readLog(result.data.log), timers: result.data.timers ?? [], days: result.data.days ?? [] } as OwnLogState };
}

export type SavePayload = {
  businessId: string;
  date: string;
  entries: WorkLogEntry[];
  deletedIds: string[];
  baseVersion: number;
};

export type SaveOutcome =
  | { ok: true; log: WorkLog; conflict: boolean }
  | { ok: false; error: string; log: WorkLog | null; problems: Array<{ id: string; problem: string }> };

function toOutcome(result: CallResult<{ log: Record<string, unknown>; conflict?: boolean }>): SaveOutcome {
  if (result.ok) return { ok: true, log: readLog(result.data.log)!, conflict: Boolean(result.data.conflict) };
  return { ok: false, error: result.error, log: readLog(result.data.log), problems: result.data.problems ?? [] };
}

/** Draft autosave. keepalive lets the request finish while the page is closing. */
export async function saveDraftRequest(payload: SavePayload, options: { keepalive?: boolean } = {}) {
  return toOutcome(await call("/api/business/work-logs/me", {
    method: "PUT",
    body: JSON.stringify(payload),
    keepalive: options.keepalive,
  }));
}

export async function saveFinalRequest(payload: SavePayload) {
  return toOutcome(await call("/api/business/work-logs/me", {
    method: "POST",
    body: JSON.stringify({ ...payload, action: "save" }),
  }));
}

export async function dismissReminderRequest(businessId: string, date: string) {
  return call("/api/business/work-logs/me", {
    method: "POST",
    body: JSON.stringify({ businessId, date, action: "dismissReminder" }),
  });
}

export async function fetchPickers(businessId: string) {
  const result = await call<{ clients: PickerClient[]; tasks: PickerTask[] }>(
    `/api/business/work-logs/pickers?businessId=${encodeURIComponent(businessId)}`,
  );
  if (!result.ok) return { ok: false as const, error: result.error };
  return { ok: true as const, clients: result.data.clients, tasks: result.data.tasks };
}

export async function fetchTeamLogs(businessId: string, from: string, to: string) {
  const params = new URLSearchParams({ businessId, from, to });
  const result = await call<{
    today: string;
    logs: Record<string, unknown>[];
    attendance: Record<string, DayAttendance>;
    reviewCount?: number;
    taskSlots?: TaskSlot[];
    clockStarts?: unknown;
  }>(`/api/business/work-logs?${params}`);
  if (!result.ok) return { ok: false as const, error: result.error };
  return {
    ok: true as const,
    today: result.data.today,
    logs: result.data.logs.map((item) => readLog(item)!).filter(Boolean),
    attendance: result.data.attendance,
    reviewCount: result.data.reviewCount ?? 0,
    taskSlots: Array.isArray(result.data.taskSlots) ? result.data.taskSlots : [],
    clockStarts: sanitizeClockStarts(result.data.clockStarts),
  };
}

export async function fetchLogHistory(businessId: string, logId: string) {
  const params = new URLSearchParams({ businessId, logId });
  const result = await call<{ items: Record<string, unknown>[] }>(`/api/business/work-logs/history?${params}`);
  if (!result.ok) return { ok: false as const, error: result.error };
  return { ok: true as const, items: result.data.items.map((item) => toWorkLogHistoryItem(String(item.id ?? ""), item)) };
}

/** Own logs in a range (hours report). */
export async function fetchOwnLogs(businessId: string, from: string, to: string) {
  const params = new URLSearchParams({ businessId, from, to });
  const result = await call<{ logs: Record<string, unknown>[]; taskSlots?: TaskSlot[]; clockStarts?: unknown }>(`/api/business/work-logs/mine?${params}`);
  if (!result.ok) return { ok: false as const, error: result.error };
  return {
    ok: true as const,
    logs: result.data.logs.map((item) => readLog(item)!).filter(Boolean),
    taskSlots: Array.isArray(result.data.taskSlots) ? result.data.taskSlots : [],
    clockStarts: sanitizeClockStarts(result.data.clockStarts),
  };
}

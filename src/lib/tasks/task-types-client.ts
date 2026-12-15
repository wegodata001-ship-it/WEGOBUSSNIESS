"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import type { MessageKey } from "@/lib/i18n/types";
import {
  DEFAULT_TASK_TYPES,
  isBuiltInTaskType,
  taskTypeName,
  type TaskTypeDef,
} from "@/lib/tasks/task-types";

type Entry = { types: TaskTypeDef[]; loaded: boolean };

// One list per business, shared by every field/tag on the page (no request per task row).
const cache = new Map<string, Entry>();
const pending = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

async function load(businessId: string, force = false) {
  if (!force && pending.has(businessId)) return pending.get(businessId);
  const run = (async () => {
    try {
      const response = await fetch(`/api/business/task-types?businessId=${encodeURIComponent(businessId)}`, { credentials: "include" });
      const payload = await response.json().catch(() => ({})) as { data?: TaskTypeDef[] };
      if (response.ok && Array.isArray(payload.data)) {
        cache.set(businessId, { types: payload.data, loaded: true });
        emit();
      }
    } catch {
      // Keep the starting list; the next page load tries again.
    }
  })();
  pending.set(businessId, run);
  return run;
}

export type TaskTypeChangeInput =
  | { action: "add"; name: string }
  | { action: "rename"; id: string; name: string }
  | { action: "setActive"; id: string; active: boolean }
  | { action: "remove"; id: string };

export async function changeTaskType(businessId: string, change: TaskTypeChangeInput) {
  const response = await fetch("/api/business/task-types", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ businessId, ...change }),
  });
  const payload = await response.json().catch(() => ({})) as { id?: string; data?: TaskTypeDef[]; error?: string };
  if (!response.ok || payload.error) return { ok: false as const, error: payload.error || "NETWORK" };
  if (Array.isArray(payload.data)) {
    cache.set(businessId, { types: payload.data, loaded: true });
    emit();
  }
  return { ok: true as const, id: payload.id ?? "" };
}

/** The business's task types (the starting list until the saved one arrives). */
export function useTaskTypes(businessId: string | null | undefined) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((value) => value + 1);
    listeners.add(listener);
    if (businessId && !cache.get(businessId)?.loaded) void load(businessId);
    return () => {
      listeners.delete(listener);
    };
  }, [businessId]);
  const reload = useCallback(async () => {
    if (businessId) await load(businessId, true);
  }, [businessId]);
  const entry = businessId ? cache.get(businessId) : undefined;
  return { types: entry?.types ?? DEFAULT_TASK_TYPES, loaded: Boolean(entry?.loaded), reload };
}

/** id → name in the current language ("" for no type). */
export function useTaskTypeName(businessId: string | null | undefined) {
  const { t } = useI18n();
  const { types } = useTaskTypes(businessId);
  return useCallback(
    (id: string | null | undefined) => taskTypeName(id, types, (key) => (isBuiltInTaskType(key) ? t(`taskType.${key}` as MessageKey) : "")),
    [t, types],
  );
}

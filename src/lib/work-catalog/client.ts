"use client";

import { useCallback, useEffect, useState } from "react";
import type { ClientType } from "@/lib/clients/client-types";
import type { ClientUsage, ClientUseKind } from "@/lib/clients/client-usage";
import { fetchPickers, type PickerClient, type PickerTask } from "@/lib/work-log/client";

type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string; name?: string; usedBy?: ClientUseKind[] };

async function post<T>(businessId: string, action: string, data: Record<string, unknown>): Promise<Outcome<T>> {
  try {
    const response = await fetch("/api/business/work-catalog", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, action, data }),
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: string; name?: string; usedBy?: ClientUseKind[] };
    if (!response.ok || payload.error) {
      return { ok: false, error: payload.error || "SAVE_FAILED", name: payload.name, usedBy: payload.usedBy };
    }
    return { ok: true, ...payload };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

export function createClientRequest(businessId: string, name: string, clientTypes: ClientType[] = []) {
  return post<{ id: string; name: string }>(businessId, "createClient", { name, clientTypes });
}

export function setClientTypesRequest(businessId: string, clientId: string, clientTypes: ClientType[]) {
  return post<{ id: string }>(businessId, "setClientTypes", { clientId, clientTypes });
}

export type ClientUsageRow = { clientId: string; name: string; usedBy: ClientUseKind[] };

/** Clients this person may fix / delete, with what still uses each. */
export function clientUsageRequest(businessId: string) {
  return post<{ clients: ClientUsageRow[]; canRenameEverywhere?: boolean }>(businessId, "clientUsage", {});
}

export type ClientRenameCounts = { oldName: string; newName: string; counts: ClientUsage; total: number };

/** How many records renaming the client will update (owner / manager) — nothing is written. */
export function clientRenamePreviewRequest(businessId: string, clientId: string, name: string) {
  return post<ClientRenameCounts>(businessId, "clientRenamePreview", { clientId, name });
}

/** Rename the client in every record that uses it (owner / manager). */
export function renameClientEverywhereRequest(businessId: string, clientId: string, name: string) {
  return post<ClientRenameCounts & { id: string; name: string }>(businessId, "renameClientEverywhere", { clientId, name });
}

export function updateClientRequest(businessId: string, clientId: string, name: string, clientTypes: ClientType[]) {
  return post<{ id: string; name: string; clientTypes: ClientType[] }>(businessId, "updateClient", { clientId, name, clientTypes });
}

export function createProjectRequest(businessId: string, input: { name: string; clientId: string | null; clientName: string }) {
  return post<{ id: string; name: string; needsManagerReview: boolean }>(businessId, "createProject", input);
}

export function approveProjectRequest(businessId: string, projectId: string) {
  return post<{ id: string }>(businessId, "approveProject", { projectId });
}

export function approveTaskRequest(businessId: string, taskId: string) {
  return post<{ id: string }>(businessId, "approveTask", { taskId });
}

/**
 * Clients (with types), their projects and the signed-in employee's open tasks —
 * the same list in the work log and in the task window.
 */
export function useWorkCatalog(businessId: string | null) {
  const [clients, setClients] = useState<PickerClient[]>([]);
  const [tasks, setTasks] = useState<PickerTask[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!businessId) return;
    const result = await fetchPickers(businessId);
    if (result.ok) {
      setClients(result.clients);
      setTasks(result.tasks);
    }
    setLoaded(true);
  }, [businessId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { clients, tasks, loaded, reload, setClients };
}

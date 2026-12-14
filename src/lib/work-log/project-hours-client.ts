"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProjectHours } from "@/lib/work-log/project-hours";

export type ProjectHoursState = Omit<ProjectHours, "byEmployee"> & {
  month: string;
  /** Null when the viewer may not see other people's logs. */
  byEmployee: ProjectHours["byEmployee"] | null;
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** One project's hours from the work log. `reload` re-reads them (e.g. after a new task). */
export function useProjectHours(businessId: string | null, projectId: string) {
  const [state, setState] = useState<ProjectHoursState | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!businessId || !projectId) return;
    const result = await getJson<ProjectHoursState>(
      `/api/business/projects/${encodeURIComponent(projectId)}/hours?businessId=${encodeURIComponent(businessId)}`,
    );
    setFailed(!result);
    if (result) setState(result);
  }, [businessId, projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { hours: state, failed, reload };
}

/** Minutes per project in the current month. Null until loaded (or when not allowed). */
export function useMonthProjectHours(businessId: string | null) {
  const [minutes, setMinutes] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!businessId) return;
    let active = true;
    void getJson<{ minutes: Record<string, number> }>(`/api/business/project-hours?businessId=${encodeURIComponent(businessId)}`)
      .then((result) => {
        if (active) setMinutes(result?.minutes ?? null);
      });
    return () => {
      active = false;
    };
  }, [businessId]);
  return minutes;
}

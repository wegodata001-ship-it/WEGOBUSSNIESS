"use client";

import { useCallback, useEffect, useState } from "react";
import type { ClientAnalysis, ProjectAnalysis } from "@/lib/projects/project-analysis";

type Money = { total: number; received: number; open: number };

export type ProjectAnalysisData = {
  project: { id: string; name: string; status: string; clientId: string | null; clientName: string; managerEmployeeId: string | null; startDate: string | null; dueDate: string | null; needsManagerReview: boolean };
  today: string;
  month: string;
  analysis: ProjectAnalysis;
  documents: { archive: number; quotes: number; systemFiles: number } | null;
  finance: Money | null;
};

export type ClientAnalysisData = {
  client: { id: string; name: string; assignedEmployeeIds: string[]; leadId: string | null };
  lead: { id: string; name: string; source: string; createdAt: string | null; convertedAt: string | null } | null;
  today: string;
  month: string;
  analysis: ClientAnalysis;
  documents: { archive: number; quotes: number } | null;
  finance: Money | null;
};

function useAnalysis<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      const response = await fetch(url, { credentials: "include", cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
      if (!response.ok || payload.error) {
        setError(payload.error || "LOAD_FAILED");
        setData(null);
      } else {
        setError("");
        setData(payload);
      }
    } catch {
      setError("NETWORK");
    }
    setLoading(false);
  }, [url]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);
  return { data, error, loading, reload: load };
}

export function useProjectAnalysis(businessId: string | null, projectId: string | null) {
  return useAnalysis<ProjectAnalysisData>(businessId && projectId ? `/api/business/projects/${encodeURIComponent(projectId)}/analysis?businessId=${encodeURIComponent(businessId)}` : null);
}

export function useClientAnalysis(businessId: string | null, clientId: string | null) {
  return useAnalysis<ClientAnalysisData>(businessId && clientId ? `/api/business/clients/${encodeURIComponent(clientId)}/analysis?businessId=${encodeURIComponent(businessId)}` : null);
}

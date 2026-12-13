"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Clock3, NotebookPen, Users } from "lucide-react";
import { HoursView } from "@/components/admin/hours-view";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { TeamWorkLogsView } from "@/components/work-log/team-work-logs-view";
import { WorkLogView } from "@/components/work-log/work-log-view";

type Tab = "hours" | "log" | "team";

/**
 * "Hours reports" page: the existing hours report stays the default tab;
 * the daily work log (own) and the team logs (managers) are tabs next to it.
 */
export function WorkHoursTabs() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { membership, can, isSuperAdmin } = useBusinessContext();
  const manager = isSuperAdmin || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canOwnLog = Boolean(membership?.employeeId) && (manager || can("workHours.viewOwn"));
  const canTeam = manager || can("workHours.viewAll");

  const tabs = [
    canOwnLog ? { id: "log" as const, label: t("workLog.tabMine"), icon: NotebookPen } : null,
    canTeam ? { id: "team" as const, label: t("workLog.tabTeam"), icon: Users } : null,
    { id: "hours" as const, label: t("workLog.tabHours"), icon: Clock3 },
  ].filter((item): item is { id: Tab; label: string; icon: typeof Clock3 } => item !== null);

  const requested = searchParams.get("tab");
  const tab: Tab = tabs.some((item) => item.id === requested) ? (requested as Tab) : "hours";
  const date = searchParams.get("date");

  function setParams(next: { tab?: Tab; date?: string | null }) {
    const params = new URLSearchParams(searchParams.toString());
    if (next.tab) {
      if (next.tab === "hours") params.delete("tab");
      else params.set("tab", next.tab);
      if (next.tab !== "log") params.delete("date");
    }
    if (next.date !== undefined) {
      if (next.date) params.set("date", next.date);
      else params.delete("date");
    }
    const qs = params.toString();
    router.replace(qs ? `/work-hours?${qs}` : "/work-hours", { scroll: false });
  }

  return (
    <div className="space-y-4">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={t("nav.hours")} className="flex gap-1 overflow-x-auto rounded-2xl border border-[var(--line)] bg-white p-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setParams({ tab: item.id })}
                className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-medium transition touch-manipulation ${
                  active ? "bg-[var(--brand-primary)] text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" /> {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <div role="tabpanel">
        {tab === "log" ? <WorkLogView key="log" initialDate={date} onDateChange={(next) => setParams({ date: next })} /> : null}
        {tab === "team" ? <TeamWorkLogsView /> : null}
        {tab === "hours" ? <HoursView /> : null}
      </div>
    </div>
  );
}

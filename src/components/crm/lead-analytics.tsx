"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { leadSourceKey } from "@/components/crm/lead-badges";
import { listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { localDate } from "@/components/crm/lead-agenda";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { Spinner } from "@/components/ui/spinner";
import { fetchLeadReport } from "@/lib/crm/client";
import { presetRange, REPORT_PRESETS, type GroupRow, type LeadAnalytics, type ReportPreset } from "@/lib/crm/lead-report";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { LeadSource } from "@/types/lead";

function hoursLabel(t: ReturnType<typeof useI18n>["t"], hours: number | null) {
  if (hours === null) return "—";
  if (hours < 48) return t("leadAnalytics.hours", { count: String(Math.round(hours * 10) / 10) });
  return t("leadAnalytics.days", { count: String(Math.round((hours / 24) * 10) / 10) });
}

export function LeadAnalyticsView({
  businessId,
  employees,
  onOpenLead,
}: {
  businessId: string;
  employees: Employee[];
  onOpenLead: (id: string) => void;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const today = localDate();
  const [preset, setPreset] = useState<ReportPreset>("month");
  const [custom, setCustom] = useState({ from: today, to: today });
  const [data, setData] = useState<LeadAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const range = presetRange(preset, today, custom);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchLeadReport(businessId, range.from, range.to);
    setLoading(false);
    if (!result.ok) {
      setError(true);
      return;
    }
    setError(false);
    setData(result.report.analytics);
  }, [businessId, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const employeeName = (id: string) => employees.find((item) => item.id === id)?.displayName ?? "";
  const none = t("leadList.none");
  const maxFunnel = Math.max(1, ...(data?.funnel.map((row) => row.count) ?? [1]));

  return (
    <div className="space-y-4" data-testid="lead-analytics">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
          {REPORT_PRESETS.map((item) => (
            <button
              key={item}
              type="button"
              data-testid={`analytics-range-${item}`}
              onClick={() => setPreset(item)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-sm transition ${preset === item ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
            >
              {t(`leadAnalytics.range.${item}` as MessageKey)}
            </button>
          ))}
        </div>
        {preset === "custom" ? (
          <div className="grid grid-cols-2 gap-2 md:w-[26rem]">
            <DateField value={custom.from} max={today} onChange={(next) => next && setCustom((current) => ({ ...current, from: next }))} aria-label={t("leadAnalytics.from")} />
            <DateField value={custom.to} min={custom.from} max={today} onChange={(next) => next && setCustom((current) => ({ ...current, to: next }))} aria-label={t("leadAnalytics.to")} />
          </div>
        ) : null}
      </div>

      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {loading && !data ? <Spinner label={t("common.loading")} /> : null}

      {data ? (
        <>
          <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{t("leadAnalytics.funnel")}</h3>
              <p className="text-xs text-slate-500">
                {t("leadAnalytics.avgFirstCall")}: <b className="text-slate-800">{hoursLabel(t, data.avgFirstCallHours)}</b>
                {" · "}
                {t("leadAnalytics.avgClose")}: <b className="text-slate-800">{hoursLabel(t, data.avgCloseHours)}</b>
              </p>
            </div>
            <ol className="space-y-2" data-testid="analytics-funnel">
              {data.funnel.map((row) => (
                <li
                  key={row.stage}
                  className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3"
                  data-stage={row.stage}
                  title={`${t(`leadAnalytics.stage.${row.stage}` as MessageKey)}: ${row.count} (${row.percent}%)`}
                >
                  <span className="truncate text-sm text-slate-700">{t(`leadAnalytics.stage.${row.stage}` as MessageKey)}</span>
                  <span className="h-3 rounded-e-[4px] bg-slate-100">
                    <span
                      className="block h-3 rounded-e-[4px] bg-[var(--brand-primary)]"
                      style={{ width: `${row.count ? Math.max(2, (row.count / maxFunnel) * 100) : 0}%` }}
                    />
                  </span>
                  <span className="flex min-w-[5.5rem] items-baseline justify-end gap-1.5 text-sm tabular-nums text-slate-900">
                    <b data-testid="funnel-count">{row.count}</b>
                    <span className="text-xs text-slate-500">({row.percent}%)</span>
                  </span>
                </li>
              ))}
            </ol>
            {!data.total ? <p className="mt-3 text-sm text-slate-500">{t("leadAnalytics.noLeads")}</p> : null}
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <GroupTable title={t("leadAnalytics.bySource")} rows={data.bySource} label={(key) => t(leadSourceKey(key as LeadSource))} testId="analytics-source" />
            <GroupTable title={t("leadAnalytics.byCategory")} rows={data.byCategory} label={(key) => listValueLabel(t, lists, "categories", key) || none} testId="analytics-category" />
            <GroupTable title={t("leadAnalytics.byIndustry")} rows={data.byIndustry} label={(key) => listValueLabel(t, lists, "industries", key) || none} testId="analytics-industry" />
            <GroupTable title={t("leadAnalytics.byAssignee")} rows={data.byAssignee} label={(key) => employeeName(key) || t("common.unassigned")} testId="analytics-assignee" />
          </div>

          <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]" data-testid="analytics-stuck">
            <h3 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              {t("leadAnalytics.stuck")} <span className="rounded-full bg-amber-50 px-2 text-xs text-amber-700">{data.stuck.length}</span>
            </h3>
            {data.stuck.length ? (
              <ul className="divide-y divide-slate-100">
                {data.stuck.slice(0, 50).map((row) => (
                  <li key={row.leadId}>
                    <button type="button" onClick={() => onOpenLead(row.leadId)} className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-start hover:bg-slate-50">
                      <span className="font-medium text-slate-900">{row.name || t("crm.noName")}</span>
                      <span className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${row.reason === "NO_NEXT_STEP" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                          {row.reason === "NO_NEXT_STEP" ? t("leadAction.noNextStep") : t("leadAnalytics.idle", { count: String(row.idleDays) })}
                        </span>
                        {row.assignedEmployeeId ? <span className="text-slate-500">{employeeName(row.assignedEmployeeId)}</span> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-sm text-slate-500">{t("leadAnalytics.noStuck")}</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function GroupTable({ title, rows, label, testId }: { title: string; rows: GroupRow[]; label: (key: string) => string; testId: string }) {
  const { t } = useI18n();
  return (
    <section className="overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]" data-testid={testId}>
      <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start font-medium">{t("leadAnalytics.colName")}</th>
              <th className="px-3 py-2 text-end font-medium">{t("leadAnalytics.colLeads")}</th>
              <th className="px-3 py-2 text-end font-medium">{t("leadAnalytics.colWon")}</th>
              <th className="px-3 py-2 text-end font-medium">{t("leadAnalytics.colFirstCall")}</th>
              <th className="px-3 py-2 text-end font-medium">{t("leadAnalytics.colClose")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.key || "none"}>
                <td className="px-3 py-2 text-slate-800">{label(row.key)}</td>
                <td className="px-3 py-2 text-end tabular-nums">{row.leads}</td>
                <td className="px-3 py-2 text-end tabular-nums">{row.won} <span className="text-xs text-slate-500">({row.winRate}%)</span></td>
                <td className="px-3 py-2 text-end tabular-nums">{hoursLabel(t, row.avgFirstCallHours)}</td>
                <td className="px-3 py-2 text-end tabular-nums">{hoursLabel(t, row.avgCloseHours)}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">—</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

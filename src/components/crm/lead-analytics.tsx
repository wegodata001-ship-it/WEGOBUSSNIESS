"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarPlus, Phone } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { leadSourceKey, leadStatusKey } from "@/components/crm/lead-badges";
import { listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { localDate } from "@/components/crm/lead-agenda";
import { useActionWindows } from "@/components/crm/lead-next-step";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { FunnelChart, HBarChart, KpiDelta, TrendChart } from "@/components/ui/mini-charts";
import { Spinner } from "@/components/ui/spinner";
import { fetchLeadReport } from "@/lib/crm/client";
import { changePercent, presetRange, REPORT_PRESETS, type GroupRow, type LeadAnalytics, type LeadKpis, type ReportPreset } from "@/lib/crm/lead-report";
import { normalizePhone } from "@/lib/crm/lead-rules";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { LeadSource } from "@/types/lead";

type Translate = ReturnType<typeof useI18n>["t"];

function hoursLabel(t: Translate, hours: number | null) {
  if (hours === null) return "—";
  if (hours < 48) return t("leadAnalytics.hours", { count: String(Math.round(hours * 10) / 10) });
  return t("leadAnalytics.days", { count: String(Math.round((hours / 24) * 10) / 10) });
}

export function money(value: number, locale: string) {
  return new Intl.NumberFormat(locale === "ar" ? "ar" : "he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 }).format(value);
}

const EMPTY_KPIS: LeadKpis = { newLeads: 0, won: 0, conversionRate: 0, avgFirstCallHours: null, avgCloseHours: null, meetingsHeld: 0 };

const card = "rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]";

export function LeadAnalyticsView({
  businessId,
  employees,
  onOpenLead,
  viewAll = true,
  canAssign = false,
  myEmployeeId = null,
  onChanged,
}: {
  businessId: string;
  employees: Employee[];
  onOpenLead: (id: string) => void;
  /** Employee filter is offered to those who see every lead. */
  viewAll?: boolean;
  canAssign?: boolean;
  myEmployeeId?: string | null;
  onChanged?: () => void;
}) {
  const { t, locale } = useI18n();
  const { lists } = useLeadLists();
  const today = localDate();
  const [preset, setPreset] = useState<ReportPreset>("month");
  const [custom, setCustom] = useState({ from: today, to: today });
  const [employeeId, setEmployeeId] = useState("");
  const [data, setData] = useState<LeadAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const range = presetRange(preset, today, custom);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchLeadReport(businessId, range.from, range.to, employeeId);
    setLoading(false);
    if (!result.ok) {
      setError(true);
      return;
    }
    setError(false);
    setData(result.report.analytics);
  }, [businessId, employeeId, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  const steps = useActionWindows({
    businessId,
    employees,
    canAssign,
    myEmployeeId,
    onChanged: () => {
      onChanged?.();
      setReload((value) => value + 1);
    },
  });

  const employeeName = (id: string) => employees.find((item) => item.id === id)?.displayName ?? "";
  const none = t("leadList.none");
  const kpis = data?.kpis ?? EMPTY_KPIS;
  const previous = data?.previous ?? null;
  const delta = (key: keyof LeadKpis) => changePercent(kpis[key] as number | null, previous ? (previous[key] as number | null) : null);
  const vs = t("leadAnalytics.vsPrevious");

  const trendLabels = useMemo(() => (data?.trend ?? []).map((point) => (data?.trendUnit === "month" ? point.bucket.slice(5, 7) + "/" + point.bucket.slice(2, 4) : point.bucket.slice(8, 10) + "/" + point.bucket.slice(5, 7))), [data]);

  const bars = (rows: GroupRow[], label: (key: string) => string) =>
    rows.map((row) => ({ key: row.key, label: label(row.key), value: row.leads, hint: `· ${t("leadAnalytics.wonShort", { count: String(row.won) })}` }));

  return (
    <div className="space-y-4" data-testid="lead-analytics">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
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
        <div className="grid gap-2 sm:grid-cols-[auto_auto] sm:items-center">
          {preset === "custom" ? (
            <div className="grid grid-cols-2 gap-2 sm:w-[24rem]">
              <DateField value={custom.from} max={today} onChange={(next) => next && setCustom((current) => ({ ...current, from: next }))} aria-label={t("leadAnalytics.from")} />
              <DateField value={custom.to} min={custom.from} max={today} onChange={(next) => next && setCustom((current) => ({ ...current, to: next }))} aria-label={t("leadAnalytics.to")} />
            </div>
          ) : null}
          {viewAll ? (
            <select className={`${inputClass} h-10 sm:w-48`} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} data-testid="analytics-employee" aria-label={t("crm.assignee")}>
              <option value="">{t("crm.allAssignees")}</option>
              <option value="none">{t("common.unassigned")}</option>
              {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          ) : null}
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {steps.error ? <p className="text-sm text-red-600">{steps.error}</p> : null}
      {loading && !data ? <Spinner label={t("common.loading")} /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="analytics-kpis">
            <KpiDelta testId="kpi-new" label={t("leadAnalytics.kpi.newLeads")} value={kpis.newLeads} change={delta("newLeads")} vsLabel={vs} />
            <KpiDelta testId="kpi-conversion" label={t("leadAnalytics.kpi.conversion")} value={`${kpis.conversionRate}%`} change={delta("conversionRate")} vsLabel={vs} />
            <KpiDelta testId="kpi-first-call" label={t("leadAnalytics.avgFirstCall")} value={hoursLabel(t, kpis.avgFirstCallHours)} change={delta("avgFirstCallHours")} goodWhenUp={false} vsLabel={vs} />
            <KpiDelta testId="kpi-close" label={t("leadAnalytics.avgClose")} value={hoursLabel(t, kpis.avgCloseHours)} change={delta("avgCloseHours")} goodWhenUp={false} vsLabel={vs} />
            <KpiDelta testId="kpi-meetings" label={t("leadDaily.meetingsHeld")} value={kpis.meetingsHeld} change={delta("meetingsHeld")} vsLabel={vs} />
            <KpiDelta testId="kpi-stuck" label={t("leadAnalytics.stuck")} value={data.stuck.length} change={null} vsLabel={t("leadAnalytics.now")} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={card}>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("leadAnalytics.funnel")}</h3>
              <FunnelChart
                testId="analytics-funnel"
                steps={data.funnel.filter((row) => row.stage !== "LOST").map((row) => ({ key: row.stage, label: t(`leadAnalytics.stage.${row.stage}` as MessageKey), count: row.count, percent: row.percent }))}
                passLabel={(value) => t("leadAnalytics.passRate", { percent: String(value) })}
              />
              {(() => {
                const lost = data.funnel.find((row) => row.stage === "LOST");
                return lost ? (
                  <p className="mt-3 text-xs text-slate-500" data-stage="LOST">
                    {t("leadAnalytics.stage.LOST")}: <b className="tabular-nums text-slate-800" data-testid="funnel-count">{lost.count}</b> ({lost.percent}%)
                  </p>
                ) : null;
              })()}
              {!data.total ? <p className="mt-3 text-sm text-slate-500">{t("leadAnalytics.noLeads")}</p> : null}
            </section>

            <section className={card}>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                {data.trendUnit === "month" ? t("leadAnalytics.trendMonth") : t("leadAnalytics.trendWeek")}
              </h3>
              <TrendChart
                testId="analytics-trend"
                labels={trendLabels}
                series={[
                  { name: t("leadAnalytics.kpi.newLeads"), values: (data.trend ?? []).map((point) => point.leads), color: "var(--chart-1)" },
                  { name: t("leadAnalytics.colWon"), values: (data.trend ?? []).map((point) => point.won), color: "var(--chart-2)" },
                ]}
              />
            </section>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <ChartCard title={t("leadAnalytics.bySource")}>
              <HBarChart testId="analytics-source" rows={bars(data.bySource, (key) => t(leadSourceKey(key as LeadSource)))} />
            </ChartCard>
            <ChartCard title={t("leadAnalytics.conversionBySource")}>
              <HBarChart
                testId="analytics-source-conversion"
                max={100}
                format={(value) => `${value}%`}
                rows={data.bySource.map((row) => ({ key: row.key, label: t(leadSourceKey(row.key as LeadSource)), value: row.winRate, hint: `(${row.won}/${row.leads})` }))}
              />
            </ChartCard>
            <ChartCard title={t("leadAnalytics.byAssignee")}>
              <HBarChart testId="analytics-assignee" rows={bars(data.byAssignee, (key) => employeeName(key) || t("common.unassigned"))} />
            </ChartCard>
            <ChartCard title={t("leadAnalytics.byCategory")}>
              <HBarChart testId="analytics-category" rows={bars(data.byCategory, (key) => listValueLabel(t, lists, "categories", key) || none)} />
            </ChartCard>
            <ChartCard title={t("leadAnalytics.byIndustry")}>
              <HBarChart testId="analytics-industry" rows={bars(data.byIndustry, (key) => listValueLabel(t, lists, "industries", key) || none)} />
            </ChartCard>
            <ChartCard title={t("leadAnalytics.byLostReason")}>
              <HBarChart
                testId="analytics-lost-reason"
                empty={t("leadAnalytics.noLost")}
                rows={(data.byLostReason ?? []).map((row) => ({ key: row.key, label: listValueLabel(t, lists, "lostReasons", row.key) || t("leadAnalytics.noReason"), value: row.leads }))}
              />
            </ChartCard>
          </div>

          <section className={card} data-testid="analytics-pipeline">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{t("leadAnalytics.pipeline")}</h3>
              <p className="text-sm text-slate-600">
                {t("leadAnalytics.openValue")}: <b className="tabular-nums text-slate-900" data-testid="pipeline-total">{money(data.openValue ?? 0, locale)}</b>
              </p>
            </div>
            <HBarChart
              empty={t("leadAnalytics.noOpen")}
              format={(value) => money(value, locale)}
              rows={(data.pipeline ?? []).map((row) => ({ key: row.status, label: `${t(leadStatusKey(row.status))} (${row.count})`, value: row.value }))}
            />
            <p className="mt-2 text-xs text-slate-500">{t("leadAnalytics.pipelineHelp")}</p>
          </section>

          <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]" data-testid="analytics-stuck">
            <h3 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              {t("leadAnalytics.stuck")} <span className="rounded-full bg-amber-50 px-2 text-xs text-amber-700">{data.stuck.length}</span>
            </h3>
            {data.stuck.length ? (
              <ul className="divide-y divide-slate-100">
                {data.stuck.slice(0, 50).map((row) => (
                  <li key={row.leadId} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between" data-testid="stuck-row">
                    <button type="button" onClick={() => onOpenLead(row.leadId)} className="min-w-0 text-start">
                      <span className="block truncate font-medium text-slate-900 hover:underline">{row.name || t("crm.noName")}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${row.reason === "NO_NEXT_STEP" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                          {row.reason === "NO_NEXT_STEP" ? t("leadAction.noNextStep") : t("leadAnalytics.idle", { count: String(row.idleDays) })}
                        </span>
                        {row.status ? <span className="text-slate-500">{t(leadStatusKey(row.status))}</span> : null}
                        {row.assignedEmployeeId ? <span className="text-slate-500">· {employeeName(row.assignedEmployeeId)}</span> : null}
                      </span>
                    </button>
                    <span className="flex shrink-0 gap-1.5">
                      {row.phone ? (
                        <a href={`tel:${normalizePhone(row.phone)}`} className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700" aria-label={t("crm.callNow")}>
                          <Phone className="h-4 w-4" />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        data-testid="stuck-plan"
                        onClick={() => steps.plan({ id: row.leadId, name: row.name, phone: row.phone ?? "", assignedEmployeeId: row.assignedEmployeeId })}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--brand-gold)]/50 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <CalendarPlus className="h-4 w-4 text-[var(--brand-gold-deep)]" />
                        {t("leadAction.planStep")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-sm text-slate-500">{t("leadAnalytics.noStuck")}</p>
            )}
          </section>

          <details className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-900">{t("leadAnalytics.details")}</summary>
            <div className="grid gap-4 p-4 xl:grid-cols-2">
              <GroupTable title={t("leadAnalytics.bySource")} rows={data.bySource} label={(key) => t(leadSourceKey(key as LeadSource))} testId="analytics-source-table" />
              <GroupTable title={t("leadAnalytics.byCategory")} rows={data.byCategory} label={(key) => listValueLabel(t, lists, "categories", key) || none} testId="analytics-category-table" />
              <GroupTable title={t("leadAnalytics.byIndustry")} rows={data.byIndustry} label={(key) => listValueLabel(t, lists, "industries", key) || none} testId="analytics-industry-table" />
              <GroupTable title={t("leadAnalytics.byAssignee")} rows={data.byAssignee} label={(key) => employeeName(key) || t("common.unassigned")} testId="analytics-assignee-table" />
            </div>
          </details>
        </>
      ) : null}
      {steps.windows}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

/** Table on wide screens, cards on a phone (no sideways scrolling). */
function GroupTable({ title, rows, label, testId }: { title: string; rows: GroupRow[]; label: (key: string) => string; testId: string }) {
  const { t } = useI18n();
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-100" data-testid={testId}>
      <h4 className="border-b border-slate-100 px-3 py-2 text-sm font-semibold text-slate-900">{title}</h4>
      <table className="hidden w-full text-sm md:table">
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
      <ul className="divide-y divide-slate-100 md:hidden">
        {rows.map((row) => (
          <li key={row.key || "none"} className="px-3 py-2 text-sm" data-testid="group-card">
            <p className="font-medium text-slate-800">{label(row.key)}</p>
            <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-slate-600">
              <dt>{t("leadAnalytics.colLeads")}</dt><dd className="text-end tabular-nums text-slate-900">{row.leads}</dd>
              <dt>{t("leadAnalytics.colWon")}</dt><dd className="text-end tabular-nums text-slate-900">{row.won} ({row.winRate}%)</dd>
              <dt>{t("leadAnalytics.colFirstCall")}</dt><dd className="text-end tabular-nums text-slate-900">{hoursLabel(t, row.avgFirstCallHours)}</dd>
              <dt>{t("leadAnalytics.colClose")}</dt><dd className="text-end tabular-nums text-slate-900">{hoursLabel(t, row.avgCloseHours)}</dd>
            </dl>
          </li>
        ))}
        {!rows.length ? <li className="px-3 py-4 text-center text-slate-400">—</li> : null}
      </ul>
    </section>
  );
}

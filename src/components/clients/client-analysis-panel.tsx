"use client";

import Link from "next/link";
import { CheckCircle2, FilePlus2, FileText, FolderPlus, ListPlus, UserRoundCheck, UsersRound } from "lucide-react";
import { leadSourceKey } from "@/components/crm/lead-badges";
import { useI18n } from "@/components/providers/i18n-provider";
import { dayLabel, monthLabel } from "@/components/projects/project-analysis-panel";
import { TrendChart } from "@/components/ui/mini-charts";
import { Spinner } from "@/components/ui/spinner";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { labelOf } from "@/lib/admin/labels";
import { formatIls } from "@/lib/finance/money";
import type { MessageKey } from "@/lib/i18n/types";
import { useClientAnalysis } from "@/lib/projects/analysis-client";
import type { Employee } from "@/types/employee";
import type { LeadSource } from "@/types/lead";

const card = "rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]";

const RECENT_ICONS = { TASK_DONE: CheckCircle2, TASK_NEW: ListPlus, PROJECT_NEW: FolderPlus, DOCUMENT: FilePlus2 } as const;

/** Client analysis: projects and progress, tasks, hours by month, who handles it, source lead, money, activity. */
export function ClientAnalysisPanel({ businessId, clientId, employees, showHeader = false }: { businessId: string; clientId: string; employees: Employee[]; showHeader?: boolean }) {
  const { t } = useI18n();
  const { data, error, loading } = useClientAnalysis(businessId, clientId);
  const employeeName = (id: string) => employees.find((item) => item.id === id)?.displayName ?? "";

  if (loading && !data) return <Spinner label={t("common.loading")} />;
  if (error) return <p className="text-sm text-red-600">{error === "FORBIDDEN" ? t("empty.noAccess") : t("common.failed")}</p>;
  if (!data) return null;
  const { analysis } = data;

  const tile = (testId: string, label: string, value: string | number, tone = "text-slate-900") => (
    <div className={card} data-testid={testId}>
      <p className="text-xs text-slate-600">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="client-analysis">
      {showHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">{data.client.name}</h2>
          <Link href={`/clients/${data.client.id}`} className="text-sm font-medium text-[var(--brand-primary)] hover:underline">{t("leadConvert.openClient")}</Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tile("ca-projects", t("nav.projects"), analysis.projects.length)}
        {tile("ca-tasks", t("projectAnalysis.tasksTotal"), analysis.tasks.total)}
        {tile("ca-done", t("projectAnalysis.tasksDone"), analysis.tasks.done, "text-emerald-700")}
        {tile("ca-overdue", t("projectAnalysis.tasksOverdue"), analysis.tasks.overdue, analysis.tasks.overdue ? "text-red-600" : "text-slate-900")}
        {tile("ca-rate", t("projectAnalysis.completion"), `${analysis.tasks.completionRate}%`)}
        {tile("ca-hours", t("projectAnalysis.hoursTotal"), formatHoursMinutes(analysis.totalMinutes))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={card} data-testid="ca-projects-list">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("clientAnalysis.projects")}</h3>
          {analysis.projects.length ? (
            <ul className="space-y-3">
              {analysis.projects.map((project) => (
                <li key={project.id}>
                  <Link href={`/projects/${project.id}`} className="block rounded-xl px-1 hover:bg-slate-50">
                    <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate font-medium text-slate-900">{project.name}</span>
                      <span className="flex items-center gap-2 text-xs text-slate-500">
                        {project.needsManagerReview ? <span className="rounded-full bg-amber-50 px-2 text-amber-700">{t("clientAnalysis.pending")}</span> : null}
                        <span>{labelOf(project.status)}</span>
                        <span className="tabular-nums">{project.tasks.done}/{project.tasks.total}</span>
                        {project.minutes ? <span className="tabular-nums">· {formatHoursMinutes(project.minutes)}</span> : null}
                      </span>
                    </span>
                    <span className="mt-1 block h-2 rounded-e-[4px] bg-slate-100" title={`${project.tasks.completionRate}%`}>
                      <span className="block h-2 rounded-e-[4px] bg-[var(--chart-1)]" style={{ width: `${project.tasks.completionRate}%` }} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">—</p>}
        </section>

        <section className={card}>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("projectAnalysis.hoursByMonth")}</h3>
          <TrendChart
            testId="ca-hours-trend"
            labels={analysis.hoursByMonth.map((row) => monthLabel(row.month))}
            series={[{ name: t("projectAnalysis.hoursUnit"), values: analysis.hoursByMonth.map((row) => Math.round((row.minutes / 60) * 10) / 10), color: "var(--chart-1)" }]}
          />
        </section>

        <section className={card} data-testid="ca-team">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><UsersRound className="h-4 w-4" /> {t("leadConvert.handlers")}</h3>
          {data.client.assignedEmployeeIds.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {data.client.assignedEmployeeIds.map((id) => <li key={id} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{employeeName(id) || "—"}</li>)}
            </ul>
          ) : <p className="text-sm text-slate-400">—</p>}
          <h3 className="mb-2 mt-4 flex items-center gap-2 text-sm font-semibold text-slate-900"><UserRoundCheck className="h-4 w-4" /> {t("clientAnalysis.source")}</h3>
          {data.lead ? (
            <p className="text-sm text-slate-700" data-testid="ca-lead">
              {t("clientAnalysis.fromLead")} · {t(leadSourceKey(data.lead.source as LeadSource))}
              {data.lead.createdAt ? ` · ${dayLabel(data.lead.createdAt.slice(0, 10))}` : ""}{" "}
              <Link href={`/leads?leadId=${encodeURIComponent(data.lead.id)}`} className="font-medium text-[var(--brand-primary)] hover:underline">{t("clientAnalysis.leadHistory")}</Link>
            </p>
          ) : <p className="text-sm text-slate-500">{t("clientAnalysis.notFromLead")}</p>}
        </section>

        <section className={card}>
          {data.finance ? (
            <div data-testid="ca-finance">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">{t("finance.section")}</h3>
              <p className="flex justify-between text-sm"><span>{t("finance.priced")}</span><span className="tabular-nums">{formatIls(data.finance.total)}</span></p>
              <p className="mt-1 flex justify-between text-sm"><span>{t("finance.received")}</span><span className="tabular-nums">{formatIls(data.finance.received)}</span></p>
              <p className="mt-1 flex justify-between text-sm font-medium"><span>{t("finance.open")}</span><span className="tabular-nums">{formatIls(data.finance.open)}</span></p>
            </div>
          ) : null}
          {data.documents ? (
            <div className={data.finance ? "mt-4" : ""} data-testid="ca-documents">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><FileText className="h-4 w-4" /> {t("nav.documents")}</h3>
              <p className="text-sm text-slate-700">{t("clientAnalysis.docsCount", { archive: String(data.documents.archive), quotes: String(data.documents.quotes) })}</p>
              <Link href={`/documents?view=archive&clientId=${encodeURIComponent(data.client.id)}`} className="mt-1 inline-flex text-sm font-medium text-[var(--brand-primary)] hover:underline">{t("clientAnalysis.openArchive")}</Link>
            </div>
          ) : null}
        </section>
      </div>

      <section className={card} data-testid="ca-recent">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("clientAnalysis.recent")}</h3>
        {analysis.recent.length ? (
          <ul className="space-y-2">
            {analysis.recent.map((item) => {
              const Icon = RECENT_ICONS[item.kind];
              return (
                <li key={`${item.kind}-${item.refId}`} className="flex items-start gap-2 text-sm">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <span className="min-w-0">
                    <bdi className="me-2 tabular-nums text-xs text-slate-500">{dayLabel(item.date)}</bdi>
                    <span className="me-1 text-xs font-semibold text-slate-500">{t(`clientAnalysis.kind.${item.kind}` as MessageKey)}</span>
                    <span className="text-slate-800">{item.title}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-slate-400">—</p>}
      </section>
    </div>
  );
}

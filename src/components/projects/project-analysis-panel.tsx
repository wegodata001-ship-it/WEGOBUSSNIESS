"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCopy, Clock3, FileText, FolderKanban, GitCommitHorizontal, Rocket, Wrench } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { HBarChart, TrendChart } from "@/components/ui/mini-charts";
import { Spinner } from "@/components/ui/spinner";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { formatIls } from "@/lib/finance/money";
import type { MessageKey } from "@/lib/i18n/types";
import { useProjectAnalysis, type ProjectAnalysisData } from "@/lib/projects/analysis-client";
import { useTaskTypeName } from "@/lib/tasks/task-types-client";
import type { Employee } from "@/types/employee";

type Translate = ReturnType<typeof useI18n>["t"];

const card = "rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]";

export function dayLabel(date: string) {
  return date ? date.split("-").reverse().join("/") : "";
}

export function monthLabel(month: string) {
  return `${month.slice(5, 7)}/${month.slice(2, 4)}`;
}

/** "סיכום הפרויקט" as text (computed, no AI) — to paste into a message or a report. */
export function projectSummaryText(input: {
  t: Translate;
  data: ProjectAnalysisData;
  typeName: (id: string) => string;
  employeeName: (id: string | null) => string;
}) {
  const { t, data } = input;
  const { analysis, project } = data;
  const lines: string[] = [
    `${t("projectAnalysis.summaryTitle")}: ${project.name}${project.clientName ? ` (${t("projectAnalysis.client")}: ${project.clientName})` : ""}`,
    t("projectAnalysis.summaryDone", {
      done: String(analysis.tasks.done),
      total: String(analysis.tasks.total),
      rate: String(analysis.tasks.completionRate),
      hours: formatHoursMinutes(analysis.totalMinutes),
    }),
  ];
  if (analysis.doneByType.length) {
    lines.push("", `${t("projectAnalysis.whatWasDone")}:`);
    for (const row of analysis.doneByType) {
      lines.push(`• ${input.typeName(row.taskType) || t("projectAnalysis.noType")}: ${t("projectAnalysis.tasksCount", { count: String(row.count) })}${row.minutes ? ` · ${formatHoursMinutes(row.minutes)} ${t("projectAnalysis.hoursUnit")}` : ""}`);
    }
  }
  if (analysis.recentDone.length) {
    lines.push("", `${t("projectAnalysis.recentDone")}:`);
    for (const row of analysis.recentDone) lines.push(`• ${dayLabel(row.date)} – ${row.title}${row.snippet ? `: ${row.snippet}` : ""}`);
  }
  if (analysis.openTasks.length) {
    lines.push("", t("projectAnalysis.openLine", { open: String(analysis.tasks.open), overdue: String(analysis.tasks.overdue) }));
    for (const row of analysis.openTasks.slice(0, 10)) {
      const who = input.employeeName(row.assigneeId);
      lines.push(`• ${row.title}${row.dueDate ? ` (${t("projectAnalysis.until")} ${dayLabel(row.dueDate)})` : ""}${who ? ` · ${who}` : ""}${row.overdue ? ` ⚠ ${t("projectAnalysis.overdue")}` : ""}`);
    }
  }
  if (analysis.lastUpdate) {
    lines.push("", `${t("projectAnalysis.lastUpdate")}: ${dayLabel(analysis.lastUpdate.date)} – ${analysis.lastUpdate.title}`);
  }
  return lines.join("\n");
}

/** Project analysis: numbers, hours, timeline, summary, how it was done, money and documents. */
export function ProjectAnalysisPanel({
  businessId,
  projectId,
  employees,
  showHeader = false,
}: {
  businessId: string;
  projectId: string;
  employees: Employee[];
  /** Shows the project name and a link to its card (in "בינה עסקית"). */
  showHeader?: boolean;
}) {
  const { t } = useI18n();
  const typeName = useTaskTypeName(businessId);
  const { data, error, loading } = useProjectAnalysis(businessId, projectId);
  const [copied, setCopied] = useState(false);
  const employeeName = (id: string | null) => (id ? employees.find((item) => item.id === id)?.displayName ?? "" : "");

  if (loading && !data) return <Spinner label={t("common.loading")} />;
  if (error) return <p className="text-sm text-red-600">{error === "FORBIDDEN" ? t("empty.noAccess") : t("common.failed")}</p>;
  if (!data) return null;
  const { analysis } = data;

  async function copy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(projectSummaryText({ t, data, typeName, employeeName }));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const tile = (testId: string, label: string, value: string | number, tone = "text-slate-900") => (
    <div className={card} data-testid={testId}>
      <p className="text-xs text-slate-600">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="project-analysis">
      {showHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><FolderKanban className="h-5 w-5 text-[var(--brand-primary)]" /> {data.project.name}</h2>
          <Link href={`/projects/${data.project.id}`} className="text-sm font-medium text-[var(--brand-primary)] hover:underline">{t("projectAnalysis.openProject")}</Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {tile("pa-total", t("projectAnalysis.tasksTotal"), analysis.tasks.total)}
        {tile("pa-done", t("projectAnalysis.tasksDone"), analysis.tasks.done, "text-emerald-700")}
        {tile("pa-open", t("projectAnalysis.tasksOpen"), analysis.tasks.open)}
        {tile("pa-overdue", t("projectAnalysis.tasksOverdue"), analysis.tasks.overdue, analysis.tasks.overdue ? "text-red-600" : "text-slate-900")}
        {tile("pa-rate", t("projectAnalysis.completion"), `${analysis.tasks.completionRate}%`)}
        {tile("pa-hours", t("projectAnalysis.hoursTotal"), formatHoursMinutes(analysis.totalMinutes))}
        {tile("pa-month", t("projectAnalysis.hoursMonth"), formatHoursMinutes(analysis.monthMinutes))}
      </div>

      <section className={card} data-testid="project-summary">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">{t("projectAnalysis.summaryTitle")}</h3>
          <button type="button" onClick={() => void copy()} data-testid="project-summary-copy" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <ClipboardCopy className="h-4 w-4" /> {copied ? t("leadDaily.copied") : t("leadDaily.copy")}
          </button>
        </div>
        <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-700" data-testid="project-summary-text">
          {projectSummaryText({ t, data, typeName, employeeName })}
        </pre>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("projectAnalysis.hoursByMonth")}</h3>
          <TrendChart
            testId="pa-hours-trend"
            labels={analysis.byMonth.map((row) => monthLabel(row.month))}
            series={[{ name: t("projectAnalysis.hoursUnit"), values: analysis.byMonth.map((row) => Math.round((row.minutes / 60) * 10) / 10), color: "var(--chart-1)" }]}
          />
        </section>
        <section className={card}>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("projectAnalysis.hoursByType")}</h3>
          <HBarChart
            testId="pa-by-type"
            format={(value) => formatHoursMinutes(value)}
            rows={analysis.byTaskType.filter((row) => row.minutes > 0).map((row) => ({ key: row.taskType, label: typeName(row.taskType) || t("projectAnalysis.noType"), value: row.minutes, hint: `· ${t("projectAnalysis.tasksCount", { count: String(row.count) })}` }))}
          />
        </section>
        {analysis.byEmployee ? (
          <section className={card}>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("projectAnalysis.hoursByEmployee")}</h3>
            <HBarChart
              testId="pa-by-employee"
              format={(value) => formatHoursMinutes(value)}
              rows={analysis.byEmployee.map((row) => ({ key: row.employeeId, label: employeeName(row.employeeId) || "—", value: row.minutes, hint: row.monthMinutes ? `· ${t("projectAnalysis.thisMonth")} ${formatHoursMinutes(row.monthMinutes)}` : undefined }))}
            />
          </section>
        ) : null}
        <section className={card} data-testid="pa-how">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Clock3 className="h-4 w-4" /> {t("projectAnalysis.howDone")}
            {analysis.overEstimate ? <span className="rounded-full bg-amber-50 px-2 text-xs text-amber-700">{t("projectAnalysis.overCount", { count: String(analysis.overEstimate) })}</span> : null}
          </h3>
          {analysis.taskTimes.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {analysis.taskTimes.slice(0, 15).map((row) => (
                <li key={row.taskId} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5" data-testid="pa-task-time" data-over={row.over ? "1" : "0"}>
                  <span className="min-w-0 flex-1 truncate text-slate-800">
                    {row.title}
                    {row.employeeIds.length ? <span className="text-xs text-slate-500"> · {row.employeeIds.map((id) => employeeName(id)).filter(Boolean).join(", ")}</span> : null}
                  </span>
                  <span className={`shrink-0 tabular-nums ${row.over ? "font-semibold text-amber-700" : "text-slate-700"}`}>
                    {formatHoursMinutes(row.minutes)}
                    {row.estimatedMinutes !== null ? <span className="text-xs text-slate-500"> / {formatHoursMinutes(row.estimatedMinutes)}</span> : null}
                    {row.over ? <AlertTriangle className="ms-1 inline h-3.5 w-3.5" aria-label={t("projectAnalysis.overEstimate")} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">—</p>}
        </section>
      </div>

      <section className={card} data-testid="pa-timeline">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("projectAnalysis.timeline")}</h3>
        {analysis.timeline.length ? (
          <ol className="relative space-y-3 border-s border-slate-200 ps-5">
            {analysis.timeline.slice(0, 30).map((item) => {
              const Icon = item.kind === "TASK_DONE" ? CheckCircle2 : item.kind === "FIX" ? Wrench : Rocket;
              return (
                <li key={`${item.kind}-${item.refId}`} className="relative" data-testid="pa-timeline-item" data-kind={item.kind}>
                  <span className="absolute -start-[29px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <p className="text-sm text-slate-800">
                    <bdi className="me-2 tabular-nums text-xs text-slate-500">{dayLabel(item.date)}</bdi>
                    <span className="me-1 text-xs font-semibold text-slate-500">{t(`projectAnalysis.kind.${item.kind}` as MessageKey)}</span>
                    {item.title}
                  </p>
                  {item.detail ? <p className="text-xs text-slate-500">{item.detail}</p> : null}
                </li>
              );
            })}
          </ol>
        ) : <p className="text-sm text-slate-400">{t("projectAnalysis.noTimeline")}</p>}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {data.finance ? (
          <section className={card} data-testid="pa-finance">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">{t("finance.section")}</h3>
            <p className="flex justify-between text-sm"><span>{t("finance.priced")}</span><span className="tabular-nums">{formatIls(data.finance.total)}</span></p>
            <p className="mt-1 flex justify-between text-sm"><span>{t("finance.received")}</span><span className="tabular-nums">{formatIls(data.finance.received)}</span></p>
            <p className="mt-1 flex justify-between text-sm font-medium"><span>{t("finance.open")}</span><span className="tabular-nums">{formatIls(data.finance.open)}</span></p>
          </section>
        ) : null}
        {data.documents ? (
          <section className={card} data-testid="pa-documents">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><FileText className="h-4 w-4" /> {t("nav.documents")}</h3>
            <p className="text-sm text-slate-700">
              {t("projectAnalysis.docsCount", { archive: String(data.documents.archive), quotes: String(data.documents.quotes), system: String(data.documents.systemFiles) })}
            </p>
            <Link href={`/documents?view=archive&projectId=${encodeURIComponent(data.project.id)}`} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-[var(--brand-primary)] hover:underline" data-testid="pa-docs-link">
              <GitCommitHorizontal className="h-4 w-4" /> {t("projectAnalysis.openArchive")}
            </Link>
          </section>
        ) : null}
      </div>
    </div>
  );
}

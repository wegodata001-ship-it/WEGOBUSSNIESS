"use client";

import { ProjectAnalysisPanel } from "@/components/projects/project-analysis-panel";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader, StatusBadge } from "@/components/admin/ui";
import { ProjectFinancePanel } from "@/components/admin/project-finance-panel";
import { ProjectSystemPanel } from "@/components/admin/project-system-panel";
import { TaskFormModal, emptyTaskDraft, taskDraftPayload, type TaskDraft } from "@/components/admin/task-form-modal";
import { ProjectAccessBlock } from "@/components/projects/project-access-block";
import { confirmLeaveUnsaved } from "@/lib/forms/use-unsaved-guard";
import { ProjectHoursSummary } from "@/components/projects/project-hours-summary";
import { ProjectTasksPanel } from "@/components/projects/project-tasks-panel";
import { ProjectUpdatesPanel, formatUpdateDate, useProjectUpdates } from "@/components/projects/project-updates-panel";
import { ReleaseTag } from "@/components/projects/release-tag";
import { ProjectReviewBanner } from "@/components/projects/project-review-banner";
import { ClientTypeTags } from "@/components/tasks/client-picker";
import { taskMutationMessage } from "@/lib/admin/api";
import { saveBusinessTask } from "@/lib/business/api";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { useProjectHours } from "@/lib/work-log/project-hours-client";
import type { ProjectSystemFile } from "@/types/project-system";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { Spinner } from "@/components/ui/spinner";
import { categoryStyles } from "@/lib/admin/category-color";
import { resolveProjectCategory } from "@/lib/admin/department-categories";
import { employeeName, useBusinessCatalog } from "@/lib/admin/catalog";
import { displayProjectProgress } from "@/lib/admin/project-progress";
import { labelOf } from "@/lib/admin/labels";
import { isOverdue, taskIsActive } from "@/lib/admin/time";
import { isDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { ClipboardList, FileArchive, Rocket, Users } from "lucide-react";
import { activeMovements } from "@/lib/finance/orphan";
import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import { computeProjectFinance } from "@/lib/finance/project-ledger";
import { recordedMovements } from "@/lib/finance/summary";
import { formatIls } from "@/lib/finance/money";
import type { MessageKey } from "@/lib/i18n";

const TABS: Array<{ id: "overview" | "analysis" | "tasks" | "hours" | "updates" | "documents" | "team" | "activity" | "finance" | "system"; key: MessageKey }> = [
  { id: "overview", key: "projects.tabOverview" },
  { id: "analysis", key: "projectAnalysis.tab" },
  { id: "tasks", key: "work.tabTasks" },
  { id: "hours", key: "projects.tabHours" },
  { id: "updates", key: "pc.tabUpdates" },
  { id: "documents", key: "projects.tabDocuments" },
  { id: "team", key: "work.tabTeam" },
  { id: "activity", key: "projects.tabActivity" },
  { id: "finance", key: "projects.tabFinance" },
  { id: "system", key: "projects.tabSystem" },
];

function formatProjectDate(dateOnly: string, locale: string) {
  if (!isDateOnly(dateOnly)) return dateOnly;
  const [year, month, day] = dateOnly.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-IL-u-nu-latn" : "he-IL-u-nu-latn", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function ProjectWorkspace() {
  const { t, locale } = useI18n();
  const params = useParams<{ projectId: string }>();
  const { business, membership, permissions } = useBusinessContext();
  const canViewFinance = permissions.includes("finance.view") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canSetPrice = permissions.includes("finance.setPrice") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canReceivePayment = permissions.includes("finance.receivePayment") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canVoidPayment = permissions.includes("finance.voidPayment") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canManageSystem = permissions.includes("projects.manage")
    || membership?.role === "BUSINESS_OWNER"
    || membership?.role === "MANAGER";
  // "פרטי גישה למערכת": owners, managers and "projects.manage" only (the API checks again).
  const canManageAccess = canManageSystem;
  const canCreateTasks = permissions.includes("tasks.create") || permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canEditTeam = permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("overview");
  /** Leaving a tab with unsaved edits (e.g. system details) asks first; the draft stays in the browser. */
  function goTab(next: (typeof TABS)[number]["id"]) {
    if (next === tab || !confirmLeaveUnsaved(t("forms.unsaved.confirmLeave"))) return;
    setTab(next);
  }
  const today = todayInTimeZone(business?.timezone);
  const projectId = String(params.projectId ?? "");
  const project = data.projects.find((item) => item.id === projectId);
  const { hours, failed: hoursFailed, reload: reloadHours } = useProjectHours(business?.id ?? null, projectId);
  const { updates, failed: updatesFailed, reload: reloadUpdates } = useProjectUpdates(business?.id ?? null, projectId);
  const [files, setFiles] = useState<ProjectSystemFile[]>([]);
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const nameOf = useCallback((id: string | null) => employeeName(data.employees, id), [data.employees]);

  const tasks = useMemo(
    () => data.tasks.filter((task) => task.projectId === projectId && !isTaskSoftDeleted(task)),
    [data.tasks, projectId],
  );

  useEffect(() => {
    function onFocus() {
      void reload({ silent: true });
    }
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);
  const docs = data.documents.filter((item) => item.projectId === params.projectId);

  // The project's own files (system documents, release documents) for the "documents" tab.
  useEffect(() => {
    if (!business?.id || !projectId || tab !== "documents") return;
    let active = true;
    void fetch(`/api/business/projects/${encodeURIComponent(projectId)}/system-files?businessId=${encodeURIComponent(business.id)}`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { files?: ProjectSystemFile[] } | null) => {
        if (active && payload?.files) setFiles(payload.files);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [business?.id, projectId, tab]);

  async function openFile(fileId: string) {
    if (!business?.id) return;
    const response = await fetch(
      `/api/business/projects/${encodeURIComponent(projectId)}/system-files?businessId=${encodeURIComponent(business.id)}&fileId=${encodeURIComponent(fileId)}`,
      { credentials: "include" },
    );
    const payload = (await response.json().catch(() => ({}))) as { url?: string };
    if (response.ok && payload.url) window.open(payload.url, "_blank", "noopener,noreferrer");
  }

  function openNewTask() {
    if (!project) return;
    setTaskError(null);
    setTaskDraft({
      ...emptyTaskDraft(today),
      projectId: project.id,
      clientId: project.clientId ?? "",
      clientName: project.clientName ?? "",
    });
  }

  async function saveNewTask(next: TaskDraft) {
    if (!business?.id || !next.title.trim()) return { ok: false as const };
    setTaskBusy(true);
    setTaskError(null);
    setTaskDraft(next);
    const result = await saveBusinessTask({ businessId: business.id, id: next.id, data: taskDraftPayload(next) });
    setTaskBusy(false);
    if (!result.ok) {
      setTaskError(taskMutationMessage(result.error, t));
      return { ok: false as const };
    }
    if (!next.id && result.id) setTaskDraft((prev) => (prev ? { ...prev, id: result.id } : prev));
    return { ok: true as const, id: result.id };
  }
  const teamIds = [...new Set(tasks.flatMap((task) => [task.assigneeId, ...task.collaboratorIds].filter(Boolean)))] as string[];

  if (loading) return <Spinner label={t("common.loading")} />;
  if (!project) return <EmptyState icon={ClipboardList} title={t("projects.notFound")} />;

  const progress = displayProjectProgress(project);
  const resolved = resolveProjectCategory(project, data.departmentCategories);
  const styles = categoryStyles(resolved.color);
  const finance = computeProjectFinance(project, tasks);
  const liveIds = {
    projectIds: new Set(data.projects.map((item) => item.id)),
    taskIds: new Set(data.tasks.map((item) => item.id)),
  };
  const recentMoves = recordedMovements(activeMovements(data.movements, liveIds))
    .filter((item) => item.projectId === projectId)
    .slice(0, 5);

  const lastRelease = updates?.releases[0] ?? null;
  const projectClientTypes = data.clients.find((item) => (project.clientId ? item.id === project.clientId : item.name === project.clientName))?.clientTypes;
  const hoursLabel = hours ? formatHoursMinutes(hours.totalMinutes) : "—";
  const projectFiles = files;

  const addedBy = project.createdByEmployeeId
    ? data.employees.find((item) => item.id === project.createdByEmployeeId)?.displayName ?? ""
    : "";

  return (
    <div className="space-y-5">
      {project.needsManagerReview && business?.id ? (
        <ProjectReviewBanner
          businessId={business.id}
          projectId={project.id}
          addedBy={addedBy}
          canApprove={canManageSystem}
          onApproved={() => void reload()}
        />
      ) : null}
      <PageHeader
        title={project.name}
        subtitle={[resolved.name, project.location, project.projectNumber, project.startDate ? formatProjectDate(project.startDate, locale) : ""].filter(Boolean).join(" · ") || project.clientName || t("common.project")}
        actions={
          <Link href={`/projects/${project.id}/print`} className="inline-flex h-10 items-center rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white">
            {t("projects.printCard")}
          </Link>
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge value={project.status} label={labelOf(project.status)} />
        <span className="text-slate-500">{resolved.name}</span>
        {project.clientName ? (
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            {project.clientName}
            <ClientTypeTags types={projectClientTypes} />
          </span>
        ) : null}
        {project.location ? <span className="text-slate-500">{project.location}</span> : null}
        {project.projectNumber ? <span className="text-slate-500">{t("docs.number", { number: project.projectNumber })}</span> : null}
        {project.startDate ? <span className="text-slate-500">{t("common.start")} {formatProjectDate(project.startDate, locale)}</span> : null}
        <span className="text-slate-500">{t("projects.manager", { name: employeeName(data.employees, project.managerEmployeeId) })}</span>
      </div>

      {canManageAccess && business?.id ? <ProjectAccessBlock businessId={business.id} projectId={project.id} onUrlChange={() => void reload({ silent: true })} /> : null}

      <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1 pb-1" data-testid="project-tabs">
        <div className="flex w-max min-w-full gap-2">
          {TABS.filter((item) => item.id !== "finance" || canViewFinance).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => goTab(item.id)}
              className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm touch-manipulation ${tab === item.id ? "bg-[var(--brand-primary)] text-white" : "bg-white text-slate-600"}`}
            >
              {t(item.key)}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <SectionCard title={t("common.description")}>
            <p className="text-sm leading-6 text-slate-600">{project.description || t("projects.noDescription")}</p>
            <button
              type="button"
              onClick={() => goTab("updates")}
              className="mt-4 flex w-full items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5 text-start text-sm hover:bg-[var(--surface-3)]"
              data-testid="overview-last-release"
            >
              <Rocket className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
              <span className="min-w-0 truncate text-slate-700">
                {lastRelease
                  ? t("pc.updates.lastRelease", { date: formatUpdateDate(lastRelease.date, locale), name: lastRelease.name })
                  : t("pc.updates.noReleaseYet")}
              </span>
            </button>
          </SectionCard>
          <SectionCard title={t("common.progress")}>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${progress}%`, background: styles.progress }} />
            </div>
            <p className="mt-3 text-sm text-slate-500">{t("projects.overviewStats", {
              progress: String(progress),
              hours: hoursLabel,
              open: String(tasks.filter(taskIsActive).length),
              late: String(tasks.filter((task) => isOverdue(task, today)).length),
            })}</p>
          </SectionCard>
          <div className="xl:col-span-2">
            <SectionCard title={t("pc.hours.title")} action={<button type="button" className="text-sm text-[var(--brand-primary)]" onClick={() => goTab("hours")}>{t("pc.hours.openTab")}</button>}>
              <ProjectHoursSummary hours={hours} failed={hoursFailed} nameOf={nameOf} compact />
            </SectionCard>
          </div>
          {canViewFinance ? (
            <SectionCard title={t("finance.section")} action={<button type="button" className="text-sm text-[var(--brand-primary)]" onClick={() => goTab("finance")}>{t("finance.openTab")}</button>}>
              <p className="flex justify-between text-sm"><span>{t("finance.totalDue")}</span><span>{formatIls(finance.totalDue)}</span></p>
              <p className="mt-1 flex justify-between text-sm"><span>{t("finance.paid")}</span><span>{formatIls(finance.paid)}</span></p>
              <p className="mt-1 flex justify-between text-sm font-medium"><span>{t("finance.balance")}</span><span>{formatIls(finance.balanceDue)}</span></p>
              {recentMoves.length ? (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-medium text-slate-500">{t("finance.recent")}</p>
                  {recentMoves.map((item) => (
                    <p key={item.id} className="flex justify-between py-1 text-sm">
                      <span>{item.date} · {item.description || (item.type === "INCOME" ? t("move.income") : t("move.expense"))}</span>
                      <span>{formatIls(item.amount)}</span>
                    </p>
                  ))}
                </div>
              ) : null}
            </SectionCard>
          ) : null}
        </div>
      ) : null}

      {tab === "tasks" ? (
        <ProjectTasksPanel
          tasks={tasks}
          minutesByTask={hours ? hours.byTask : null}
          nameOf={nameOf}
          clientTypes={projectClientTypes}
          onNewTask={canCreateTasks && business?.id ? openNewTask : undefined}
          today={today}
        />
      ) : null}

      {tab === "hours" ? (
        <div className="space-y-4">
          <SectionCard title={t("pc.hours.title")}>
            <ProjectHoursSummary hours={hours} failed={hoursFailed} nameOf={nameOf} />
          </SectionCard>
          <SectionCard title={t("pc.hours.byTask")}>
            {tasks.length ? (
              <ul className="divide-y divide-[var(--line)]">
                {[...tasks].sort((left, right) => (hours?.byTask[right.id] ?? 0) - (hours?.byTask[left.id] ?? 0)).map((task) => (
                  <li key={task.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-800">{task.title}</span>
                    <span className="shrink-0 tabular-nums text-slate-600" dir="ltr">
                      {!hours ? "…" : hours.byTask[task.id] ? formatHoursMinutes(hours.byTask[task.id]) : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={ClipboardList} title={t("projects.noHours")} />}
          </SectionCard>
        </div>
      ) : null}

      {tab === "updates" && business?.id ? (
        <ProjectUpdatesPanel
          businessId={business.id}
          projectId={project.id}
          today={today}
          myEmployeeId={membership?.employeeId ?? null}
          employees={data.employees}
          tasks={tasks}
          updates={updates}
          failed={updatesFailed}
          reload={reloadUpdates}
        />
      ) : null}

      {tab === "documents" ? (
        <SectionCard title={t("nav.documents")} action={<Link className="text-sm text-[var(--brand-primary)]" href="/documents">{t("projects.allDocuments")}</Link>}>
          {data.businessDocs.filter((item) => item.projectId === project.id).map((item) => (
            <Link key={item.id} href={`/documents/${item.id}`} className="block border-t border-slate-100 py-2 text-sm first:border-0">
              {item.number} · {item.title}
            </Link>
          ))}
          {docs.length ? docs.map((doc) => (
            <p key={doc.id} className="border-t border-slate-100 py-2 text-sm first:border-0">{doc.name}</p>
          )) : null}
          {projectFiles.map((file) => (
            <div key={file.id} className="flex items-center justify-between gap-2 border-t border-slate-100 py-2 text-sm first:border-0" data-testid="project-file-row">
              <button type="button" className="min-w-0 truncate text-start text-[var(--brand-primary)] hover:underline" onClick={() => void openFile(file.id)}>
                {file.name || file.fileName}
              </button>
              {file.kind === "RELEASE" ? <ReleaseTag /> : null}
            </div>
          ))}
          {!docs.length && !projectFiles.length && !data.businessDocs.some((item) => item.projectId === project.id) ? <EmptyState icon={FileArchive} title={t("projects.noDocuments")} /> : null}
        </SectionCard>
      ) : null}

      {tab === "team" ? (
        <SectionCard title={t("common.team")}>
          {teamIds.length ? teamIds.map((id) => (
            <p key={id} className="border-t border-slate-100 py-2 text-sm first:border-0">{employeeName(data.employees, id)}</p>
          )) : <EmptyState icon={Users} title={t("projects.noTeam")} />}
        </SectionCard>
      ) : null}

      {tab === "activity" ? (
        <SectionCard title={t("dashboard.recentActivity")}>
          {data.activity.filter((item) => item.entityId === project.id || tasks.some((task) => task.id === item.entityId)).length
            ? data.activity.filter((item) => item.entityId === project.id || tasks.some((task) => task.id === item.entityId)).map((item) => (
              <p key={item.id} className="border-t border-slate-100 py-2 text-sm first:border-0">{item.message}</p>
            ))
            : <EmptyState icon={ClipboardList} title={t("projects.noActivity")} />}
        </SectionCard>
      ) : null}

      {tab === "finance" && canViewFinance && business?.id ? (
        <SectionCard title={t("projects.tabFinance")}>
          <ProjectFinancePanel
            businessId={business.id}
            project={project}
            tasks={tasks}
            canView={canViewFinance}
            canSetPrice={canSetPrice}
            canReceive={canReceivePayment}
            canVoid={canVoidPayment}
            timezone={business.timezone}
            onChanged={() => void reload({ silent: true })}
          />
        </SectionCard>
      ) : null}

      {tab === "analysis" && business?.id ? (
        <ProjectAnalysisPanel businessId={business.id} projectId={project.id} employees={data.employees} />
      ) : null}

      {tab === "system" && business?.id ? (
        <SectionCard title={t("projects.tabSystem")}>
          <ProjectSystemPanel
            businessId={business.id}
            project={project}
            employees={data.employees}
            canManage={canManageSystem}
            onSaved={() => void reload({ silent: true })}
          />
        </SectionCard>
      ) : null}

      {taskDraft && business?.id ? (
        <TaskFormModal
          draft={taskDraft}
          onChange={setTaskDraft}
          onClose={() => { setTaskDraft(null); setTaskError(null); }}
          onSave={(next) => saveNewTask(next)}
          onSaved={() => {
            setTaskDraft(null);
            void reload({ silent: true });
            void reloadHours();
          }}
          busy={taskBusy}
          businessId={business.id}
          employees={data.employees}
          departments={data.departments}
          departmentCategories={data.departmentCategories}
          projects={data.projects}
          projectsError={data.projectsError}
          categoriesError={data.categoriesError}
          taskTemplates={data.taskTemplates}
          libraryTasks={data.tasks}
          taskStatuses={data.taskStatuses}
          canEditTeam={canEditTeam}
          canCreateProject={false}
          canCreateDepartment={false}
          canSetPrice={canSetPrice}
          showDepartment={false}
          showStatus={false}
          vatRate={data.settings.vatRate}
          onCatalogRefresh={() => reload({ silent: true })}
          error={taskError}
        />
      ) : null}
    </div>
  );
}

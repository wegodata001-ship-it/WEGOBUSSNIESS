"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FolderKanban,
  ListTodo,
  PlayCircle,
} from "lucide-react";
import { ControlCenterDashboard } from "@/components/admin/control-center-dashboard";
import { WorkLogShortcut } from "@/components/work-log/work-log-shortcut";
import { MyLeadActionsToday } from "@/components/crm/my-lead-actions";
import { TaskFormModal, emptyTaskDraft, taskDraftPayload, type TaskDraft } from "@/components/admin/task-form-modal";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { saveBusinessTask, taskMutationMessage } from "@/lib/admin/api";
import { useBusinessCatalog } from "@/lib/admin/catalog";
import { relativeTime } from "@/lib/admin/dashboard-model";
import {
  buildActiveProjectRows,
  buildAttentionTasks,
  buildDashboardSummaryCounts,
  buildRecentActivityRows,
  buildUpcomingMeetingRows,
  nowClockInTimeZone,
} from "@/lib/admin/dashboard-summary";
import { labelOf } from "@/lib/admin/labels";
import { todayInTimeZone } from "@/lib/dates/format";

export function AdminDashboard() {
  const { t } = useI18n();
  const { user, business, membership, permissions } = useBusinessContext();
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const today = todayInTimeZone(business?.timezone);
  const timeZone = business?.timezone || "Asia/Jerusalem";
  const month = today.slice(0, 7);
  const clock = nowClockInTimeZone(timeZone);

  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const canCreateTask = permissions.includes("tasks.create") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canCreateMeeting = permissions.includes("meetings.create") || permissions.includes("meetings.manage") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canCreateProject = permissions.includes("projects.manage") || membership?.role === "BUSINESS_OWNER";
  const canEditTeam = permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canViewActivity = permissions.includes("activityLogs.view") || membership?.role === "BUSINESS_OWNER";
  const canViewMeetings = permissions.includes("meetings.view") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canViewProjects = permissions.includes("projects.view") || permissions.includes("projects.manage") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";

  const counts = useMemo(
    () => buildDashboardSummaryCounts(data.tasks, data.projects, today, data.taskStatuses),
    [data.projects, data.taskStatuses, data.tasks, today],
  );
  const attention = useMemo(
    () => buildAttentionTasks(data.tasks, data.employees, today, data.taskStatuses, 5),
    [data.employees, data.taskStatuses, data.tasks, today],
  );
  const projects = useMemo(
    () => (canViewProjects ? buildActiveProjectRows(data.projects, 5) : []),
    [canViewProjects, data.projects],
  );
  const meetings = useMemo(
    () => (canViewMeetings ? buildUpcomingMeetingRows(data.meetings, today, clock, 5) : []),
    [canViewMeetings, clock, data.meetings, today],
  );
  const activity = useMemo(
    () => (canViewActivity ? buildRecentActivityRows(data.activity, 8) : []),
    [canViewActivity, data.activity],
  );

  async function refresh() {
    await reload({ silent: true });
  }

  async function saveTask(next: TaskDraft) {
    if (!business?.id || !next.title.trim()) return { ok: false as const };
    setBusy(true);
    setFormError(null);
    setDraft(next);
    const result = await saveBusinessTask({
      businessId: business.id,
      id: next.id,
      data: taskDraftPayload(next),
    });
    setBusy(false);
    if (!result.ok) {
      setFormError(taskMutationMessage(result.error, t));
      return { ok: false as const };
    }
    if (!next.id && result.id) {
      setDraft((prev) => (prev ? { ...prev, id: result.id } : prev));
    }
    return { ok: true as const, id: result.id };
  }

  if (loading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-10 rounded-2xl bg-white" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-28 rounded-2xl bg-white" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-64 rounded-2xl bg-white" />
          <div className="h-64 rounded-2xl bg-white" />
        </div>
      </div>
    );
  }

  return (
    <>
      <ControlCenterDashboard
        labels={{
          hello: t("work.hello", { name: user.displayName || user.email }),
          subtitle: t("dashboard.controlCenterSubtitle"),
          newTask: t("work.newTask"),
          newProject: t("quick.project"),
          newMeeting: t("quick.meeting"),
          showAll: t("dashboard.showAll"),
          cards: [
            {
              key: "today",
              label: t("dashboard.card.tasksToday"),
              hint: t("dashboard.card.tasksTodayHint"),
              // Exact day only: dateFrom=dateTo=today (not an open-ended range).
              href: `/tasks?dateFrom=${encodeURIComponent(today)}&dateTo=${encodeURIComponent(today)}`,
              icon: ClipboardList,
              tone: "info",
              valueKey: "tasksToday",
            },
            {
              key: "todo",
              label: t("dashboard.card.todo"),
              hint: t("dashboard.card.todoHint"),
              href: "/tasks?filter=todo",
              icon: ListTodo,
              valueKey: "todo",
            },
            {
              key: "progress",
              label: t("dashboard.card.inProgress"),
              hint: t("dashboard.card.inProgressHint"),
              href: "/tasks?tab=progress",
              icon: PlayCircle,
              tone: "info",
              valueKey: "inProgress",
            },
            {
              key: "overdue",
              label: t("dashboard.card.overdue"),
              hint: t("dashboard.card.overdueHint"),
              href: "/tasks?tab=overdue",
              icon: AlertTriangle,
              tone: counts.overdue ? "danger" : "default",
              valueKey: "overdue",
            },
            {
              key: "doneMonth",
              label: t("dashboard.card.completedMonth"),
              hint: t("dashboard.card.completedMonthHint"),
              href: `/tasks?tab=done&completedMonth=${encodeURIComponent(month)}`,
              icon: CheckCircle2,
              tone: "success",
              valueKey: "completedThisMonth",
            },
            {
              key: "projects",
              label: t("dashboard.card.activeProjects"),
              hint: t("dashboard.card.activeProjectsHint"),
              href: "/projects?status=ACTIVE",
              icon: FolderKanban,
              valueKey: "activeProjects",
            },
          ],
          attentionTitle: t("dashboard.section.attention"),
          projectsTitle: t("dashboard.section.activeProjects"),
          activityTitle: t("dashboard.section.recentActivity"),
          meetingsTitle: t("dashboard.section.upcomingMeetings"),
          emptyAttention: t("dashboard.empty.attention"),
          emptyProjects: t("dashboard.empty.projects"),
          emptyActivity: canViewActivity ? t("empty.activity") : t("dashboard.empty.activityForbidden"),
          emptyMeetings: t("empty.meetings"),
          statusLabel: labelOf,
          relativeTime,
        }}
        counts={counts}
        attention={attention}
        projects={projects}
        meetings={meetings}
        activity={activity}
        canCreateTask={canCreateTask}
        canCreateProject={canCreateProject}
        canCreateMeeting={canCreateMeeting}
        canViewActivity={canViewActivity}
        canViewMeetings={canViewMeetings}
        canViewProjects={canViewProjects}
        onNewTask={() => setDraft(emptyTaskDraft(today))}
        extraActions={<WorkLogShortcut />}
      />

      {business?.id && (permissions.includes("leads.view") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER") ? (
        <div className="mt-5">
          <MyLeadActionsToday businessId={business.id} myEmployeeId={membership?.employeeId ?? null} />
        </div>
      ) : null}

      {toast ? (
        <div className="fixed bottom-24 start-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm text-white shadow-lg lg:bottom-8">
          {toast}
        </div>
      ) : null}

      {draft && business?.id ? (
        <TaskFormModal
          draft={draft}
          onChange={setDraft}
          onClose={() => { setDraft(null); setFormError(null); }}
          onSave={(next) => saveTask(next)}
          onSaved={() => {
            setDraft(null);
            setToast(t("tasks.saved"));
            void refresh();
          }}
          busy={busy}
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
          canCreateProject={canCreateProject}
          canCreateDepartment={false}
          showDepartment={false}
          canSetPrice={permissions.includes("finance.setPrice") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER"}
          vatRate={data.settings.vatRate}
          onCatalogRefresh={() => reload({ silent: true })}
          error={formError}
        />
      ) : null}
    </>
  );
}

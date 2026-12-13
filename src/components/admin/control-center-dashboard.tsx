"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  FolderKanban,
  History,
  ListTodo,
  PlayCircle,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { PrimaryButton, StatusBadge } from "@/components/admin/ui";
import { SectionCard } from "@/components/ui/section-card";
import type {
  DashboardAttentionTask,
  DashboardMeetingRow,
  DashboardProjectRow,
  DashboardSummaryCounts,
} from "@/lib/admin/dashboard-summary";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import type { ActivityLog } from "@/types/notification";

const TONES = {
  default: "bg-slate-100 text-slate-700",
  warn: "bg-amber-50 text-amber-700",
  danger: "bg-rose-50 text-rose-700",
  success: "bg-emerald-50 text-emerald-700",
  info: "bg-sky-50 text-sky-700",
};

function SummaryCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: number;
  hint: string;
  href: string;
  icon: LucideIcon;
  tone?: keyof typeof TONES;
}) {
  return (
    <Link
      href={href}
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-600">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{hint}</p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </Link>
  );
}

function SectionEmpty({ message }: { message: string }) {
  return <p className="py-8 text-center text-sm text-slate-500">{message}</p>;
}

export type ControlCenterLabels = {
  hello: string;
  subtitle: string;
  newTask: string;
  newProject: string;
  newMeeting: string;
  showAll: string;
  cards: Array<{
    key: string;
    label: string;
    hint: string;
    href: string;
    icon: LucideIcon;
    tone?: keyof typeof TONES;
    valueKey: keyof DashboardSummaryCounts;
  }>;
  attentionTitle: string;
  projectsTitle: string;
  activityTitle: string;
  meetingsTitle: string;
  emptyAttention: string;
  emptyProjects: string;
  emptyActivity: string;
  emptyMeetings: string;
  statusLabel: (status: string) => string;
  relativeTime: (value: unknown) => string;
};

export function ControlCenterDashboard({
  labels,
  counts,
  attention,
  projects,
  meetings,
  activity,
  canCreateTask,
  canCreateProject,
  canCreateMeeting,
  canViewActivity,
  canViewMeetings,
  canViewProjects,
  onNewTask,
  extraActions,
}: {
  labels: ControlCenterLabels;
  counts: DashboardSummaryCounts;
  attention: DashboardAttentionTask[];
  projects: DashboardProjectRow[];
  meetings: DashboardMeetingRow[];
  activity: ActivityLog[];
  canCreateTask: boolean;
  canCreateProject: boolean;
  canCreateMeeting: boolean;
  canViewActivity: boolean;
  canViewMeetings: boolean;
  canViewProjects: boolean;
  onNewTask?: () => void;
  /** Extra header buttons (e.g. the work-log shortcut). */
  extraActions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5" dir="rtl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold leading-tight text-[#0F172A]">{labels.hello}</h1>
          <p className="mt-1 text-sm text-slate-500">{labels.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {extraActions}
          {canCreateTask ? (
            <PrimaryButton onClick={() => onNewTask?.()}>
              <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> {labels.newTask}</span>
            </PrimaryButton>
          ) : null}
          {canCreateProject ? (
            <Link href="/projects?new=1" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700">
              {labels.newProject}
            </Link>
          ) : null}
          {canCreateMeeting ? (
            <Link href="/meetings?new=1" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700">
              {labels.newMeeting}
            </Link>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {labels.cards.map((card) => (
          <SummaryCard
            key={card.key}
            label={card.label}
            value={counts[card.valueKey]}
            hint={card.hint}
            href={card.href}
            icon={card.icon}
            tone={card.tone}
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title={labels.attentionTitle}
          action={<Link href="/tasks" className="text-sm font-medium text-slate-600 hover:text-slate-900">{labels.showAll}</Link>}
        >
          {attention.length ? (
            <ul className="divide-y divide-slate-100">
              {attention.map((item) => (
                <li key={item.id}>
                  <Link href={`/tasks?taskId=${encodeURIComponent(item.id)}`} className="flex items-start justify-between gap-3 py-3 hover:bg-slate-50/80">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{item.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.assigneeName}
                        {item.dueDate ? ` · ${formatDateDisplay(item.dueDate)}` : ""}
                      </p>
                    </div>
                    <StatusBadge value={item.status} label={labels.statusLabel(item.status)} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <SectionEmpty message={labels.emptyAttention} />
          )}
        </SectionCard>

        <SectionCard
          title={labels.projectsTitle}
          action={canViewProjects ? <Link href="/projects" className="text-sm font-medium text-slate-600 hover:text-slate-900">{labels.showAll}</Link> : null}
        >
          {projects.length ? (
            <ul className="divide-y divide-slate-100">
              {projects.map((item) => (
                <li key={item.id}>
                  <Link href={`/projects/${item.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50/80">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{item.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{labels.statusLabel(item.status)}</p>
                    </div>
                    <div className="flex min-w-[5.5rem] flex-col items-end gap-1">
                      <span className="text-sm font-semibold tabular-nums text-slate-800">{item.progress}%</span>
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                        <span className="block h-full rounded-full bg-slate-700" style={{ width: `${item.progress}%` }} />
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <SectionEmpty message={labels.emptyProjects} />
          )}
        </SectionCard>

        <SectionCard title={labels.activityTitle}>
          {canViewActivity ? (
            activity.length ? (
              <ul className="divide-y divide-slate-100">
                {activity.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 py-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                      <History className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800">{item.message || item.action}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{labels.relativeTime(item.createdAt) || "—"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <SectionEmpty message={labels.emptyActivity} />
            )
          ) : (
            <SectionEmpty message={labels.emptyActivity} />
          )}
        </SectionCard>

        <SectionCard
          title={labels.meetingsTitle}
          action={canViewMeetings ? <Link href="/meetings" className="text-sm font-medium text-slate-600 hover:text-slate-900">{labels.showAll}</Link> : null}
        >
          {meetings.length ? (
            <ul className="divide-y divide-slate-100">
              {meetings.map((item) => (
                <li key={item.id}>
                  <Link href="/meetings" className="flex items-start justify-between gap-3 py-3 hover:bg-slate-50/80">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{item.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatDateDisplay(item.date)}
                        {item.startTime ? ` · ${item.startTime}` : ""}
                      </p>
                    </div>
                    <CalendarRange className="h-4 w-4 shrink-0 text-slate-400" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <SectionEmpty message={labels.emptyMeetings} />
          )}
        </SectionCard>
      </div>
    </div>
  );
}

export const CONTROL_CENTER_CARD_ICONS = {
  ClipboardList,
  ListTodo,
  PlayCircle,
  AlertTriangle,
  CheckCircle2,
  FolderKanban,
};

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, ClipboardList, FolderKanban, Lock, Plus, Repeat, Search, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { ClientTypeTags } from "@/components/tasks/client-picker";
import type { PickerClient, PickerTask } from "@/lib/work-log/client";
import type { WorkLogEntry } from "@/types/work-log";

export type WorkSubject = Pick<WorkLogEntry, "clientId" | "clientName" | "projectId" | "projectName" | "taskId" | "taskTitle">;

export const EMPTY_SUBJECT: WorkSubject = { clientId: null, clientName: "", projectId: null, projectName: "", taskId: null, taskTitle: "" };

function matches(value: string, query: string) {
  return value.toLowerCase().includes(query);
}

/** Row values for a picked task: its client and project come with it (and stay locked). */
export function subjectFromTask(task: PickerTask, clients: PickerClient[]): WorkSubject {
  const clientId = task.clientId ?? clients.find((group) => group.name && group.name === task.clientName)?.clientId ?? null;
  return {
    taskId: task.id,
    taskTitle: task.title,
    clientId,
    clientName: task.clientName,
    projectId: task.projectId,
    projectName: task.projectName,
  };
}

export function subjectLabel(value: WorkSubject) {
  const target = value.clientName && value.projectName ? `${value.clientName} · ${value.projectName}` : value.projectName || value.clientName;
  return { title: value.taskTitle || target, sub: value.taskTitle ? target : "" };
}

/**
 * "על מה עבדת?" — one search over the employee's open tasks, clients and projects.
 * A task brings its client and project with it; a client or project alone means "no specific task".
 */
export function WorkSubjectPicker({
  value,
  clients,
  tasks,
  onChange,
  onNewTask,
  disabled,
  invalid,
}: {
  value: WorkSubject;
  clients: PickerClient[];
  tasks: PickerTask[];
  onChange: (next: WorkSubject) => void;
  onNewTask?: () => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const needle = query.trim().toLowerCase();
  const openTasks = useMemo(() => {
    const list = tasks.filter((task) => !task.doneToday);
    // Today's work first, then the rest.
    const sorted = [...list].sort((a, b) => Number(b.today) - Number(a.today));
    if (!needle) return sorted;
    return sorted.filter((task) => matches(`${task.title} ${task.clientName} ${task.projectName}`, needle));
  }, [needle, tasks]);

  const groups = useMemo(() => {
    if (!needle) return clients;
    return clients
      .map((group) => {
        if (group.name && matches(group.name, needle)) return group;
        const projects = group.projects.filter((project) => matches(project.name, needle));
        return projects.length ? { ...group, projects } : null;
      })
      .filter((group): group is PickerClient => group !== null);
  }, [clients, needle]);

  function pick(next: WorkSubject) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  const label = subjectLabel(value);
  const hasValue = Boolean(label.title);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((state) => !state)}
        data-testid="work-subject-picker"
        className={`${inputClass} flex h-auto min-h-11 items-center justify-between gap-2 py-1.5 text-start disabled:opacity-70 ${invalid ? "border-red-200 ring-2 ring-red-200" : ""}`}
      >
        <span className="min-w-0 flex-1">
          <span className={`flex items-center gap-1.5 truncate ${hasValue ? "font-medium text-slate-900" : "text-slate-400"}`}>
            {value.taskId ? <ClipboardList className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" /> : null}
            <span className="truncate">{label.title || t("workLog.whatDidYouWork")}</span>
          </span>
          {label.sub ? (
            <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500">
              <Lock className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{label.sub}</span>
            </span>
          ) : null}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open ? (
        <div className="absolute inset-x-0 z-40 mt-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("workLog.searchSubject")}
              className="h-11 w-full bg-transparent text-sm text-slate-900 outline-none"
            />
            {hasValue ? (
              <button
                type="button"
                onClick={() => pick(EMPTY_SUBJECT)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" /> {t("workLog.clearTarget")}
              </button>
            ) : null}
          </div>
          <div role="listbox" className="max-h-80 overflow-y-auto p-1">
            <p className="px-3 pb-1 pt-2 text-xs font-semibold text-slate-400">{t("workLog.openTasks")}</p>
            {openTasks.length ? openTasks.map((task) => {
              const selected = value.taskId === task.id;
              const sub = [task.clientName, task.projectName].filter(Boolean).join(" · ");
              return (
                <button
                  key={task.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => pick(subjectFromTask(task, clients))}
                  className={`flex w-full items-start gap-2 rounded-xl px-3 py-2 text-start text-sm hover:bg-slate-50 ${selected ? "bg-slate-100" : ""}`}
                >
                  {task.repeating ? <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" /> : <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-800">{task.title}</span>
                    {sub ? <span className="block truncate text-xs text-slate-500">{sub}</span> : null}
                  </span>
                  {task.today ? <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">{t("common.today")}</span> : null}
                </button>
              );
            }) : (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="text-sm text-slate-500">{t("workLog.noOpenTasks")}</span>
                {onNewTask && !needle ? (
                  <button
                    type="button"
                    onClick={() => { setOpen(false); onNewTask(); }}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-[var(--brand-primary)] px-3 text-xs font-semibold text-[var(--brand-primary)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> {t("workLog.newTask")}
                  </button>
                ) : null}
              </div>
            )}

            <p className="mt-1 border-t border-slate-100 px-3 pb-1 pt-2 text-xs font-semibold text-slate-400">{t("workLog.clientsProjects")}</p>
            {groups.length ? groups.map((group) => (
              <div key={group.key} className="py-0.5">
                {group.name ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!value.taskId && !value.projectId && value.clientName === group.name}
                    onClick={() => pick({ ...EMPTY_SUBJECT, clientId: group.clientId, clientName: group.name })}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Building2 className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                    <span className="truncate">{group.name}</span>
                    <ClientTypeTags types={group.clientTypes} />
                  </button>
                ) : (
                  <p className="px-3 pb-1 pt-2 text-xs font-semibold text-slate-400">{t("workLog.noClient")}</p>
                )}
                {group.projects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    role="option"
                    aria-selected={!value.taskId && value.projectId === project.id}
                    onClick={() => pick({ ...EMPTY_SUBJECT, clientId: group.clientId, clientName: group.name, projectId: project.id, projectName: project.name })}
                    className="flex w-full items-center gap-2 rounded-xl py-2 pe-3 ps-8 text-start text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{project.name}</span>
                  </button>
                ))}
              </div>
            )) : <p className="px-3 py-3 text-center text-sm text-slate-500">{t("workLog.noTargets")}</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}

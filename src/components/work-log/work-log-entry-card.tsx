"use client";

import { Copy, Timer, Trash2 } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { WorkTargetPicker } from "@/components/work-log/work-target-picker";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import type { MessageKey } from "@/lib/i18n/types";
import type { PickerClient, PickerTask } from "@/lib/work-log/client";
import { entryMinutes, type EntryProblem } from "@/lib/work-log/rules";
import { WORK_LOG_ACTIVITY_TYPES, type WorkLogEntry } from "@/types/work-log";

const QUICK_DESCRIPTIONS: MessageKey[] = [
  "workLog.quick.updates",
  "workLog.quick.zoom",
  "workLog.quick.requests",
  "workLog.quick.phone",
];

const PROBLEM_KEYS: Record<EntryProblem, MessageKey> = {
  TARGET: "workLog.problem.TARGET",
  DESCRIPTION: "workLog.problem.DESCRIPTION",
  TIME: "workLog.problem.TIME",
};

function chipClass(active: boolean) {
  return `inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium transition touch-manipulation ${
    active
      ? "border-transparent bg-[var(--brand-primary)] text-white"
      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
  }`;
}

export function WorkLogEntryCard({
  entry,
  index,
  clients,
  tasks,
  editable,
  problem,
  onChange,
  onRemove,
  onDuplicate,
}: {
  entry: WorkLogEntry;
  index: number;
  clients: PickerClient[];
  tasks: PickerTask[];
  editable: boolean;
  problem: EntryProblem | null;
  onChange: (patch: Partial<WorkLogEntry>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const { t } = useI18n();
  const minutes = entryMinutes(entry);
  const hours = Math.floor(entry.minutes / 60);
  const restMinutes = entry.minutes % 60;
  const taskKnown = !entry.taskId || tasks.some((task) => task.id === entry.taskId);

  function pickTask(taskId: string) {
    if (!taskId) {
      onChange({ taskId: null, taskTitle: "" });
      return;
    }
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    const patch: Partial<WorkLogEntry> = { taskId: task.id, taskTitle: task.title };
    // Fill the client/project from the task when the row has none yet.
    if (!entry.clientName && !entry.projectName && (task.projectId || task.clientName)) {
      patch.projectId = task.projectId;
      patch.projectName = task.projectName;
      patch.clientName = task.clientName;
      patch.clientId = clients.find((group) => group.name === task.clientName)?.clientId ?? null;
    }
    onChange(patch);
  }

  function setDuration(nextHours: number, nextMinutes: number) {
    const safeHours = Math.min(24, Math.max(0, Number.isFinite(nextHours) ? Math.floor(nextHours) : 0));
    const safeMinutes = Math.min(59, Math.max(0, Number.isFinite(nextMinutes) ? Math.floor(nextMinutes) : 0));
    onChange({ minutes: Math.min(24 * 60, safeHours * 60 + safeMinutes) });
  }

  return (
    <article
      className={`rounded-2xl border bg-white p-3 shadow-[var(--shadow)] sm:p-4 ${problem ? "border-red-200" : "border-[var(--line)]"}`}
      data-entry-id={entry.id}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[rgb(var(--brand-primary-rgb)/0.12)] text-xs text-[var(--brand-primary)]">{index + 1}</span>
          {entry.sourceSessionId ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
              <Timer className="h-3 w-3" /> {t("workLog.fromTimer")}
            </span>
          ) : null}
        </p>
        <div className="flex items-center gap-1">
          <span className="me-1 rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold tabular-nums text-slate-700">{formatHoursMinutes(minutes)}</span>
          {editable ? (
            <>
              <button type="button" onClick={onDuplicate} title={t("workLog.duplicateRow")} aria-label={t("workLog.duplicateRow")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <Copy className="h-4 w-4" />
              </button>
              <button type="button" onClick={onRemove} title={t("workLog.removeRow")} aria-label={t("workLog.removeRow")} className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.target")} *</span>
          <WorkTargetPicker
            value={entry}
            clients={clients}
            disabled={!editable}
            invalid={problem === "TARGET"}
            onChange={(target) => onChange(target)}
          />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.task")}</span>
          <select className={inputClass} value={entry.taskId ?? ""} disabled={!editable} onChange={(event) => pickTask(event.target.value)}>
            <option value="">{t("workLog.noTask")}</option>
            {!taskKnown ? <option value={entry.taskId!}>{entry.taskTitle || "—"}</option> : null}
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.projectName ? `${task.title} · ${task.projectName}` : task.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="mt-3 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.description")} *</span>
        <textarea
          rows={2}
          value={entry.description}
          disabled={!editable}
          maxLength={2000}
          onChange={(event) => onChange({ description: event.target.value })}
          placeholder={t("workLog.descriptionPlaceholder")}
          className={`${inputClass} h-auto min-h-[4.25rem] py-2 ${problem === "DESCRIPTION" ? "border-red-200 ring-2 ring-red-200" : ""}`}
        />
      </label>
      {editable ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {QUICK_DESCRIPTIONS.map((key) => (
            <button key={key} type="button" className={chipClass(false)} onClick={() => onChange({ description: entry.description ? `${entry.description}, ${t(key)}` : t(key) })}>
              + {t(key)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.activityType")}</span>
          <div className="flex flex-wrap gap-1.5">
            {WORK_LOG_ACTIVITY_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                disabled={!editable}
                aria-pressed={entry.activityType === type}
                className={chipClass(entry.activityType === type)}
                onClick={() => onChange({ activityType: entry.activityType === type ? null : type })}
              >
                {t(`workLog.activity.${type}` as MessageKey)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-700">{t("workLog.time")} *</span>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
              {(["DURATION", "RANGE"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!editable}
                  onClick={() => onChange(mode === "RANGE"
                    ? { timeMode: "RANGE" }
                    : { timeMode: "DURATION", minutes: minutes || entry.minutes, startTime: null, endTime: null })}
                  className={`h-7 rounded-md px-2.5 font-medium ${entry.timeMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
                >
                  {mode === "DURATION" ? t("workLog.timeDuration") : t("workLog.timeRange")}
                </button>
              ))}
            </div>
          </div>
          {entry.timeMode === "DURATION" ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="relative block">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={24}
                  value={hours || ""}
                  placeholder="0"
                  disabled={!editable}
                  onChange={(event) => setDuration(Number(event.target.value), restMinutes)}
                  className={`${inputClass} pe-14 tabular-nums ${problem === "TIME" ? "border-red-200 ring-2 ring-red-200" : ""}`}
                  aria-label={t("workLog.hours")}
                />
                <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-slate-500">{t("workLog.hours")}</span>
              </label>
              <label className="relative block">
                <select
                  value={restMinutes}
                  disabled={!editable}
                  onChange={(event) => setDuration(hours, Number(event.target.value))}
                  className={`${inputClass} pe-14 tabular-nums`}
                  aria-label={t("workLog.minutes")}
                >
                  {Array.from(new Set([...Array.from({ length: 12 }, (_, step) => step * 5), restMinutes])).sort((a, b) => a - b).map((value) => (
                    <option key={value} value={value}>{String(value).padStart(2, "0")}</option>
                  ))}
                </select>
                <span className="pointer-events-none absolute inset-y-0 end-8 flex items-center text-xs text-slate-500">{t("workLog.minutes")}</span>
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="time"
                value={entry.startTime ?? ""}
                disabled={!editable}
                onChange={(event) => onChange({ startTime: event.target.value || null })}
                className={`${inputClass} tabular-nums ${problem === "TIME" ? "border-red-200 ring-2 ring-red-200" : ""}`}
                aria-label={t("common.start")}
              />
              <input
                type="time"
                value={entry.endTime ?? ""}
                disabled={!editable}
                onChange={(event) => onChange({ endTime: event.target.value || null })}
                className={`${inputClass} tabular-nums ${problem === "TIME" ? "border-red-200 ring-2 ring-red-200" : ""}`}
                aria-label={t("common.end")}
              />
            </div>
          )}
        </div>
      </div>

      {problem ? <p className="mt-2 text-xs font-medium text-red-600">{t(PROBLEM_KEYS[problem])}</p> : null}
    </article>
  );
}

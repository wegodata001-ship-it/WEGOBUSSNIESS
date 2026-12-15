"use client";

import { useState } from "react";
import { ChevronDown, Copy, Timer, Trash2 } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { WorkSubjectPicker } from "@/components/work-log/work-subject-picker";
import { useBusinessContext } from "@/components/providers/business-context";
import { TaskTypeTag } from "@/components/tasks/task-type-field";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import type { MessageKey } from "@/lib/i18n/types";
import type { PickerClient, PickerTask } from "@/lib/work-log/client";
import {
  applyTimeEdit,
  clockDuration,
  taskHoursForRow,
  taskTimesOn,
  timeIssue,
  type DerivedClock,
  type TimeEdit,
} from "@/lib/work-log/entry-time";
import { entryMinutes, parseDurationInput, type EntryProblem } from "@/lib/work-log/rules";
import { WORK_LOG_ACTIVITY_TYPES, type WorkLogEntry } from "@/types/work-log";

const QUICK_DESCRIPTIONS: MessageKey[] = [
  "workLog.quick.updates",
  "workLog.quick.zoom",
  "workLog.quick.requests",
  "workLog.quick.phone",
];

const QUICK_MINUTES: Array<{ minutes: number; key: MessageKey }> = [
  { minutes: 15, key: "workLog.dur.15" },
  { minutes: 30, key: "workLog.dur.30" },
  { minutes: 60, key: "workLog.dur.60" },
  { minutes: 120, key: "workLog.dur.120" },
];

const PROBLEM_KEYS: Record<EntryProblem, MessageKey> = {
  TARGET: "workLog.problem.TARGET",
  DESCRIPTION: "workLog.problem.DESCRIPTION",
  TIME: "workLog.problem.TIME",
};

function chipClass(active: boolean) {
  return `inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium transition touch-manipulation disabled:opacity-60 ${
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
  date,
  today,
  editable,
  problem,
  onChange,
  onRemove,
  onDuplicate,
  onNewTask,
}: {
  entry: WorkLogEntry;
  index: number;
  clients: PickerClient[];
  tasks: PickerTask[];
  /** Day of the log and today in the business zone (a task brings its hours only for its own day). */
  date: string;
  today: string;
  editable: boolean;
  problem: EntryProblem | null;
  onChange: (patch: Partial<WorkLogEntry>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onNewTask?: () => void;
}) {
  const { t } = useI18n();
  const { business } = useBusinessContext();
  const minutes = entryMinutes(entry);
  // "עוד" starts open when the row already has an activity type.
  const [more, setMore] = useState(() => Boolean(entry.activityType));
  const [typed, setTyped] = useState<string | null>(null);
  // Which clock field this screen computed, so it keeps following while the employee types.
  const [derived, setDerived] = useState<DerivedClock>(null);
  const issue = timeIssue(entry);

  function editTime(edit: TimeEdit) {
    const result = applyTimeEdit(entry, edit, derived);
    setDerived(result.derived);
    // From now on the employee's times win: nothing fills them automatically again.
    onChange({ ...result.time, timeEdited: true });
  }

  function setQuick(next: number) {
    setTyped(null);
    editTime({ field: "minutes", value: next });
  }

  function commitTyped(raw: string) {
    setTyped(raw);
    // An emptied field is a deletion (it also clears the end computed from it).
    if (!raw.trim()) {
      editTime({ field: "minutes", value: 0 });
      return;
    }
    const parsed = parseDurationInput(raw);
    if (parsed !== null) editTime({ field: "minutes", value: parsed });
  }

  return (
    <article
      className={`rounded-2xl border bg-white p-3 shadow-[var(--shadow)] sm:p-4 ${problem ? "border-red-200" : "border-[var(--line)]"}`}
      data-entry-id={entry.id}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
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

      <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.whatDidYouWork")} *</span>
      <WorkSubjectPicker
        value={entry}
        clients={clients}
        tasks={tasks}
        disabled={!editable}
        invalid={problem === "TARGET"}
        onNewTask={onNewTask}
        onChange={(subject) => {
          // A task with its own hours for this day fills them on the first pick in an untouched row only.
          const task = subject.taskId ? tasks.find((item) => item.id === subject.taskId) : undefined;
          const hours = taskHoursForRow(entry, task ? taskTimesOn(task, date, today) : null);
          onChange({
            ...subject,
            // A task gives the row a ready description; anything typed by hand is kept.
            description: entry.description || subject.taskTitle,
            ...(hours ?? {}),
          });
        }}
      />

      {(() => {
        // "סוג משימה" of the picked task, as on the task card.
        const picked = entry.taskId ? tasks.find((item) => item.id === entry.taskId) : undefined;
        return picked ? <TaskTypeTag businessId={business?.id} id={picked.taskType} className="mt-1.5" /> : null;
      })()}

      <input
        value={entry.description}
        disabled={!editable}
        maxLength={2000}
        onChange={(event) => onChange({ description: event.target.value })}
        placeholder={entry.taskId ? t("workLog.descriptionOptional") : `${t("workLog.descriptionPlaceholder")} *`}
        aria-label={t("workLog.description")}
        className={`${inputClass} mt-2 ${problem === "DESCRIPTION" ? "border-red-200 ring-2 ring-red-200" : ""}`}
      />

      <div className="mt-3">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("workLog.howLong")} *</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_MINUTES.map((item) => (
            <button
              key={item.minutes}
              type="button"
              disabled={!editable}
              aria-pressed={minutes === item.minutes}
              className={chipClass(minutes === item.minutes)}
              onClick={() => setQuick(item.minutes)}
            >
              {t(item.key)}
            </button>
          ))}
          <input
            dir="ltr"
            inputMode="decimal"
            disabled={!editable}
            value={typed ?? (minutes ? clockDuration(minutes) : "")}
            onChange={(event) => commitTyped(event.target.value)}
            onBlur={() => setTyped(null)}
            placeholder={t("workLog.durationPlaceholder")}
            aria-label={t("workLog.typeDuration")}
            className={`${inputClass} w-28 text-center tabular-nums placeholder:text-slate-300 dark:placeholder:text-slate-600 ${problem === "TIME" ? "border-red-200 ring-2 ring-red-200" : ""}`}
          />
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((state) => !state)}
            className="ms-auto inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
          >
            {t("workLog.more")} <ChevronDown className={`h-3.5 w-3.5 transition ${more ? "rotate-180" : ""}`} />
          </button>
        </div>

        {/* Start and end: own labels, a clear gap and an arrow; one under the other on a phone. */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3" data-testid="work-log-clock">
          <label className="block sm:w-36">
            <span className="mb-1 block text-xs font-medium text-slate-600">{t("common.start")}</span>
            <input
              type="time"
              value={entry.startTime ?? ""}
              disabled={!editable}
              onChange={(event) => editTime({ field: "start", value: event.target.value || null })}
              className={`${inputClass} tabular-nums`}
            />
          </label>
          <span aria-hidden className="hidden h-11 items-center px-1 text-lg text-slate-400 sm:flex">←</span>
          <label className="block sm:w-36">
            <span className="mb-1 block text-xs font-medium text-slate-600">{t("common.end")}</span>
            <input
              type="time"
              value={entry.endTime ?? ""}
              disabled={!editable}
              onChange={(event) => editTime({ field: "end", value: event.target.value || null })}
              className={`${inputClass} tabular-nums ${issue ? "border-red-200 ring-2 ring-red-200" : ""}`}
            />
          </label>
          {minutes > 0 ? (
            <span className="flex items-center text-sm font-semibold tabular-nums text-slate-700 sm:h-11" dir="ltr">= {clockDuration(minutes)}</span>
          ) : null}
        </div>
        {issue ? <p className="mt-1 text-xs font-medium text-red-600" role="alert">{t("workLog.endBeforeStart")}</p> : null}
      </div>

      {more ? (
        <div className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-3 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-slate-600">{t("workLog.activityType")}</span>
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
          {editable ? (
            <div className="flex flex-wrap gap-1.5 lg:col-span-2">
              {QUICK_DESCRIPTIONS.map((key) => (
                <button key={key} type="button" className={chipClass(false)} onClick={() => onChange({ description: entry.description ? `${entry.description}, ${t(key)}` : t(key) })}>
                  + {t(key)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {problem ? <p className="mt-2 text-xs font-medium text-red-600">{t(PROBLEM_KEYS[problem])}</p> : null}
    </article>
  );
}

"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Clock, X } from "lucide-react";
import { GhostButton, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { saveTaskWork } from "@/lib/business/api";
import type { MessageKey } from "@/lib/i18n/types";
import { isRepeating, occursOn } from "@/lib/tasks/recurrence";
import { ddmmyyyy, taskTimeLabel, taskTimesForDay, timesOnDate, type TimesScope } from "@/lib/tasks/task-schedule";
import type { Task } from "@/types/task";

const TIME_ERRORS: Record<string, MessageKey> = {
  INVALID_TIME: "taskWhen.errTime",
  END_BEFORE_START: "taskWhen.errOrder",
  NOT_ON_DAY: "taskWhen.errDay",
  INVALID_DATE: "taskWhen.errDay",
  FORBIDDEN: "taskWhen.errForbidden",
};

export { ddmmyyyy };

/**
 * The hours of a task, written one way everywhere: "08:00–15:30 · 7:30". The clocks sit in their own
 * left-to-right island (bdi dir="ltr"), so they never flip or mix with the Hebrew/Arabic around them.
 * "שונה להיום" follows when that day's hours were changed for that day only.
 */
export function TaskTimeText({
  startTime,
  endTime,
  exception = false,
  className = "",
}: {
  startTime: string | null | undefined;
  endTime: string | null | undefined;
  exception?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <bdi dir="ltr" className="whitespace-nowrap tabular-nums" data-testid="task-time-text">{taskTimeLabel(startTime, endTime)}</bdi>
      {exception ? (
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700" data-testid="task-time-changed">
          {t("taskWhen.todayOnlyTag")}
        </span>
      ) : null}
    </span>
  );
}

/**
 * "עריכת שעות" for one day of a task. A repeating task asks "רק להיום" (or "רק ל-DD/MM/YYYY" for another
 * day) or "לכל הימים הבאים"; a one-time task just gets new hours. The server checks who may do it.
 */
export function TaskTimesForm({
  task,
  date,
  today,
  businessId,
  onSaved,
  onCancel,
}: {
  task: Task;
  /** The day whose hours are edited. */
  date: string;
  today: string;
  businessId: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const repeating = isRepeating(task.repeat);
  const firstDay = task.scheduledDate || task.startDate || task.dueDate || null;
  const onDay = repeating && occursOn(task.repeat, firstDay, date);
  const shown = onDay ? timesOnDate(task, date) : { startTime: task.startTime, endTime: task.endTime };
  const [start, setStart] = useState(shown.startTime ?? "");
  const [end, setEnd] = useState(shown.endTime ?? "");
  const [scope, setScope] = useState<TimesScope>(onDay ? "day" : "series");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    const result = await saveTaskWork({
      businessId,
      id: task.id,
      data: { startTime: start.trim(), endTime: end.trim(), scope: repeating ? scope : "series", date },
    });
    setBusy(false);
    if (!result.ok) {
      setError(t(TIME_ERRORS[result.error] ?? "common.failed"));
      return;
    }
    onSaved();
  }

  return (
    <div className="space-y-3" data-testid="task-times-editor">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">{t("work.startTime")}</span>
          <input className={inputClass} dir="ltr" inputMode="numeric" placeholder="09:00" value={start} onChange={(event) => setStart(event.target.value)} data-testid="task-times-start" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">{t("work.endTime")}</span>
          <input className={inputClass} dir="ltr" inputMode="numeric" placeholder="10:00" value={end} onChange={(event) => setEnd(event.target.value)} data-testid="task-times-end" />
        </label>
      </div>
      {repeating ? (
        <fieldset className="space-y-1.5 text-sm text-slate-700">
          <legend className="mb-1 text-xs font-semibold text-slate-600">{t("taskWhen.scopeQuestion")}</legend>
          {onDay ? (
            <label className="flex min-h-9 items-center gap-2">
              <input type="radio" name={`times-scope-${task.id}-${date}`} checked={scope === "day"} onChange={() => setScope("day")} data-testid="task-times-scope-day" />
              {date === today ? t("taskWhen.scopeDay") : <span>{t("taskWhen.scopeThisDay")} <bdi dir="ltr">{ddmmyyyy(date)}</bdi></span>}
            </label>
          ) : null}
          <label className="flex min-h-9 items-center gap-2">
            <input type="radio" name={`times-scope-${task.id}-${date}`} checked={scope === "series"} onChange={() => setScope("series")} data-testid="task-times-scope-series" />
            {t("taskWhen.scopeSeries")}
          </label>
        </fieldset>
      ) : null}
      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <GhostButton disabled={busy} onClick={onCancel}>{t("common.cancel")}</GhostButton>
        <PrimaryButton disabled={busy || !start.trim() || !end.trim()} onClick={() => void save()}>
          {busy ? t("work.saving") : t("common.save")}
        </PrimaryButton>
      </div>
    </div>
  );
}

/** A small "עריכת שעות" window (a bottom sheet on a phone) around TaskTimesForm. */
export function TaskTimesDialog({
  task,
  date,
  today,
  businessId,
  onClose,
  onSaved,
}: {
  task: Task;
  date: string;
  today: string;
  businessId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={t("taskWhen.editTimes")}>
      <div
        className="w-full max-w-sm rounded-t-2xl border border-[var(--line)] bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-4"
        onClick={(event) => event.stopPropagation()}
        data-testid="task-times-dialog"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-base font-semibold text-slate-900">{t("taskWhen.editTimes")}</p>
            <p className="truncate text-xs text-slate-500">
              {task.title} · <bdi dir="ltr">{ddmmyyyy(date)}</bdi>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-50">
            <X className="h-4 w-4" />
          </button>
        </div>
        <TaskTimesForm task={task} date={date} today={today} businessId={businessId} onCancel={onClose} onSaved={() => { onSaved(); onClose(); }} />
      </div>
    </div>
  );
}

/**
 * The "זמן" of a task in a table row or card: the hours of `day` (for a repeating task that comes up
 * that day, that day's own hours) and, for whoever may change them, a small clock that opens
 * "עריכת שעות" right there.
 */
export function TaskTimeCell({
  task,
  day,
  today,
  businessId,
  canEdit,
  onSaved,
  className = "",
}: {
  task: Task;
  day: string;
  today: string;
  businessId: string | null | undefined;
  canEdit: boolean;
  onSaved: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const times = taskTimesForDay(task, day);
  const editable = canEdit && Boolean(businessId);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} data-testid="task-time-cell">
      {editable ? (
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); setOpen(true); }}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-1 text-start hover:bg-slate-50 hover:text-[var(--brand-primary)]"
          title={t("taskWhen.editTimes")}
          aria-label={t("taskWhen.editTimes")}
          data-testid="task-time-edit"
        >
          <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
          <TaskTimeText startTime={times.startTime} endTime={times.endTime} exception={times.exception} />
        </button>
      ) : (
        <TaskTimeText startTime={times.startTime} endTime={times.endTime} exception={times.exception} />
      )}
      {open && businessId ? createPortal(
        <TaskTimesDialog
          task={task}
          date={times.day ?? day}
          today={today}
          businessId={businessId}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
        />,
        document.body,
      ) : null}
    </span>
  );
}

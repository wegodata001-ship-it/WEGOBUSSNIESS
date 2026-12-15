"use client";

import { useState } from "react";
import { Clock } from "lucide-react";
import { GhostButton, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { saveTaskWork } from "@/lib/business/api";
import type { MessageKey } from "@/lib/i18n/types";
import { isRepeating, occursOn } from "@/lib/tasks/recurrence";
import { compactWeekdays, timesOnDate, type TimesScope } from "@/lib/tasks/task-schedule";
import type { Task } from "@/types/task";

const WEEK_LETTERS = {
  he: ["א", "ב", "ג", "ד", "ה", "ו", "ש"],
  ar: ["أح", "إث", "ثل", "أر", "خم", "جم", "سب"],
} as const;

const TIME_ERRORS: Record<string, MessageKey> = {
  INVALID_TIME: "taskWhen.errTime",
  END_BEFORE_START: "taskWhen.errOrder",
  NOT_ON_DAY: "taskWhen.errDay",
  INVALID_DATE: "taskWhen.errDay",
  FORBIDDEN: "taskWhen.errForbidden",
};

export function displayDate(date: string | null | undefined) {
  if (!date) return "—";
  const [year, month, day] = date.split("-");
  return year && month && day ? `${day}/${month}/${year}` : date;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="flex justify-between gap-3">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 text-end text-slate-800">{children}</span>
    </p>
  );
}

/**
 * "מתי" in the task details: day, hours, repeat (with its end), and the deadline — "עד תאריך" for a
 * repeating task. "עריכת שעות" for whoever may change the hours; a repeating task asks
 * "רק להיום" (an exception for today) or "לכל הימים הבאים" (the series).
 */
export function TaskWhenSection({
  task,
  today,
  businessId,
  canEditTimes,
  onSaved,
}: {
  task: Task;
  today: string;
  businessId: string;
  canEditTimes: boolean;
  onSaved: () => void;
}) {
  const { t, locale } = useI18n();
  const repeating = isRepeating(task.repeat);
  const firstDay = task.scheduledDate || task.startDate || task.dueDate || null;
  const onToday = repeating && occursOn(task.repeat, firstDay, today);
  // A repeating task shows today's hours when today is one of its days (an exception wins).
  const shown = repeating && onToday ? timesOnDate(task, today) : { startTime: task.startTime, endTime: task.endTime, exception: false };
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [scope, setScope] = useState<TimesScope>("day");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openEditor() {
    setStart(shown.startTime ?? "");
    setEnd(shown.endTime ?? "");
    setScope(onToday ? "day" : "series");
    setError("");
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    setError("");
    const result = await saveTaskWork({
      businessId,
      id: task.id,
      data: { startTime: start.trim(), endTime: end.trim(), scope: repeating ? scope : "series", date: today },
    });
    setBusy(false);
    if (!result.ok) {
      setError(t(TIME_ERRORS[result.error] ?? "common.failed"));
      return;
    }
    setEditing(false);
    onSaved();
  }

  const repeatText = (() => {
    if (!repeating || !task.repeat) return "";
    const rule = task.repeat;
    if (rule.kind === "WEEKDAYS") return compactWeekdays(rule.weekdays, WEEK_LETTERS[locale === "ar" ? "ar" : "he"]);
    if (rule.kind === "DATES") {
      const list = rule.dates.slice(0, 3).map(displayDate).join(", ");
      return rule.dates.length > 3 ? `${list}…` : list;
    }
    return t(`repeat.${rule.kind}` as MessageKey);
  })();
  const hours = shown.startTime ? `${shown.startTime}${shown.endTime ? `–${shown.endTime}` : ""}` : "—";

  return (
    <section className="rounded-2xl border border-[var(--line)] p-3" data-testid="task-when">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{t("taskWhen.title")}</p>
        {canEditTimes && !editing ? (
          <button type="button" onClick={openEditor} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--brand-primary)] hover:underline" data-testid="task-edit-times">
            <Clock className="h-3.5 w-3.5" /> {t("taskWhen.editTimes")}
          </button>
        ) : null}
      </div>
      <div className="space-y-1 text-sm text-slate-600">
        <Row label={repeating ? t("taskWhen.from") : t("common.date")}>{displayDate(firstDay)}</Row>
        <Row label={t("work.time")}>
          <span dir="ltr">{hours}</span>
          {shown.exception ? <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">{t("taskWhen.todayOnlyTag")}</span> : null}
        </Row>
        {repeating ? (
          <>
            <Row label={t("taskWhen.repeats")}>{repeatText}</Row>
            {task.repeat?.kind !== "DATES" ? (
              <Row label={t("taskWhen.until")}>{task.repeat?.until ? displayDate(task.repeat.until) : t("taskWhen.noEnd")}</Row>
            ) : null}
          </>
        ) : task.dueDate ? (
          <Row label={t("common.deadline")}>{displayDate(task.dueDate)}</Row>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-3 space-y-3 border-t border-[var(--line)] pt-3" data-testid="task-times-editor">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">{t("work.startTime")}</span>
              <input className={inputClass} dir="ltr" inputMode="numeric" placeholder="09:00" value={start} onChange={(event) => setStart(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">{t("work.endTime")}</span>
              <input className={inputClass} dir="ltr" inputMode="numeric" placeholder="10:00" value={end} onChange={(event) => setEnd(event.target.value)} />
            </label>
          </div>
          {repeating ? (
            <fieldset className="space-y-1.5 text-sm text-slate-700">
              <legend className="mb-1 text-xs font-semibold text-slate-600">{t("taskWhen.scopeQuestion")}</legend>
              {onToday ? (
                <label className="flex items-center gap-2">
                  <input type="radio" name={`times-scope-${task.id}`} checked={scope === "day"} onChange={() => setScope("day")} />
                  {t("taskWhen.scopeDay")}
                </label>
              ) : null}
              <label className="flex items-center gap-2">
                <input type="radio" name={`times-scope-${task.id}`} checked={scope === "series"} onChange={() => setScope("series")} />
                {t("taskWhen.scopeSeries")}
              </label>
            </fieldset>
          ) : null}
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <GhostButton disabled={busy} onClick={() => setEditing(false)}>{t("common.cancel")}</GhostButton>
            <PrimaryButton disabled={busy || !start.trim() || !end.trim()} onClick={() => void save()}>
              {busy ? t("work.saving") : t("common.save")}
            </PrimaryButton>
          </div>
        </div>
      ) : null}
    </section>
  );
}

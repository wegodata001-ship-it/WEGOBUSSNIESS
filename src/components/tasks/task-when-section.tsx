"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Clock } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { TaskTimeText, TaskTimesForm, ddmmyyyy } from "@/components/tasks/task-time";
import type { MessageKey } from "@/lib/i18n/types";
import { isRepeating, occursOn } from "@/lib/tasks/recurrence";
import { compactWeekdays, taskDayHistory, timesOnDate } from "@/lib/tasks/task-schedule";
import type { Task } from "@/types/task";

const WEEK_LETTERS = {
  he: ["א", "ב", "ג", "ד", "ה", "ו", "ש"],
  ar: ["أح", "إث", "ثل", "أر", "خم", "جم", "سب"],
} as const;

export const displayDate = ddmmyyyy;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 text-end text-slate-800">{children}</span>
    </div>
  );
}

/**
 * "מתי" in the task details: day, hours, repeat (with its end), and the deadline — "עד תאריך" for a
 * repeating task. "עריכת שעות" for whoever may change the hours; a repeating task asks
 * "רק להיום" (an exception for today) or "לכל הימים הבאים" (the series).
 * A repeating task also lists its days of the last two weeks ("ימים"): each day's own hours and
 * whether it was done; a tap on a day edits that day's hours (same rule of who may).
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
  /** The day being edited: today's/the task's hours from the top, or one day from the list. */
  const [editing, setEditing] = useState<string | null>(null);
  const days = repeating ? taskDayHistory(task, today) : [];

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

  const form = (date: string) => (
    <div className="mt-2 rounded-xl border border-[var(--line)] p-3">
      <TaskTimesForm
        key={date}
        task={task}
        date={date}
        today={today}
        businessId={businessId}
        onCancel={() => setEditing(null)}
        onSaved={() => { setEditing(null); onSaved(); }}
      />
    </div>
  );

  return (
    <section className="rounded-2xl border border-[var(--line)] p-3" data-testid="task-when">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{t("taskWhen.title")}</p>
        {canEditTimes && editing === null ? (
          <button type="button" onClick={() => setEditing(today)} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--brand-primary)] hover:underline" data-testid="task-edit-times">
            <Clock className="h-3.5 w-3.5" /> {t("taskWhen.editTimes")}
          </button>
        ) : null}
      </div>
      <div className="space-y-1 text-sm text-slate-600">
        <Row label={repeating ? t("taskWhen.from") : t("common.date")}><bdi dir="ltr">{displayDate(firstDay)}</bdi></Row>
        <Row label={t("work.time")}>
          <TaskTimeText startTime={shown.startTime} endTime={shown.endTime} exception={shown.exception} className="justify-end" />
        </Row>
        {repeating ? (
          <>
            <Row label={t("taskWhen.repeats")}>{repeatText}</Row>
            {task.repeat?.kind !== "DATES" ? (
              <Row label={t("taskWhen.until")}>{task.repeat?.until ? <bdi dir="ltr">{displayDate(task.repeat.until)}</bdi> : t("taskWhen.noEnd")}</Row>
            ) : null}
          </>
        ) : task.dueDate ? (
          <Row label={t("common.deadline")}><bdi dir="ltr">{displayDate(task.dueDate)}</bdi></Row>
        ) : null}
      </div>

      {editing === today ? <div className="mt-3 border-t border-[var(--line)] pt-1">{form(today)}</div> : null}

      {repeating ? (
        <div className="mt-3 border-t border-[var(--line)] pt-3" data-testid="task-days">
          <p className="text-xs font-medium text-slate-500">{t("taskWhen.days")} <span className="font-normal">· {t("taskWhen.daysHint")}</span></p>
          {days.length ? (
            <ul className="mt-1.5 divide-y divide-[var(--line)]">
              {days.map((day) => {
                const content = (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      {day.done
                        ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                        : <Circle className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />}
                      <span className="text-slate-800">
                        <bdi dir="ltr" className="tabular-nums">{displayDate(day.date)}</bdi>
                        {day.date === today ? <span className="ms-1 text-xs text-slate-500">({t("common.today")})</span> : null}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      <TaskTimeText startTime={day.startTime} endTime={day.endTime} exception={day.exception} className="justify-end text-slate-700" />
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${day.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                        {day.done ? t("taskWhen.dayDone") : t("taskWhen.dayNotDone")}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={day.date} className="py-1.5 text-sm" data-testid="task-day-row" data-date={day.date}>
                    {canEditTimes ? (
                      <button
                        type="button"
                        onClick={() => setEditing((current) => (current === day.date ? null : day.date))}
                        className="flex min-h-10 w-full flex-wrap items-center justify-between gap-2 rounded-lg px-1 text-start hover:bg-slate-50"
                        aria-expanded={editing === day.date}
                        title={t("taskWhen.editTimes")}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 px-1">{content}</div>
                    )}
                    {editing === day.date && day.date !== today ? form(day.date) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">{t("taskWhen.noDays")}</p>
          )}
        </div>
      ) : null}
    </section>
  );
}

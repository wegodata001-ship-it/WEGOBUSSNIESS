"use client";

import { X } from "lucide-react";
import { formLabelClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import type { MessageKey } from "@/lib/i18n/types";
import { REPEAT_KINDS, type RepeatKind, type TaskRepeat } from "@/lib/tasks/recurrence";

const KIND_KEYS: Record<RepeatKind, MessageKey> = {
  ONCE: "repeat.ONCE",
  DAILY: "repeat.DAILY",
  WEEKLY: "repeat.WEEKLY",
  WEEKDAYS: "repeat.WEEKDAYS",
  DATES: "repeat.DATES",
};

const DAY_LETTERS = {
  he: ["א", "ב", "ג", "ד", "ה", "ו"],
  ar: ["أح", "إث", "ثل", "أر", "خم", "جم"],
};

function chip(active: boolean) {
  return `inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium transition ${
    active ? "border-transparent bg-[var(--brand-primary)] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
  }`;
}

/** One-time / every day / every week / chosen weekdays (Sun–Fri) / chosen dates, plus an optional end date. */
export function RepeatEditor({
  value,
  startDate,
  today,
  onChange,
}: {
  value: TaskRepeat;
  startDate: string;
  today: string;
  onChange: (next: TaskRepeat) => void;
}) {
  const { t, locale } = useI18n();
  const letters = DAY_LETTERS[locale === "ar" ? "ar" : "he"];

  function setKind(kind: RepeatKind) {
    if (kind === "WEEKDAYS") {
      const day = startDate ? new Date(`${startDate}T12:00:00Z`).getUTCDay() : 0;
      onChange({ kind, weekdays: value.weekdays.length ? value.weekdays : [Math.min(day, 5)], dates: [], until: value.until });
      return;
    }
    if (kind === "DATES") {
      onChange({ kind, weekdays: [], dates: value.dates.length ? value.dates : startDate ? [startDate] : [], until: null });
      return;
    }
    onChange({ kind, weekdays: [], dates: [], until: kind === "ONCE" ? null : value.until });
  }

  function toggleDay(day: number) {
    const has = value.weekdays.includes(day);
    const weekdays = has ? value.weekdays.filter((item) => item !== day) : [...value.weekdays, day].sort();
    if (!weekdays.length) return; // keep at least one day
    onChange({ ...value, weekdays });
  }

  return (
    <div className="space-y-3" data-testid="repeat-editor">
      <div>
      <span className={formLabelClass}>{t("repeat.title")}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("repeat.title")}>
        {REPEAT_KINDS.map((kind) => (
          <button key={kind} type="button" role="radio" aria-checked={value.kind === kind} className={chip(value.kind === kind)} onClick={() => setKind(kind)}>
            {t(KIND_KEYS[kind])}
          </button>
        ))}
      </div>
      </div>

      {value.kind === "WEEKDAYS" ? (
        <div className="flex gap-1.5" aria-label={t("repeat.WEEKDAYS")}>
          {letters.map((letter, day) => {
            const on = value.weekdays.includes(day);
            return (
              <button
                key={letter}
                type="button"
                aria-pressed={on}
                onClick={() => toggleDay(day)}
                className={`flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold transition ${
                  on ? "border-transparent bg-[var(--brand-primary)] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {letter}
              </button>
            );
          })}
        </div>
      ) : null}

      {value.kind === "DATES" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {value.dates.map((date) => (
              <span key={date} className="inline-flex h-8 items-center gap-1 rounded-full bg-amber-50 px-2.5 text-xs font-medium tabular-nums text-amber-900 ring-1 ring-amber-200">
                {Number(date.slice(8))}.{Number(date.slice(5, 7))}.{date.slice(0, 4)}
                <button
                  type="button"
                  aria-label={t("common.delete")}
                  disabled={value.dates.length === 1}
                  onClick={() => onChange({ ...value, dates: value.dates.filter((item) => item !== date) })}
                  className="rounded-full p-0.5 hover:bg-amber-100 disabled:opacity-30"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="max-w-xs">
            <DateField
              value=""
              today={today}
              placeholder={t("repeat.addDate")}
              onChange={(date) => {
                if (date && !value.dates.includes(date)) onChange({ ...value, dates: [...value.dates, date].sort() });
              }}
            />
          </div>
        </div>
      ) : null}

      {value.kind === "DAILY" || value.kind === "WEEKLY" || value.kind === "WEEKDAYS" ? (
        <label className="block max-w-xs">
          <span className={formLabelClass}>{t("repeat.until")}</span>
          <DateField
            clearable
            today={today}
            min={startDate || undefined}
            value={value.until ?? ""}
            placeholder={t("repeat.noEnd")}
            onChange={(until) => onChange({ ...value, until: until || null })}
          />
        </label>
      ) : null}
    </div>
  );
}

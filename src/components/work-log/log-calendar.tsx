"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { monthGrid, shiftMonth } from "@/lib/work-log/calendar";

export type DayMark = "done" | "draft";

const WEEKDAYS = {
  he: ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"],
  ar: ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"],
};

type Props = {
  /** Latest selectable day (today in the business zone). */
  max: string;
  marks?: Record<string, DayMark>;
  triggerLabel: string;
  triggerTestId?: string;
} & (
  | { mode: "single"; value: string; onSelect: (date: string) => void }
  | { mode: "range"; from: string; to: string; onSelectRange: (range: { from: string; to: string }) => void }
);

/**
 * Month calendar in a popover, opened from a button that shows the current date(s).
 * Sunday-first (Israeli week); future days are disabled; today is outlined;
 * days with a log can carry a dot (green = finished, amber = draft / auto-saved).
 */
export function LogCalendar(props: Props) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const anchor = props.mode === "single" ? props.value : props.to;
  const [month, setMonth] = useState(anchor.slice(0, 7));
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setMonth(anchor.slice(0, 7));
    setPendingFrom(null);
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
    // Re-anchor only when the popover opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cells = useMemo(() => monthGrid(month), [month]);
  const title = useMemo(() => {
    const [year, monthNumber] = month.split("-").map(Number);
    return new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(Date.UTC(year, monthNumber - 1, 15)));
  }, [locale, month]);
  const canGoNext = shiftMonth(month, 1) <= props.max.slice(0, 7);

  function pick(date: string) {
    if (date > props.max) return;
    if (props.mode === "single") {
      props.onSelect(date);
      setOpen(false);
      return;
    }
    if (!pendingFrom) {
      setPendingFrom(date);
      return;
    }
    const from = pendingFrom <= date ? pendingFrom : date;
    const to = pendingFrom <= date ? date : pendingFrom;
    props.onSelectRange({ from, to });
    setPendingFrom(null);
    setOpen(false);
  }

  function goToday() {
    if (props.mode === "single") props.onSelect(props.max);
    else props.onSelectRange({ from: props.max, to: props.max });
    setOpen(false);
  }

  function selectedState(date: string) {
    if (props.mode === "single") return date === props.value ? "edge" : null;
    if (pendingFrom) return date === pendingFrom ? "edge" : null;
    if (date === props.from || date === props.to) return "edge";
    if (date > props.from && date < props.to) return "inside";
    return null;
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((state) => !state)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={props.triggerTestId}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
      >
        <CalendarDays className="h-4 w-4 text-[var(--brand-primary)]" />
        <span className="tabular-nums">{props.triggerLabel}</span>
        <ChevronDown className="h-4 w-4 text-slate-400" />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={t("calendar.title")}
          className="fixed inset-x-3 top-24 z-50 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl sm:absolute sm:inset-x-auto sm:end-0 sm:top-auto sm:mt-2 sm:w-80"
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-slate-50" aria-label={t("calendar.prevMonth")}>
              <ChevronRight className="h-4 w-4" />
            </button>
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => setMonth(shiftMonth(month, 1))}
              className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-slate-50 disabled:opacity-30"
              aria-label={t("calendar.nextMonth")}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
          {props.mode === "range" ? (
            <p className="mb-2 text-center text-xs text-slate-500">
              {pendingFrom ? t("calendar.pickEnd", { date: formatDateDisplay(pendingFrom) }) : t("calendar.pickStart")}
            </p>
          ) : null}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS[locale === "ar" ? "ar" : "he"].map((day) => (
              <span key={day} className="pb-1 text-[11px] font-medium text-slate-400">{day}</span>
            ))}
            {cells.map((cell, index) => {
              if (!cell) return <span key={`empty-${index}`} />;
              const future = cell > props.max;
              const state = selectedState(cell);
              const mark = props.marks?.[cell];
              const isToday = cell === props.max;
              return (
                <button
                  key={cell}
                  type="button"
                  disabled={future}
                  onClick={() => pick(cell)}
                  aria-pressed={state === "edge"}
                  aria-label={formatDateDisplay(cell)}
                  className={`relative flex h-10 flex-col items-center justify-center rounded-lg text-sm tabular-nums transition touch-manipulation ${
                    state === "edge"
                      ? "bg-[var(--brand-primary)] font-semibold text-white"
                      : state === "inside"
                        ? "bg-amber-50 text-slate-900"
                        : future
                          ? "cursor-not-allowed text-slate-400 opacity-40"
                          : "text-slate-700 hover:bg-slate-100"
                  } ${isToday && state !== "edge" ? "ring-2 ring-inset ring-[var(--brand-gold)] font-semibold" : ""}`}
                >
                  {Number(cell.slice(8))}
                  {mark ? (
                    <span
                      aria-hidden
                      className={`absolute bottom-1 h-1.5 w-1.5 rounded-full ${
                        state === "edge" ? "bg-white" : mark === "done" ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          {props.marks ? (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {t("calendar.legendDone")}</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {t("calendar.legendDraft")}</span>
            </div>
          ) : null}
          <button type="button" onClick={goToday} className="mt-2 w-full rounded-xl bg-slate-50 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
            {t("common.today")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

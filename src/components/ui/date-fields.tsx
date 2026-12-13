"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/components/providers/i18n-provider";
import { addDays, clampDate, isDateValue, isMonthValue, monthGrid, shiftMonth } from "@/lib/dates/calendar";

export type DayMark = "done" | "draft";

const WEEKDAYS = {
  he: ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"],
  ar: ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"],
};

/** Shared look of every field trigger: same height, radius and border as inputs. */
export const fieldTriggerClass =
  "date-field-trigger flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-start text-sm text-slate-900 outline-none transition hover:border-slate-300 focus-visible:border-[var(--brand-gold)] focus-visible:ring-2 focus-visible:ring-[var(--brand-gold)]/25 disabled:cursor-not-allowed disabled:opacity-60";

function localeTag(locale: string) {
  return locale === "ar" ? "ar-u-nu-latn" : "he-IL";
}

function utcDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12));
}

/** "13 בדצמבר 2026" / "13 ديسمبر 2026". */
export function formatDayLong(value: string, locale: string) {
  if (!isDateValue(value)) return "";
  return new Intl.DateTimeFormat(localeTag(locale), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(utcDate(value));
}

/** "13.12.2026". */
export function formatDayShort(value: string) {
  if (!isDateValue(value)) return "";
  return `${Number(value.slice(8, 10))}.${Number(value.slice(5, 7))}.${value.slice(0, 4)}`;
}

/** "דצמבר 2026". */
export function formatMonthLong(value: string, locale: string) {
  if (!isMonthValue(value)) return "";
  return new Intl.DateTimeFormat(localeTag(locale), { month: "long", year: "numeric", timeZone: "UTC" })
    .format(utcDate(`${value}-15`));
}

export function formatRangeShort(from: string, to: string) {
  if (!isDateValue(from) && !isDateValue(to)) return "";
  if (!isDateValue(to) || from === to) return formatDayShort(from);
  if (!isDateValue(from)) return formatDayShort(to);
  if (from.slice(0, 4) === to.slice(0, 4)) {
    return `${Number(from.slice(8, 10))}.${Number(from.slice(5, 7))} – ${formatDayShort(to)}`;
  }
  return `${formatDayShort(from)} – ${formatDayShort(to)}`;
}

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- popover shell

function useIsSmallScreen() {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setSmall(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return small;
}

type Position = { top: number; left: number; width: number };

/**
 * Renders the picker panel in a portal: a dropdown next to the trigger on desktop
 * (flips above / clamps to the viewport, so it never hides inside a modal's scroll
 * area) and a bottom sheet on phones.
 */
function PickerPopover({
  open,
  anchor,
  label,
  onClose,
  children,
  width = 320,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  const small = useIsSmallScreen();
  const panelRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Position | null>(null);

  const place = useCallback(() => {
    if (!anchor || !panelRef.current) return;
    const rect = anchor.getBoundingClientRect();
    const panelHeight = panelRef.current.offsetHeight || 380;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const panelWidth = Math.min(width, viewportWidth - 16);
    const rtl = getComputedStyle(anchor).direction === "rtl";
    let left = rtl ? rect.right - panelWidth : rect.left;
    left = Math.max(8, Math.min(left, viewportWidth - panelWidth - 8));
    let top = rect.bottom + 6;
    if (top + panelHeight > viewportHeight - 8 && rect.top - panelHeight - 6 > 8) top = rect.top - panelHeight - 6;
    top = Math.max(8, Math.min(top, viewportHeight - panelHeight - 8));
    setPosition({ top, left, width: panelWidth });
  }, [anchor, width]);

  useLayoutEffect(() => {
    if (!open || small) return;
    place();
    // Re-place when the panel grows (month with six weeks, range hint).
    const panel = panelRef.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => place());
    observer.observe(panel);
    return () => observer.disconnect();
  }, [open, small, place]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      // The phone sheet closes from its own backdrop click (avoids click-through).
      if (panelRef.current?.contains(target) || sheetRef.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }
    function onMove() {
      if (!small) place();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [anchor, onClose, open, place, small]);

  if (!open || typeof document === "undefined") return null;
  const dir = anchor ? getComputedStyle(anchor).direction : "rtl";

  if (small) {
    return createPortal(
      <div ref={sheetRef} dir={dir} className="fixed inset-0 z-[80]">
        <div className="absolute inset-0 bg-slate-900/40" aria-hidden onClick={onClose} />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="date-panel absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl border border-slate-200 bg-white px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
        >
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-200" aria-hidden />
          {children}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      dir={dir}
      role="dialog"
      aria-label={label}
      style={{ top: position?.top ?? -9999, left: position?.left ?? -9999, width: position?.width ?? width }}
      className="date-panel fixed z-[80] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
    >
      {children}
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- month grid

type CellState = "edge" | "inside" | null;

function MonthHeader({
  title,
  onPrev,
  onNext,
  canPrev = true,
  canNext = true,
  prevLabel,
  nextLabel,
}: {
  title: string;
  onPrev: () => void;
  onNext: () => void;
  canPrev?: boolean;
  canNext?: boolean;
  prevLabel: string;
  nextLabel: string;
}) {
  // In RTL the "previous" arrow points right (towards the start of the line).
  return (
    <div className="mb-2 flex items-center justify-between">
      <button type="button" disabled={!canPrev} onClick={onPrev} aria-label={prevLabel} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30">
        <ChevronRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
      </button>
      <p className="text-sm font-semibold text-slate-900" aria-live="polite">{title}</p>
      <button type="button" disabled={!canNext} onClick={onNext} aria-label={nextLabel} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30">
        <ChevronLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
      </button>
    </div>
  );
}

function DayGrid({
  month,
  onMonthChange,
  focusDate,
  onFocusDate,
  today,
  min,
  max,
  marks,
  stateOf,
  onPick,
}: {
  month: string;
  onMonthChange: (month: string) => void;
  focusDate: string;
  onFocusDate: (date: string) => void;
  today: string;
  min?: string;
  max?: string;
  marks?: Record<string, DayMark>;
  stateOf: (date: string) => CellState;
  onPick: (date: string) => void;
}) {
  const { t, locale } = useI18n();
  const gridRef = useRef<HTMLDivElement>(null);
  const cells = useMemo(() => monthGrid(month), [month]);
  const title = formatMonthLong(month, locale);
  const canPrev = !min || shiftMonth(month, -1) >= min.slice(0, 7);
  const canNext = !max || shiftMonth(month, 1) <= max.slice(0, 7);
  const disabled = (date: string) => Boolean((min && date < min) || (max && date > max));
  // Exactly one day is tabbable: the focused one, or the first open day of a month browsed with the arrows.
  const tabbable = focusDate.slice(0, 7) === month && !disabled(focusDate)
    ? focusDate
    : cells.find((cell): cell is string => Boolean(cell) && !disabled(cell as string)) ?? null;

  useEffect(() => {
    const button = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focusDate}"]`);
    if (button && gridRef.current?.contains(document.activeElement)) button.focus();
  }, [focusDate]);

  // First focus when the panel opens.
  useEffect(() => {
    const button = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focusDate}"]`)
      ?? gridRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    button?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function move(next: string) {
    const target = clampDate(next, min, max);
    onFocusDate(target);
    if (target.slice(0, 7) !== month) onMonthChange(target.slice(0, 7));
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step: Record<string, number> = {
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
      ArrowDown: 7,
      ArrowUp: -7,
    };
    if (event.key in step) {
      event.preventDefault();
      move(addDays(focusDate, step[event.key]));
    } else if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      const delta = event.key === "PageDown" ? 1 : -1;
      const shifted = `${shiftMonth(focusDate.slice(0, 7), delta)}-${focusDate.slice(8)}`;
      const lastDay = monthGrid(shifted.slice(0, 7)).filter(Boolean).at(-1) ?? shifted;
      move(shifted > lastDay ? lastDay : shifted);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const weekday = utcDate(focusDate).getUTCDay();
      move(addDays(focusDate, event.key === "Home" ? -weekday : 6 - weekday));
    }
  }

  return (
    <div>
      <MonthHeader
        title={title}
        canPrev={canPrev}
        canNext={canNext}
        onPrev={() => onMonthChange(shiftMonth(month, -1))}
        onNext={() => onMonthChange(shiftMonth(month, 1))}
        prevLabel={t("calendar.prevMonth")}
        nextLabel={t("calendar.nextMonth")}
      />
      <div ref={gridRef} role="grid" aria-label={title} onKeyDown={onKeyDown} className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS[locale === "ar" ? "ar" : "he"].map((day) => (
          <span key={day} role="columnheader" className="pb-1 text-[11px] font-medium text-slate-400">{day}</span>
        ))}
        {cells.map((cell, index) => {
          if (!cell) return <span key={`empty-${index}`} />;
          const off = disabled(cell);
          const state = stateOf(cell);
          const mark = marks?.[cell];
          const isToday = cell === today;
          return (
            <button
              key={cell}
              type="button"
              role="gridcell"
              data-date={cell}
              disabled={off}
              tabIndex={cell === tabbable ? 0 : -1}
              onClick={() => onPick(cell)}
              onFocus={() => onFocusDate(cell)}
              aria-selected={state === "edge"}
              aria-current={isToday ? "date" : undefined}
              aria-label={formatDayLong(cell, locale)}
              className={`relative flex h-10 flex-col items-center justify-center rounded-lg text-sm tabular-nums outline-none transition touch-manipulation focus-visible:ring-2 focus-visible:ring-[var(--brand-gold)] ${
                state === "edge"
                  ? "bg-[var(--brand-primary)] font-semibold text-white"
                  : state === "inside"
                    ? "date-cell-inside text-slate-900"
                    : off
                      ? "cursor-not-allowed text-slate-400 opacity-40"
                      : "text-slate-700 hover:bg-slate-100"
              } ${isToday && state !== "edge" ? "font-semibold ring-2 ring-inset ring-[var(--brand-gold)]" : ""}`}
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
    </div>
  );
}

function PanelFooter({
  onToday,
  onClear,
  todayDisabled,
}: {
  onToday?: () => void;
  onClear?: () => void;
  todayDisabled?: boolean;
}) {
  const { t } = useI18n();
  if (!onToday && !onClear) return null;
  return (
    <div className="mt-3 flex gap-2">
      {onToday ? (
        <button
          type="button"
          disabled={todayDisabled}
          onClick={onToday}
          className="date-today-btn h-10 flex-1 rounded-xl text-sm font-semibold disabled:opacity-40"
        >
          {t("common.today")}
        </button>
      ) : null}
      {onClear ? (
        <button
          type="button"
          onClick={onClear}
          className="h-10 flex-1 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          {t("calendar.clear")}
        </button>
      ) : null}
    </div>
  );
}

function TriggerContent({ text, placeholder, onClear, clearLabel }: { text: string; placeholder: string; onClear?: () => void; clearLabel: string }) {
  return (
    <>
      <CalendarDays aria-hidden className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
      <span className={`min-w-0 flex-1 truncate tabular-nums ${text ? "" : "text-slate-400"}`}>{text || placeholder}</span>
      {onClear && text ? (
        <span
          role="button"
          tabIndex={-1}
          aria-label={clearLabel}
          onClick={(event) => {
            event.stopPropagation();
            onClear();
          }}
          className="-me-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </span>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- public fields

type CommonProps = {
  min?: string;
  max?: string;
  /** "Today" for the "today" button and the outlined day; defaults to the device date. */
  today?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Shows a "clear" action that sets the value to "". */
  clearable?: boolean;
  "aria-label"?: string;
  testId?: string;
  className?: string;
  /** "chip": auto-width button for toolbars; default fills its cell like an input. */
  variant?: "field" | "chip" | "compact";
  /** Overrides the text shown on the trigger. */
  displayText?: string;
};

function triggerClass(props: { variant?: "field" | "chip" | "compact"; className?: string }) {
  const base = props.variant === "chip"
    ? fieldTriggerClass.replace("w-full", "w-auto").replace("h-11", "h-10 font-medium")
    : props.variant === "compact"
      ? fieldTriggerClass.replace("h-11", "h-9").replace("px-3", "px-2").replace("text-sm", "text-xs").replace("gap-2", "gap-1.5")
      : fieldTriggerClass;
  return `${base} ${props.className ?? ""}`;
}

/** One date ("YYYY-MM-DD" or ""), shown as "13 בדצמבר 2026". */
export function DateField({
  value,
  onChange,
  marks,
  format = "long",
  ...props
}: CommonProps & {
  value: string;
  onChange: (next: string) => void;
  marks?: Record<string, DayMark>;
  format?: "long" | "short";
}) {
  const { t, locale } = useI18n();
  const today = props.today ?? todayLocal();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const safe = isDateValue(value) ? value : "";
  const anchor = clampDate(safe || today, props.min, props.max);
  const [month, setMonth] = useState(anchor.slice(0, 7));
  const [focusDate, setFocusDate] = useState(anchor);
  const panelId = useId();
  const label = props["aria-label"] ?? t("calendar.title");

  function openPanel() {
    setMonth(anchor.slice(0, 7));
    setFocusDate(anchor);
    setOpen(true);
  }

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  function pick(date: string) {
    onChange(date);
    close();
  }

  const text = props.displayText ?? (safe ? (format === "short" ? formatDayShort(safe) : formatDayLong(safe, locale)) : "");
  const todayAllowed = !(props.min && today < props.min) && !(props.max && today > props.max);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            openPanel();
          }
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={text ? `${label}: ${text}` : label}
        data-testid={props.testId}
        data-value={safe}
        className={triggerClass(props)}
      >
        <TriggerContent
          text={text}
          placeholder={props.placeholder ?? t("calendar.pickDate")}
          onClear={props.clearable && !props.disabled ? () => onChange("") : undefined}
          clearLabel={t("calendar.clear")}
        />
      </button>
      <PickerPopover open={open} anchor={triggerRef.current} label={label} onClose={close}>
        <div id={panelId}>
          <DayGrid
            month={month}
            onMonthChange={setMonth}
            focusDate={focusDate}
            onFocusDate={setFocusDate}
            today={today}
            min={props.min}
            max={props.max}
            marks={marks}
            stateOf={(date) => (date === safe ? "edge" : null)}
            onPick={pick}
          />
          {marks ? <MarksLegend /> : null}
          <PanelFooter
            onToday={() => pick(today)}
            todayDisabled={!todayAllowed}
            onClear={props.clearable ? () => pick("") : undefined}
          />
        </div>
      </PickerPopover>
    </>
  );
}

function MarksLegend() {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-500">
      <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {t("calendar.legendDone")}</span>
      <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {t("calendar.legendDraft")}</span>
    </div>
  );
}

/** From–to in one field: two clicks in the same calendar. Values are "YYYY-MM-DD" or "". */
export function DateRangeField({
  from,
  to,
  onChange,
  ...props
}: CommonProps & {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  const { t, locale } = useI18n();
  const today = props.today ?? todayLocal();
  const [open, setOpen] = useState(false);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const safeFrom = isDateValue(from) ? from : "";
  const safeTo = isDateValue(to) ? to : "";
  const anchor = clampDate(safeTo || safeFrom || today, props.min, props.max);
  const [month, setMonth] = useState(anchor.slice(0, 7));
  const [focusDate, setFocusDate] = useState(anchor);
  const label = props["aria-label"] ?? t("calendar.range");

  function openPanel() {
    setMonth(anchor.slice(0, 7));
    setFocusDate(anchor);
    setPendingFrom(null);
    setOpen(true);
  }

  const close = useCallback(() => {
    setOpen(false);
    setPendingFrom(null);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  function pick(date: string) {
    if (!pendingFrom) {
      setPendingFrom(date);
      return;
    }
    onChange(pendingFrom <= date ? { from: pendingFrom, to: date } : { from: date, to: pendingFrom });
    close();
  }

  function stateOf(date: string): CellState {
    if (pendingFrom) return date === pendingFrom ? "edge" : null;
    if (date === safeFrom || date === safeTo) return "edge";
    if (safeFrom && safeTo && date > safeFrom && date < safeTo) return "inside";
    return null;
  }

  const text = props.displayText ?? formatRangeShort(safeFrom, safeTo);
  const todayAllowed = !(props.min && today < props.min) && !(props.max && today > props.max);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        onClick={() => (open ? close() : openPanel())}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={text ? `${label}: ${text}` : label}
        data-testid={props.testId}
        className={triggerClass(props)}
      >
        <TriggerContent
          text={text}
          placeholder={props.placeholder ?? t("calendar.range")}
          onClear={props.clearable && !props.disabled ? () => onChange({ from: "", to: "" }) : undefined}
          clearLabel={t("calendar.clear")}
        />
      </button>
      <PickerPopover open={open} anchor={triggerRef.current} label={label} onClose={close}>
        <p className="mb-2 text-center text-xs text-slate-500">
          {pendingFrom ? t("calendar.pickEnd", { date: formatDayLong(pendingFrom, locale) }) : t("calendar.pickStart")}
        </p>
        <DayGrid
          month={month}
          onMonthChange={setMonth}
          focusDate={focusDate}
          onFocusDate={setFocusDate}
          today={today}
          min={props.min}
          max={props.max}
          stateOf={stateOf}
          onPick={pick}
        />
        <PanelFooter
          onToday={() => {
            onChange({ from: today, to: today });
            close();
          }}
          todayDisabled={!todayAllowed}
          onClear={props.clearable ? () => {
            onChange({ from: "", to: "" });
            close();
          } : undefined}
        />
      </PickerPopover>
    </>
  );
}

/** Month and year ("YYYY-MM" or ""), shown as "דצמבר 2026". */
export function MonthField({
  value,
  onChange,
  ...props
}: Omit<CommonProps, "min" | "max"> & {
  value: string;
  onChange: (next: string) => void;
  min?: string;
  max?: string;
}) {
  const { t, locale } = useI18n();
  const thisMonth = (props.today ?? todayLocal()).slice(0, 7);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const safe = isMonthValue(value) ? value : "";
  const [year, setYear] = useState(Number((safe || thisMonth).slice(0, 4)));
  const label = props["aria-label"] ?? t("calendar.pickMonth");
  const monthNames = useMemo(() => {
    const format = new Intl.DateTimeFormat(localeTag(locale), { month: "short", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, index) => format.format(new Date(Date.UTC(2026, index, 15))));
  }, [locale]);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const target = gridRef.current?.querySelector<HTMLButtonElement>("[aria-selected=true]")
      ?? gridRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    target?.focus({ preventScroll: true });
  }, [open, year]);

  function pick(month: string) {
    onChange(month);
    close();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 3, ArrowUp: -3 };
    if (!(event.key in step)) return;
    event.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, index + step[event.key]))]?.focus();
  }

  const disabledMonth = (month: string) => Boolean((props.min && month < props.min) || (props.max && month > props.max));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        onClick={() => {
          if (open) return close();
          setYear(Number((safe || thisMonth).slice(0, 4)));
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={safe ? `${label}: ${formatMonthLong(safe, locale)}` : label}
        data-testid={props.testId}
        data-value={safe}
        className={triggerClass(props)}
      >
        <TriggerContent
          text={safe ? formatMonthLong(safe, locale) : ""}
          placeholder={props.placeholder ?? t("calendar.pickMonth")}
          onClear={props.clearable && !props.disabled ? () => onChange("") : undefined}
          clearLabel={t("calendar.clear")}
        />
      </button>
      <PickerPopover open={open} anchor={triggerRef.current} label={label} onClose={close} width={300}>
        <MonthHeader
          title={String(year)}
          onPrev={() => setYear(year - 1)}
          onNext={() => setYear(year + 1)}
          canPrev={!props.min || year - 1 >= Number(props.min.slice(0, 4))}
          canNext={!props.max || year + 1 <= Number(props.max.slice(0, 4))}
          prevLabel={t("calendar.prevYear")}
          nextLabel={t("calendar.nextYear")}
        />
        <div ref={gridRef} role="grid" onKeyDown={onKeyDown} className="grid grid-cols-3 gap-2">
          {monthNames.map((name, index) => {
            const month = `${year}-${String(index + 1).padStart(2, "0")}`;
            const selected = month === safe;
            const current = month === thisMonth;
            return (
              <button
                key={month}
                type="button"
                role="gridcell"
                disabled={disabledMonth(month)}
                aria-selected={selected}
                aria-current={current ? "date" : undefined}
                onClick={() => pick(month)}
                className={`h-11 rounded-xl text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--brand-gold)] disabled:opacity-30 ${
                  selected
                    ? "bg-[var(--brand-primary)] font-semibold text-white"
                    : `text-slate-700 hover:bg-slate-100 ${current ? "font-semibold ring-2 ring-inset ring-[var(--brand-gold)]" : ""}`
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
        <PanelFooter onToday={() => pick(thisMonth)} onClear={props.clearable ? () => pick("") : undefined} />
      </PickerPopover>
    </>
  );
}

/**
 * Date + time ("YYYY-MM-DDTHH:mm" or ""), like datetime-local but with the shared
 * calendar for the date part. Picking a date without a time defaults to 09:00.
 */
export function DateTimeField({
  value,
  onChange,
  defaultTime = "09:00",
  ...props
}: CommonProps & {
  value: string;
  onChange: (next: string) => void;
  defaultTime?: string;
}) {
  const { t } = useI18n();
  const [datePart = "", timePart = ""] = (value || "").split("T");
  const time = timePart.slice(0, 5);
  return (
    <div className={`flex min-w-0 gap-2 ${props.className ?? ""}`}>
      <div className="min-w-0 flex-1">
        <DateField
          {...props}
          className=""
          value={datePart}
          onChange={(next) => onChange(next ? `${next}T${time || defaultTime}` : "")}
        />
      </div>
      <input
        type="time"
        dir="ltr"
        disabled={props.disabled || !datePart}
        aria-label={t("calendar.time")}
        value={time}
        onChange={(event) => onChange(datePart ? `${datePart}T${event.target.value || defaultTime}` : "")}
        className="h-11 w-28 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 tabular-nums outline-none focus:border-[var(--brand-gold)] focus:ring-2 focus:ring-[var(--brand-gold)]/25 disabled:opacity-50"
      />
    </div>
  );
}

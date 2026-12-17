"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ClipboardCheck } from "lucide-react";
import { LeadMeetingTag } from "@/components/crm/lead-badges";
import {
  CALENDAR_HOUR_END,
  CALENDAR_HOUR_START,
  MEETING_HOURS,
  PX_PER_HOUR,
  WORK_HOUR_END,
  WORK_HOUR_START,
  addMinutesToTime,
  durationMinutes,
  minutesFromCalendarStart,
  nowClock,
  timeFromClientY,
} from "@/lib/admin/meeting-time";
import { employeeName } from "@/lib/admin/catalog";
import type { CalendarEvent } from "@/lib/admin/calendar-events";
import { useI18n } from "@/components/providers/i18n-provider";
import { employeeColorMap, readableTextOn, taskTypeLabel, warmEventTone } from "@/lib/admin/palette";
import { MIN_EVENT_MINUTES, layoutCalendarDay, maxSideBySide, type DayEventInput } from "@/lib/admin/calendar-layout";
import type { Employee } from "@/types/employee";
import type { Department, Project } from "@/types/department";
import { projectName } from "@/lib/admin/catalog";
import { labelOf } from "@/lib/admin/labels";

const LONG_PRESS_MS = 500;
const FLOAT_WIDTH = 240;
/** Narrowest card worth drawing; below this a group shows fewer cards and "+X". */
const MIN_CARD_PX = 56;
/** The "+X" lane at the side of a crowded group. */
const CHIP_PX = 30;
const GUTTER_PX = 48;
/** The participant line shows only on cards longer than this. */
const NAME_MIN_MINUTES = 45;
/** Narrower cards that are tall enough put the time on its own line, so the title is not squeezed out. */
const NARROW_CARD_PX = 96;
const TWO_LINE_MIN_HEIGHT = 38;
const MIN_CARD_HEIGHT = (MIN_EVENT_MINUTES / 60) * PX_PER_HOUR - 2;

function dayInputs(events: CalendarEvent[]): Array<DayEventInput<CalendarEvent>> {
  return events.map((event) => {
    const start = minutesFromCalendarStart(event.startTime);
    return { item: event, start, end: start + durationMinutes(event.startTime, event.endTime) };
  });
}

/** Fixed position next to an element, kept inside the window (used for the hover card and the "+X" list). */
function floatingPosition(rect: DOMRect) {
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - FLOAT_WIDTH - 8));
  const below = rect.bottom + 4;
  return below + 200 < window.innerHeight
    ? { left, top: below, above: false }
    : { left, top: rect.top - 4, above: true };
}

function timeRange(start: string, end?: string | null) {
  return `${start}${end ? `–${end}` : ""}`;
}

/** #rrggbb with alpha. */
function tint(hex: string, alpha: number) {
  return `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
}

/**
 * Meeting: a full card in the employee's colour. Task: a light card with a dashed
 * border in that colour (plus a small task icon where it is drawn).
 */
export function calendarEventStyle(kind: CalendarEvent["kind"], hex: string, hovered = false): CSSProperties {
  if (kind === "meeting") {
    return { background: hex, color: readableTextOn(hex), border: `1px solid ${hex}`, filter: hovered ? "brightness(1.08)" : undefined };
  }
  return {
    background: `linear-gradient(${tint(hex, hovered ? 0.2 : 0.1)}, ${tint(hex, hovered ? 0.2 : 0.1)}), var(--surface)`,
    border: `1.5px dashed ${hex}`,
  };
}

/** Small "פגישה / משימה" key shown above the calendar. */
export function CalendarLegend() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 text-[11px] text-slate-500" data-testid="calendar-legend" aria-label={t("meetings.legend")}>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-3 w-5 rounded-[4px] bg-[var(--brand-primary)]" />
        {t("schedule.meeting")}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex h-3 w-5 items-center justify-center rounded-[4px] border-[1.5px] border-dashed border-[var(--brand-primary)]">
          <ClipboardCheck className="h-2.5 w-2.5 text-[var(--brand-primary)]" />
        </span>
        {t("schedule.task")}
      </span>
    </div>
  );
}

type Floating = { left: number; top: number; above: boolean };

export function MeetingTimeGrid({
  days,
  events,
  employees,
  projects,
  departments: _departments,
  today,
  timeZone,
  canDrag,
  onSlot,
  onSelect,
  onMove,
  onDayOpen,
}: {
  days: string[];
  events: CalendarEvent[];
  employees: Employee[];
  projects: Project[];
  departments: Department[];
  today: string;
  timeZone: string;
  canDrag: boolean;
  onSlot: (date: string, time: string) => void;
  onSelect: (event: CalendarEvent) => void;
  onMove: (event: CalendarEvent, date: string, startTime: string, endTime: string) => void;
  /** Clicking a day's header (week / 3 days) opens that date in the day view. */
  onDayOpen?: (date: string) => void;
}) {
  void _departments;
  const { t, locale } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const pressTimer = useRef<number | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [clock, setClock] = useState(() => nowClock(timeZone));
  const [tip, setTip] = useState<{ event: CalendarEvent; at: Floating; touch: boolean } | null>(null);
  const [overflow, setOverflow] = useState<{ key: string; items: CalendarEvent[]; at: Floating } | null>(null);
  const [columnWidth, setColumnWidth] = useState(0);
  const sideBySide = maxSideBySide(days.length);
  const stripPx = days.length >= 7 ? 6 : 10;
  // Columns shrink to the available width: the whole week fits on a computer screen.
  const columnsTemplate = `${GUTTER_PX}px repeat(${days.length}, minmax(0, 1fr))`;
  const colors = useMemo(() => employeeColorMap(employees.map((employee) => employee.id)), [employees]);
  const [drag, setDrag] = useState<{
    id: string;
    mode: "move" | "resize";
    date: string;
    startTime: string;
    endTime: string;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(nowClock(timeZone)), 30000);
    return () => window.clearInterval(timer);
  }, [timeZone]);

  // The real width of one day column decides how many cards fit next to each other.
  useLayoutEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const measure = () => setColumnWidth(Math.max(0, (node.getBoundingClientRect().width - GUTTER_PX) / Math.max(1, days.length)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [days.length]);

  // Open on the working hours; earlier and later hours are a scroll away.
  const daysKey = days.join(",");
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = Math.max(0, (WORK_HOUR_START - CALENDAR_HOUR_START) * PX_PER_HOUR - 8);
  }, [daysKey]);

  // A touch card / "+X" list closes on the next tap outside it.
  useEffect(() => {
    if (!overflow && !tip?.touch) return;
    function close(pointer: PointerEvent) {
      if (popoverRef.current?.contains(pointer.target as Node)) return;
      if ((pointer.target as HTMLElement | null)?.closest?.("[data-calendar-more]")) return;
      setOverflow(null);
      setTip((current) => (current?.touch ? null : current));
    }
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [overflow, tip]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const day of days) map.set(day, []);
    for (const event of events) {
      if (!map.has(event.date)) continue;
      map.get(event.date)!.push(event);
    }
    return map;
  }, [days, events]);

  const layouts = useMemo(() => {
    const width = columnWidth || 120;
    const map = new Map<string, ReturnType<typeof layoutCalendarDay<CalendarEvent>> & { stripReserve: number }>();
    for (const day of days) {
      const inputs = dayInputs(byDay.get(day) ?? []);
      const lanes = layoutCalendarDay(inputs, { maxCards: 1 }).stripLanes;
      const stripReserve = lanes ? lanes * (stripPx + 2) + 2 : 0;
      const usable = width - 4 - stripReserve;
      const fit = (room: number) => Math.max(1, Math.min(sideBySide, Math.floor(room / MIN_CARD_PX)));
      map.set(day, {
        ...layoutCalendarDay(inputs, { maxCards: fit(usable), maxCardsWithChip: fit(usable - CHIP_PX) }),
        stripReserve,
      });
    }
    return map;
  }, [byDay, columnWidth, days, sideBySide, stripPx]);

  const hoursHeight = (CALENDAR_HOUR_END - CALENDAR_HOUR_START + 1) * PX_PER_HOUR;
  const intlLocale = locale === "ar" ? "ar-IL-u-nu-latn" : "he-IL-u-nu-latn";
  const weekdayFormat = useMemo(() => new Intl.DateTimeFormat(intlLocale, { weekday: days.length >= 7 ? "short" : "long", timeZone: "UTC" }), [intlLocale, days.length]);

  function weekdayName(day: string) {
    const [year, month, date] = day.split("-").map(Number);
    return weekdayFormat.format(new Date(Date.UTC(year, month - 1, date, 12)));
  }

  function eventColor(event: CalendarEvent) {
    const owner = event.people.find((id) => colors.has(id));
    return owner ? colors.get(owner)! : warmEventTone(event.color).hex;
  }

  function dayFromPoint(clientX: number, clientY: number) {
    const node = document.elementFromPoint(clientX, clientY)?.closest("[data-cal-date]");
    return node instanceof HTMLElement ? node.dataset.calDate ?? null : null;
  }

  function timeFromPoint(clientY: number) {
    const grid = bodyRef.current?.getBoundingClientRect();
    if (!grid) return "09:00";
    return timeFromClientY(clientY - grid.top);
  }

  function cancelPress() {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
    pressStart.current = null;
  }

  function onBlockPointerDown(event: React.PointerEvent<HTMLElement>, item: CalendarEvent, mode: "move" | "resize", draggable = true) {
    suppressClick.current = false;
    if (event.pointerType !== "mouse" && mode === "move") {
      // Long press on a touch screen shows the full details instead of opening the event.
      const target = event.currentTarget;
      pressStart.current = { x: event.clientX, y: event.clientY };
      pressTimer.current = window.setTimeout(() => {
        suppressClick.current = true;
        setDrag(null);
        setTip({ event: item, at: floatingPosition(target.getBoundingClientRect()), touch: true });
        pressTimer.current = null;
      }, LONG_PRESS_MS);
    }
    if (!canDrag || !draggable) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      id: item.id,
      mode,
      date: item.date,
      startTime: item.startTime,
      endTime: item.endTime || addMinutesToTime(item.startTime, 60),
      moved: false,
    });
  }

  function onBlockPointerMove(pointer: React.PointerEvent, item: CalendarEvent) {
    if (pressStart.current && Math.hypot(pointer.clientX - pressStart.current.x, pointer.clientY - pressStart.current.y) > 8) cancelPress();
    if (!drag || drag.id !== item.id) return;
    const nextDate = drag.mode === "move" ? (dayFromPoint(pointer.clientX, pointer.clientY) ?? drag.date) : drag.date;
    const pointerTime = timeFromPoint(pointer.clientY);
    if (drag.mode === "resize") {
      const nextEnd = pointerTime > drag.startTime ? pointerTime : addMinutesToTime(drag.startTime, 15);
      if (nextEnd !== drag.endTime) setDrag({ ...drag, endTime: nextEnd, moved: true });
      return;
    }
    const length = durationMinutes(item.startTime, item.endTime);
    if (nextDate !== drag.date || pointerTime !== drag.startTime) {
      setDrag({ ...drag, date: nextDate, startTime: pointerTime, endTime: addMinutesToTime(pointerTime, length), moved: true });
    }
  }

  function onBlockPointerUp(item: CalendarEvent) {
    cancelPress();
    if (suppressClick.current) {
      suppressClick.current = false;
      setDrag(null);
      return;
    }
    if (!drag || drag.id !== item.id) {
      onSelect(item);
      return;
    }
    if (!drag.moved) onSelect(item);
    else onMove(item, drag.date, drag.startTime, drag.endTime);
    setDrag(null);
  }

  function hoverHandlers(event: CalendarEvent) {
    return {
      onMouseEnter: (mouse: React.MouseEvent<HTMLElement>) => setTip({ event, at: floatingPosition(mouse.currentTarget.getBoundingClientRect()), touch: false }),
      onMouseLeave: () => setTip((current) => (current && !current.touch && current.event.id === event.id ? null : current)),
      onContextMenu: (menu: React.MouseEvent) => { if (pressTimer.current || suppressClick.current) menu.preventDefault(); },
    };
  }

  function renderCard(
    { item: event, col, cols, start, end, chipLane }: { item: CalendarEvent; col: number; cols: number; start: number; end: number; chipLane: boolean },
    stripReserve: number,
  ) {
    const live = drag?.id === event.id ? drag : null;
    const startMinutes = live ? minutesFromCalendarStart(live.startTime) : start;
    const minutes = live ? durationMinutes(live.startTime, live.endTime) : end - start;
    const top = (startMinutes / 60) * PX_PER_HOUR + 1;
    const height = Math.max(MIN_CARD_HEIGHT, (minutes / 60) * PX_PER_HOUR - 2);
    const hex = eventColor(event);
    const isTask = event.kind === "task";
    const hovered = tip?.event.id === event.id;
    const first = event.people[0] ? employeeName(employees, event.people[0]) : "";
    const extra = Math.max(0, event.people.length - 1);
    // Room the cards share: the column minus the long-event strips and, in a crowded group, the "+X" lane.
    const reserve = stripReserve + (chipLane ? CHIP_PX : 0);
    const cardPx = ((columnWidth || 120) - reserve) / cols - 4;
    const stacked = cardPx < NARROW_CARD_PX && height >= TWO_LINE_MIN_HEIGHT;
    const showName = minutes > NAME_MIN_MINUTES && Boolean(first) && height >= (stacked ? 50 : 34);
    return (
      <article
        key={`${event.kind}-${event.id}`}
        className={`absolute z-[5] select-none overflow-hidden rounded-md px-1.5 ${stacked ? "py-px" : "py-[3px]"} text-start shadow-sm [-webkit-touch-callout:none] ${isTask ? "text-slate-900 dark:text-slate-100" : ""} ${canDrag ? "cursor-grab" : "cursor-pointer"}`}
        style={{
          top,
          height,
          insetInlineStart: `calc((100% - ${reserve}px) * ${col / cols} + 2px)`,
          width: `calc((100% - ${reserve}px) / ${cols} - 4px)`,
          ...calendarEventStyle(event.kind, hex, hovered),
        }}
        onPointerDown={(pointer) => onBlockPointerDown(pointer, event, "move")}
        onPointerMove={(pointer) => onBlockPointerMove(pointer, event)}
        onPointerUp={() => onBlockPointerUp(event)}
        onPointerCancel={() => { cancelPress(); setDrag(null); }}
        {...hoverHandlers(event)}
        data-testid="calendar-event"
        data-kind={event.kind}
      >
        <p className={`flex min-w-0 items-center gap-1 text-[11px] ${stacked ? "leading-[14px]" : "leading-4"}`}>
          {isTask ? <ClipboardCheck className="h-3 w-3 shrink-0" style={{ color: hex }} aria-hidden /> : null}
          {event.leadId ? <LeadMeetingTag compact /> : null}
          <span className="shrink-0 font-semibold tabular-nums" dir="ltr">{live?.startTime ?? event.startTime}</span>
          {stacked ? null : <span className="shrink-0 opacity-70" aria-hidden>·</span>}
          {stacked ? null : <span className="min-w-0 truncate font-medium">{event.title}</span>}
        </p>
        {stacked ? <p className="truncate text-[11px] font-medium leading-[14px]">{event.title}</p> : null}
        {showName ? (
          <p className="truncate text-[10px] leading-4 opacity-80">{first}{extra ? ` +${extra}` : ""}</p>
        ) : null}
        {canDrag ? (
          <button
            type="button"
            className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
            onPointerDown={(pointer) => onBlockPointerDown(pointer, event, "resize")}
            aria-label={t("meetings.resize")}
          />
        ) : null}
      </article>
    );
  }

  function renderStrip({ item: event, start, end, lane }: { item: CalendarEvent; start: number; end: number; lane: number }) {
    const hex = eventColor(event);
    return (
      <button
        key={`strip-${event.kind}-${event.id}`}
        type="button"
        className="absolute z-[4] select-none rounded-full [-webkit-touch-callout:none]"
        style={{
          top: (start / 60) * PX_PER_HOUR + 1,
          height: ((end - start) / 60) * PX_PER_HOUR - 2,
          insetInlineEnd: lane * (stripPx + 2) + 2,
          width: stripPx,
          ...(event.kind === "meeting" ? { background: tint(hex, 0.85) } : { background: tint(hex, 0.18), border: `1.5px dashed ${hex}` }),
        }}
        onPointerDown={(pointer) => onBlockPointerDown(pointer, event, "move", false)}
        onPointerMove={(pointer) => onBlockPointerMove(pointer, event)}
        onPointerUp={() => onBlockPointerUp(event)}
        onPointerCancel={cancelPress}
        {...hoverHandlers(event)}
        aria-label={`${event.title} ${timeRange(event.startTime, event.endTime)}`}
        data-testid="calendar-strip"
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <CalendarLegend />
      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgb(15_23_42/0.04)]"
        onScroll={() => { setOverflow(null); setTip(null); }}
        data-testid="calendar-scroll"
      >
        {/* Phones keep the 7-day week readable with a minimum width; computers fit it to the screen. */}
        <div className={days.length >= 7 ? "min-w-[640px] md:min-w-0" : ""}>
          <div
            className="sticky top-0 z-20 grid border-b border-slate-200 bg-white"
            style={{ gridTemplateColumns: columnsTemplate }}
          >
            <div />
            {days.map((day) => {
              const isToday = day === today;
              const date = `${Number(day.slice(8))}.${Number(day.slice(5, 7))}`;
              const content = (
                <>
                  <span className={`block truncate text-xs ${isToday ? "font-bold text-[var(--brand-primary)]" : "font-medium text-slate-500"}`}>
                    {weekdayName(day)}
                  </span>
                  <span
                    className={`mx-auto mt-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm tabular-nums ${isToday ? "bg-[var(--brand-primary)] font-bold text-white" : "font-semibold text-slate-900"}`}
                    dir="ltr"
                  >
                    {date}
                  </span>
                </>
              );
              const headClass = `block w-full min-w-0 border-s border-slate-100 px-1 py-2 text-center dark:border-white/5 ${isToday ? "bg-[rgb(229_169_60/0.14)]" : ""}`;
              return onDayOpen && days.length > 1 ? (
                <button
                  key={day}
                  type="button"
                  onClick={() => onDayOpen(day)}
                  className={`${headClass} transition hover:bg-slate-50`}
                  title={t("meetings.openDay", { date })}
                  aria-label={t("meetings.openDay", { date: `${weekdayName(day)} ${date}` })}
                  aria-current={isToday ? "date" : undefined}
                  data-testid="calendar-day-head"
                >
                  {content}
                </button>
              ) : (
                <div key={day} className={headClass} aria-current={isToday ? "date" : undefined} data-testid="calendar-day-head">
                  {content}
                </div>
              );
            })}
          </div>

          <div
            ref={bodyRef}
            className="relative grid"
            style={{ gridTemplateColumns: columnsTemplate, height: hoursHeight }}
          >
            <div className="relative">
              {MEETING_HOURS.map((hour, index) => (
                <div
                  key={hour}
                  className={`absolute end-1.5 text-[10px] tabular-nums ${index + CALENDAR_HOUR_START >= WORK_HOUR_START && index + CALENDAR_HOUR_START < WORK_HOUR_END ? "text-slate-500" : "text-slate-400"}`}
                  dir="ltr"
                  style={{ top: Math.max(2, index * PX_PER_HOUR - 6) }}
                >
                  {index === 0 ? "" : hour}
                </div>
              ))}
            </div>

            {days.map((day) => {
              const laid = layouts.get(day)!;
              return (
                <div
                  key={day}
                  data-cal-date={day}
                  className={`relative min-w-0 overflow-hidden border-s border-slate-100 dark:border-white/5 ${day === today ? "bg-[rgb(229_169_60/0.06)]" : ""}`}
                >
                  {/* Outside working hours: lightly shaded. */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 bg-slate-50/70" style={{ height: (WORK_HOUR_START - CALENDAR_HOUR_START) * PX_PER_HOUR }} />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-50/70" style={{ top: (WORK_HOUR_END - CALENDAR_HOUR_START) * PX_PER_HOUR }} />

                  {MEETING_HOURS.map((hour, index) => (
                    <button
                      key={hour}
                      type="button"
                      className="absolute inset-x-0 border-t border-slate-100 hover:bg-slate-50/60 dark:border-white/5"
                      style={{ top: index * PX_PER_HOUR, height: PX_PER_HOUR }}
                      onClick={() => onSlot(day, hour)}
                      aria-label={`${day} ${hour}`}
                    >
                      <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100/80 dark:border-white/[0.03]" />
                    </button>
                  ))}

                  {clock && clock.date === day ? (
                    <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: (minutesFromCalendarStart(clock.time) / 60) * PX_PER_HOUR }}>
                      <div className="flex items-center">
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                        <span className="h-px flex-1 bg-red-500" />
                      </div>
                    </div>
                  ) : null}

                  {laid.strips.map(renderStrip)}
                  {laid.placed.map((placed) => renderCard(placed, laid.stripReserve))}

                  {laid.overflow.map((chip) => {
                    const key = `${day}-${chip.start}`;
                    const open = overflow?.key === key;
                    const label = t("meetings.moreCount", { count: String(chip.items.length) });
                    return (
                      <button
                        key={key}
                        type="button"
                        data-calendar-more
                        onClick={(click) => setOverflow(open ? null : { key, items: chip.all, at: floatingPosition(click.currentTarget.getBoundingClientRect()) })}
                        className="absolute z-[6] inline-flex h-[22px] items-center justify-center rounded-full bg-[var(--brand-primary)] text-[11px] font-bold tabular-nums text-white shadow-md hover:brightness-110"
                        style={{
                          top: (chip.start / 60) * PX_PER_HOUR + 1,
                          insetInlineStart: `calc(100% - ${laid.stripReserve + CHIP_PX}px)`,
                          width: CHIP_PX - 3,
                        }}
                        title={label}
                        aria-label={label}
                        aria-expanded={open}
                        data-testid="calendar-more"
                      >
                        <span dir="ltr">+{chip.items.length}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {overflow ? (
        <div
          ref={popoverRef}
          className="fixed z-[60] max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
          style={{ left: overflow.at.left, top: overflow.at.top, width: FLOAT_WIDTH, transform: overflow.at.above ? "translateY(-100%)" : undefined }}
          data-testid="calendar-more-list"
        >
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold text-slate-500">
            {t("meetings.duringHour", { time: overflow.items[0]?.startTime ?? "" })}
          </p>
          {overflow.items.map((event) => {
            const hex = eventColor(event);
            return (
              <button
                key={`${event.kind}-${event.id}`}
                type="button"
                onClick={() => { setOverflow(null); onSelect(event); }}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start text-xs hover:bg-slate-50"
              >
                <span className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-[4px]" style={calendarEventStyle(event.kind, hex)} />
                <span className="min-w-0">
                  <span className="block tabular-nums text-slate-500" dir="ltr" style={{ textAlign: "end" }}>{timeRange(event.startTime, event.endTime)}</span>
                  <span className="flex items-center gap-1 font-semibold text-slate-900">{event.leadId ? <LeadMeetingTag compact /> : null}{event.title}</span>
                  <span className="block text-[11px] text-slate-500">
                    {event.kind === "task" ? t("schedule.task") : t("schedule.meeting")}
                    {event.people.length ? ` · ${event.people.map((id) => employeeName(employees, id)).join(", ")}` : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {tip ? (
        <div
          className="pointer-events-none fixed z-[60] rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl"
          style={{ left: tip.at.left, top: tip.at.top, width: FLOAT_WIDTH, transform: tip.at.above ? "translateY(-100%)" : undefined }}
          role="tooltip"
          data-testid="calendar-event-tip"
        >
          <p className="font-semibold text-slate-900">{tip.event.title}</p>
          <p className="mt-1 tabular-nums" dir="ltr" style={{ textAlign: "end" }}>{timeRange(tip.event.startTime, tip.event.endTime)}</p>
          <p>{tip.event.kind === "task" ? t("schedule.task") : t("schedule.meeting")}</p>
          <p>{t("common.project")}: {projectName(projects, tip.event.projectId)}</p>
          <p>{t("common.type")}: {taskTypeLabel(tip.event.type) || labelOf(tip.event.type)}</p>
          <p>{t("meetings.participants")}: {tip.event.people.map((id) => employeeName(employees, id)).join(", ") || "—"}</p>
          <p>{t("common.status")}: {labelOf(tip.event.status)}</p>
        </div>
      ) : null}
    </div>
  );
}

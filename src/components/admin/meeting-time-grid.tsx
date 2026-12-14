"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { employeeColorMap, taskTypeLabel, warmEventTone } from "@/lib/admin/palette";
import { eventsDuring, layoutDayWithBackground, maxSideBySide, type DayEventInput } from "@/lib/admin/calendar-layout";
import type { Employee } from "@/types/employee";
import type { Department, Project } from "@/types/department";
import { projectName } from "@/lib/admin/catalog";
import { labelOf } from "@/lib/admin/labels";

const LONG_PRESS_MS = 500;
const FLOAT_WIDTH = 240;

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
  return below + 180 < window.innerHeight
    ? { left, top: below, above: false }
    : { left, top: rect.top - 4, above: true };
}

function timeRange(start: string, end?: string | null) {
  return `${start}${end ? `–${end}` : ""}`;
}

/** "+tint" of a #rrggbb colour as a CSS colour with alpha. */
function tint(hex: string, alpha: number) {
  return `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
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
  const [overflow, setOverflow] = useState<{ key: string; day: string; hour: number; at: Floating } | null>(null);
  const sideBySide = maxSideBySide(days.length);
  // Columns shrink to the available width: the whole week fits on a computer screen.
  const columnsTemplate = `48px repeat(${days.length}, minmax(0, 1fr))`;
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

  function onBlockPointerDown(event: React.PointerEvent<HTMLElement>, item: CalendarEvent, mode: "move" | "resize") {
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
    if (!canDrag) return;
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
    if (!canDrag) {
      onSelect(item);
      return;
    }
    if (!drag || drag.id !== item.id) return;
    if (!drag.moved) onSelect(item);
    else onMove(item, drag.date, drag.startTime, drag.endTime);
    setDrag(null);
  }

  function renderEvent(
    { item: event, col, cols, start, end }: { item: CalendarEvent; col: number; cols: number; start: number; end: number },
    background: boolean,
  ) {
    const live = drag?.id === event.id ? drag : null;
    const top = ((live ? minutesFromCalendarStart(live.startTime) : start) / 60) * PX_PER_HOUR;
    const height = Math.max(26, ((live ? durationMinutes(live.startTime, live.endTime) : end - start) / 60) * PX_PER_HOUR - 3);
    const hex = eventColor(event);
    const hovered = tip?.event.id === event.id;
    const first = event.people[0] ? employeeName(employees, event.people[0]) : "";
    const extra = Math.max(0, event.people.length - 1);
    const time = timeRange(live?.startTime ?? event.startTime, live ? live.endTime : event.endTime);
    const compact = height < 42;
    return (
      <article
        key={`${event.kind}-${event.id}`}
        className={`absolute ${background ? "z-[3]" : "z-[5] shadow-sm"} select-none overflow-hidden rounded-md border-s-[3px] px-1.5 py-0.5 text-start text-slate-900 transition-colors [-webkit-touch-callout:none] dark:text-slate-100 ${canDrag ? "cursor-grab" : "cursor-pointer"}`}
        style={{
          top,
          height,
          insetInlineStart: `calc(${(col / cols) * 100}% + 2px)`,
          width: `calc(${100 / cols}% - 4px)`,
          background: tint(hex, background ? (hovered ? 0.16 : 0.08) : hovered ? 0.3 : 0.18),
          borderInlineStartColor: background ? tint(hex, 0.55) : hex,
        }}
        onPointerDown={(pointer) => onBlockPointerDown(pointer, event, "move")}
        onPointerMove={(pointer) => onBlockPointerMove(pointer, event)}
        onPointerUp={() => onBlockPointerUp(event)}
        onPointerCancel={() => { cancelPress(); setDrag(null); }}
        onContextMenu={(menu) => { if (pressTimer.current || suppressClick.current) menu.preventDefault(); }}
        onMouseEnter={(mouse) => setTip({ event, at: floatingPosition(mouse.currentTarget.getBoundingClientRect()), touch: false })}
        onMouseLeave={() => setTip((current) => (current && !current.touch && current.event.id === event.id ? null : current))}
        data-testid="calendar-event"
        data-background={background ? "true" : undefined}
      >
        {compact ? (
          <p className="truncate text-[11px] leading-[22px]">
            <span className="font-semibold tabular-nums" dir="ltr" style={{ color: hex }}>{live?.startTime ?? event.startTime}</span>
            {" "}
            <span className="font-semibold">{event.title}</span>
          </p>
        ) : (
          <>
            <p className="truncate text-[11px] font-semibold leading-4 tabular-nums" dir="ltr" style={{ color: hex, textAlign: "end" }}>
              {time}
            </p>
            <p className={`truncate text-xs font-semibold leading-4 ${background ? "opacity-75" : ""}`}>{event.title}</p>
            {height >= 52 && first ? (
              <p className="truncate text-[10px] leading-4 text-slate-600 dark:text-slate-300">{first}{extra ? ` +${extra}` : ""}</p>
            ) : null}
          </>
        )}
        {canDrag && !background ? (
          <button
            type="button"
            className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
            onPointerDown={(pointer) => onBlockPointerDown(pointer, event, "resize")}
            aria-label={t("meetings.resize")}
          />
        ) : null}
      </article>
    );
  }

  const overflowEvents = overflow
    ? eventsDuring(dayInputs(byDay.get(overflow.day) ?? []), overflow.hour * 60, overflow.hour * 60 + 60)
    : [];

  return (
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
            return (
              <div
                key={day}
                className={`min-w-0 border-s border-slate-100 px-1 py-2 text-center dark:border-white/5 ${isToday ? "bg-[rgb(229_169_60/0.14)]" : ""}`}
                data-testid="calendar-day-head"
                aria-current={isToday ? "date" : undefined}
              >
                <p className={`truncate text-xs ${isToday ? "font-bold text-[var(--brand-primary)]" : "font-medium text-slate-500"}`}>
                  {weekdayName(day)}
                </p>
                <p
                  className={`mx-auto mt-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm tabular-nums ${isToday ? "bg-[var(--brand-primary)] font-bold text-white" : "font-semibold text-slate-900"}`}
                  dir="ltr"
                >
                  {Number(day.slice(8))}.{Number(day.slice(5, 7))}
                </p>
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
            const inputs = dayInputs(byDay.get(day) ?? []);
            const laid = layoutDayWithBackground(inputs, sideBySide);
            return (
              <div
                key={day}
                data-cal-date={day}
                className={`relative min-w-0 border-s border-slate-100 dark:border-white/5 ${day === today ? "bg-[rgb(229_169_60/0.06)]" : ""}`}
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

                {laid.background.map((placed) => renderEvent(placed, true))}
                {laid.placed.map((placed) => renderEvent(placed, false))}

                {laid.overflow.map((chip) => {
                  const key = `${day}-${chip.start}`;
                  const open = overflow?.key === key;
                  return (
                    <div
                      key={key}
                      className="absolute z-[6] flex justify-center"
                      style={{
                        top: (chip.start / 60) * PX_PER_HOUR + 2,
                        insetInlineStart: `calc(${(chip.col / chip.cols) * 100}% + 2px)`,
                        width: `calc(${100 / chip.cols}% - 4px)`,
                      }}
                    >
                      <button
                        type="button"
                        data-calendar-more
                        onClick={(click) => setOverflow(open ? null : {
                          key,
                          day,
                          hour: Math.floor(chip.start / 60),
                          at: floatingPosition(click.currentTarget.getBoundingClientRect()),
                        })}
                        className="inline-flex h-6 max-w-full items-center justify-center truncate rounded-full bg-[var(--brand-primary)] px-2 text-[11px] font-bold text-white shadow-md ring-2 ring-white hover:brightness-110 dark:ring-[var(--surface)]"
                        aria-expanded={open}
                        data-testid="calendar-more"
                      >
                        {t("meetings.moreCount", { count: String(chip.items.length) })}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {overflow ? (
        <div
          ref={popoverRef}
          className="fixed z-[60] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
          style={{ left: overflow.at.left, top: overflow.at.top, width: FLOAT_WIDTH, transform: overflow.at.above ? "translateY(-100%)" : undefined }}
          data-testid="calendar-more-list"
        >
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold text-slate-500">
            {t("meetings.duringHour", { time: MEETING_HOURS[overflow.hour] ?? "" })}
          </p>
          {overflowEvents.map((event) => (
            <button
              key={`${event.kind}-${event.id}`}
              type="button"
              onClick={() => { setOverflow(null); onSelect(event); }}
              className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start text-xs hover:bg-slate-50"
            >
              <span className="mt-1 h-2.5 w-1 shrink-0 rounded-full" style={{ background: eventColor(event) }} />
              <span className="min-w-0">
                <span className="block tabular-nums text-slate-500" dir="ltr" style={{ textAlign: "end" }}>{timeRange(event.startTime, event.endTime)}</span>
                <span className="block font-semibold text-slate-900">{event.title}</span>
                {event.people.length ? (
                  <span className="block text-[11px] text-slate-500">{event.people.map((id) => employeeName(employees, id)).join(", ")}</span>
                ) : null}
              </span>
            </button>
          ))}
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
          <p>{t("common.project")}: {projectName(projects, tip.event.projectId)}</p>
          <p>{t("common.type")}: {taskTypeLabel(tip.event.type) || labelOf(tip.event.type)}</p>
          <p>{t("meetings.participants")}: {tip.event.people.map((id) => employeeName(employees, id)).join(", ") || "—"}</p>
          <p>{t("common.status")}: {labelOf(tip.event.status)}</p>
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlarmClock, CalendarCheck2, CalendarClock, ChevronLeft, ChevronRight, PhoneCall } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { listItemLabel, useLeadLists } from "@/components/crm/lead-lists";
import { ActionCard, KIND_ICONS, KIND_TONE, useActionWindows } from "@/components/crm/lead-next-step";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { fetchAgenda, type AgendaLead } from "@/lib/crm/client";
import { actionState, agendaByDay, agendaCounts, filterAgenda, sortAgendaDay } from "@/lib/crm/lead-actions";
import { shiftDateOnly } from "@/lib/dates/format";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { Lead, LeadAction } from "@/types/lead";

export type AgendaView = "day" | "week" | "month";
const VIEWS: AgendaView[] = ["day", "week", "month"];
/** The "today" list also shows planned steps missed in the last two weeks. */
const BACKLOG_DAYS = 14;
/** Actions shown in a week / month cell before "+X". */
export const CELL_ITEMS = 3;

function clockOf(date: Date | null) {
  if (!date) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** YYYY-MM-DD in the browser's time zone. */
export function localDate(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOf(date: string) {
  return new Date(`${date}T00:00:00`);
}

export function agendaRange(view: AgendaView, anchor: string) {
  if (view === "day") return { first: anchor, last: anchor };
  if (view === "week") {
    const weekday = startOf(anchor).getDay();
    const first = shiftDateOnly(anchor, -weekday);
    return { first, last: shiftDateOnly(first, 6) };
  }
  const first = `${anchor.slice(0, 7)}-01`;
  const next = new Date(startOf(first));
  next.setMonth(next.getMonth() + 1);
  return { first, last: shiftDateOnly(localDate(next), -1) };
}

function datesBetween(first: string, last: string) {
  const dates: string[] = [];
  for (let date = first; date <= last; date = shiftDateOnly(date, 1)) dates.push(date);
  return dates;
}

export function LeadAgenda({
  businessId,
  leads,
  employees,
  viewAll,
  canAssign,
  myEmployeeId,
  refreshKey,
  onOpenLead,
  onLogCall,
  onChanged,
  onConvertLead,
}: {
  /** "Done" with a positive result → open the lead with "הפיכה ללקוח". */
  onConvertLead?: (id: string) => void;
  businessId: string;
  leads: Lead[];
  employees: Employee[];
  viewAll: boolean;
  canAssign: boolean;
  myEmployeeId: string | null;
  refreshKey: number;
  onOpenLead: (id: string) => void;
  onLogCall: (lead: Lead, actionId: string) => void;
  onChanged: () => void;
}) {
  const { t, locale } = useI18n();
  const { lists } = useLeadLists();
  const [view, setView] = useState<AgendaView>("day");
  const [anchor, setAnchor] = useState(() => localDate());
  const [selected, setSelected] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [actions, setActions] = useState<LeadAction[]>([]);
  const [agendaLeads, setAgendaLeads] = useState<AgendaLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const today = localDate(now);
  const { first, last } = agendaRange(view, anchor);

  const load = useCallback(async () => {
    setLoading(true);
    const from = startOf(view === "day" ? shiftDateOnly(first, -BACKLOG_DAYS) : first);
    const to = startOf(shiftDateOnly(last, 1));
    const result = await fetchAgenda(businessId, from, to);
    setLoading(false);
    setNow(new Date());
    if (!result.ok) {
      setError(true);
      return;
    }
    setError(false);
    setActions(result.actions);
    setAgendaLeads(result.leads);
  }, [businessId, first, last, view]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const steps = useActionWindows({
    businessId,
    employees,
    canAssign,
    myEmployeeId,
    onChanged: () => {
      onChanged();
      void load();
    },
    onPositive: onConvertLead,
  });

  const leadById = useMemo(() => {
    const map = new Map<string, AgendaLead>(agendaLeads.map((lead) => [lead.id, lead]));
    for (const lead of leads) map.set(lead.id, lead);
    return map;
  }, [agendaLeads, leads]);

  const filtered = useMemo(() => filterAgenda(actions, { employeeId, typeId }), [actions, employeeId, typeId]);
  // Shown range: for "today", today's steps plus earlier ones still open (missed).
  const inView = useMemo(() => filtered.filter((action) => {
    const date = action.at ? localDate(action.at) : "";
    if (date >= first && date <= last) return true;
    return view === "day" && anchor === today && date < first && actionState(action, now) === "MISSED";
  }), [anchor, filtered, first, last, now, today, view]);
  const counts = agendaCounts(inView, now);
  const byDay = useMemo(() => {
    const map = agendaByDay(inView, now, Intl.DateTimeFormat().resolvedOptions().timeZone);
    return map;
  }, [inView, now]);

  // Week / month cells list the actions themselves (time · lead), by time.
  const itemsByDay = useMemo(() => {
    const map = new Map<string, LeadAction[]>();
    for (const action of inView) {
      if (action.status === "CANCELLED" || !action.at) continue;
      const date = localDate(action.at);
      map.set(date, [...(map.get(date) ?? []), action]);
    }
    for (const list of map.values()) list.sort((left, right) => (left.at?.getTime() ?? 0) - (right.at?.getTime() ?? 0));
    return map;
  }, [inView]);

  const listDate = view === "day" ? anchor : selected;
  const listed = useMemo(() => {
    if (!listDate) return [];
    if (view === "day") return sortAgendaDay(inView, now);
    return sortAgendaDay(inView.filter((action) => action.at && localDate(action.at) === listDate), now);
  }, [inView, listDate, now, view]);

  function move(direction: -1 | 1) {
    setSelected(null);
    if (view === "day") setAnchor(shiftDateOnly(anchor, direction));
    else if (view === "week") setAnchor(shiftDateOnly(anchor, direction * 7));
    else {
      const date = startOf(`${anchor.slice(0, 7)}-01`);
      date.setMonth(date.getMonth() + direction);
      setAnchor(localDate(date));
    }
  }

  const title = (() => {
    const format = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", options).format(startOf(date));
    if (view === "day") return format(anchor, { weekday: "long", day: "numeric", month: "long" });
    if (view === "week") return `${format(first, { day: "numeric", month: "short" })} – ${format(last, { day: "numeric", month: "short" })}`;
    return format(first, { month: "long", year: "numeric" });
  })();

  const card = "flex items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--line)] bg-white p-3 shadow-[var(--shadow)]";

  return (
    <div className="space-y-4" data-testid="lead-agenda">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {VIEWS.map((item) => (
              <button
                key={item}
                type="button"
                data-testid={`agenda-view-${item}`}
                onClick={() => { setView(item); setSelected(null); }}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${view === item ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
              >
                {t(`leadAgenda.view.${item}` as MessageKey)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => move(-1)} aria-label={t("leadAgenda.prev")} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50">
            <ChevronRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
          </button>
          <button type="button" onClick={() => move(1)} aria-label={t("leadAgenda.next")} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50">
            <ChevronLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
          </button>
          {anchor !== today ? (
            <button type="button" onClick={() => { setAnchor(today); setSelected(null); }} className="rounded-xl px-2 py-1.5 text-sm font-medium text-[var(--brand-primary)] hover:bg-amber-50">
              {t("leadAgenda.today")}
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {viewAll ? (
            <select className={`${inputClass} h-10 w-auto`} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} data-testid="agenda-filter-employee">
              <option value="">{t("crm.allAssignees")}</option>
              <option value="none">{t("common.unassigned")}</option>
              {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          ) : null}
          <select className={`${inputClass} h-10 w-auto`} value={typeId} onChange={(event) => setTypeId(event.target.value)} data-testid="agenda-filter-type">
            <option value="">{t("leadAgenda.allTypes")}</option>
            {lists.actionTypes.map((item) => <option key={item.id} value={item.id}>{listItemLabel(t, "actionTypes", item)}</option>)}
          </select>
        </div>
      </div>

      <h2 className="text-lg font-semibold text-slate-900" data-testid="agenda-title">{title}</h2>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className={card} data-testid="agenda-count-calls">
          <div><p className="text-sm text-slate-600">{t("leadAgenda.calls")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{counts.calls + counts.other}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl brand-gold-bg"><PhoneCall className="h-5 w-5" /></span>
        </div>
        <div className={card} data-testid="agenda-count-meetings">
          <div><p className="text-sm text-slate-600">{t("leadAgenda.meetings")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{counts.meetings}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-600"><CalendarClock className="h-5 w-5" /></span>
        </div>
        <div className={card} data-testid="agenda-count-missed">
          <div><p className="text-sm text-slate-600">{t("leadAgenda.missed")}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${counts.missed ? "text-red-600" : "text-slate-900"}`}>{counts.missed}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-red-50 text-red-600"><AlarmClock className="h-5 w-5" /></span>
        </div>
        <div className={card} data-testid="agenda-count-done">
          <div><p className="text-sm text-slate-600">{t("leadAgenda.done")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{counts.done}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><CalendarCheck2 className="h-5 w-5" /></span>
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {steps.error ? <p className="text-sm text-red-600">{steps.error}</p> : null}
      {loading && !actions.length ? <Spinner label={t("common.loading")} /> : null}

      {view !== "day" ? (
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-white" data-testid="agenda-board">
          <div className="grid grid-cols-7 border-b border-slate-100 text-center text-[11px] font-medium text-slate-500">
            {datesBetween(first, shiftDateOnly(first, 6)).map((date) => (
              <div key={date} className="py-1.5">
                {new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { weekday: "short" }).format(startOf(date))}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {view === "month"
              ? Array.from({ length: startOf(first).getDay() }, (_, index) => <div key={`pad-${index}`} className="min-h-16 border-b border-s border-slate-100" />)
              : null}
            {datesBetween(first, last).map((date) => {
              const day = byDay.get(date);
              const active = selected === date;
              const items = itemsByDay.get(date) ?? [];
              const shown = items.slice(0, CELL_ITEMS);
              const more = items.length - shown.length;
              return (
                <div
                  key={date}
                  data-testid="agenda-day"
                  data-date={date}
                  className={`flex min-h-24 min-w-0 flex-col gap-0.5 border-b border-s border-slate-100 p-1 text-start transition ${active ? "bg-[rgb(var(--brand-primary-rgb)/0.08)] ring-2 ring-inset ring-[var(--brand-gold)]" : ""} ${date === today && !active ? "bg-amber-50" : ""}`}
                >
                  <button
                    type="button"
                    data-testid="agenda-day-open"
                    onClick={() => setSelected(active ? null : date)}
                    aria-label={new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { weekday: "long", day: "numeric", month: "long" }).format(startOf(date))}
                    className={`flex items-center justify-between rounded-md px-0.5 text-xs tabular-nums hover:bg-slate-100 ${date === today ? "font-bold text-[var(--brand-primary)]" : "text-slate-600"}`}
                  >
                    <span>{Number(date.slice(8))}</span>
                    {day?.missed ? <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-label={t("leadAgenda.missed")} /> : null}
                  </button>
                  {shown.map((action) => {
                    const state = actionState(action, now);
                    const Icon = KIND_ICONS[action.kind];
                    const lead = leadById.get(action.leadId);
                    const name = lead?.name || lead?.phone || t("crm.noName");
                    return (
                      <button
                        key={action.id}
                        type="button"
                        data-testid="agenda-cell-item"
                        data-state={state}
                        data-kind={action.kind}
                        onClick={() => onOpenLead(action.leadId)}
                        title={`${clockOf(action.at)} · ${name}`}
                        className={`flex w-full min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-[11px] leading-tight transition hover:brightness-95 ${state === "MISSED" ? "bg-red-50 font-semibold text-red-700" : KIND_TONE[action.kind]} ${state === "DONE" ? "opacity-60" : ""}`}
                      >
                        <Icon className="hidden h-3 w-3 shrink-0 sm:block" aria-hidden />
                        <span className="shrink-0 tabular-nums" dir="ltr">{clockOf(action.at)}</span>
                        <span className="min-w-0 truncate"><span className="hidden sm:inline">· </span>{name}</span>
                      </button>
                    );
                  })}
                  {more > 0 ? (
                    <button
                      type="button"
                      data-testid="agenda-cell-more"
                      onClick={() => setSelected(date)}
                      className="rounded-md px-1 text-start text-[11px] font-semibold text-[var(--brand-primary)] hover:bg-slate-100"
                    >
                      +{more}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {listDate ? (
        <section className="space-y-2" data-testid="agenda-list">
          {view !== "day" ? (
            <h3 className="text-sm font-semibold text-slate-900">
              {new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { weekday: "long", day: "numeric", month: "long" }).format(startOf(listDate))}
            </h3>
          ) : null}
          {listed.map((action) => {
            const lead = leadById.get(action.leadId) ?? null;
            const full = leads.find((item) => item.id === action.leadId) ?? null;
            const target = lead ?? { id: action.leadId, name: "", phone: "", assignedEmployeeId: null };
            return (
              <ActionCard
                  key={action.id}
                  action={action}
                  lead={lead}
                  showLead
                  employees={employees}
                  now={now}
                  onDone={() => steps.markDone(target, action)}
                  onEdit={() => steps.edit(target, action)}
                  onCancel={() => void steps.cancel(target, action)}
                  onLogCall={full && action.kind === "CALL" ? () => onLogCall(full, action.id) : undefined}
                  onOpenLead={() => onOpenLead(action.leadId)}
                />
            );
          })}
          {!listed.length && !loading ? <EmptyState icon={CalendarCheck2} title={t("leadAgenda.empty")} /> : null}
        </section>
      ) : view !== "day" ? (
        <p className="text-sm text-slate-500">{t("leadAgenda.pickDay")}</p>
      ) : null}

      {steps.windows}
    </div>
  );
}

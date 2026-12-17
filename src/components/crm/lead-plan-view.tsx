"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Clock3, MapPin, PhoneCall, Video } from "lucide-react";
import { localDate } from "@/components/crm/lead-agenda";
import { listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { KIND_ICONS, KIND_TONE, NavLinks } from "@/components/crm/lead-next-step";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { fetchAgenda, type AgendaLead } from "@/lib/crm/client";
import { actionState } from "@/lib/crm/lead-actions";
import { buildDayPlan, buildWeekPlan, type DayPlan, type WeekPlanDay } from "@/lib/crm/lead-plan";
import { toCsv } from "@/lib/crm/lead-report";
import { shiftDateOnly } from "@/lib/dates/format";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { LeadAction, LeadLists } from "@/types/lead";

type Translate = ReturnType<typeof useI18n>["t"];

export function clock(date: Date | null) {
  if (!date) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function startOf(date: string) {
  return new Date(`${date}T00:00:00`);
}

/** The next week (Sunday – Saturday) after the given day. */
export function nextWeekDates(today: string) {
  const weekday = startOf(today).getDay();
  const first = shiftDateOnly(today, 7 - weekday);
  return Array.from({ length: 7 }, (_, index) => shiftDateOnly(first, index));
}

function typeLabel(t: Translate, lists: LeadLists, action: LeadAction) {
  return listValueLabel(t, lists, "actionTypes", action.typeId) || t(`leadAction.type.${action.kind}` as MessageKey);
}

export function planText(input: {
  t: Translate;
  lists: LeadLists;
  date: string;
  plan: DayPlan;
  leadName: (id: string) => string;
  employeeName: (id: string) => string;
}) {
  const { t, plan } = input;
  const lines = [
    `${t("leadPlan.title")} · ${input.date.split("-").reverse().join("/")}`,
    `${t("leadPlan.total")}: ${plan.total} · ${t("leadAgenda.meetings")}: ${plan.meetings} · ${t("leadAgenda.calls")}: ${plan.calls + plan.other}${plan.overlaps ? ` · ${t("leadPlan.overlaps")}: ${plan.overlaps}` : ""}`,
  ];
  for (const row of plan.employees) {
    lines.push("", `${input.employeeName(row.employeeId) || t("common.unassigned")}:`);
    const events = [
      ...row.items.map((item) => ({ at: item.start.getTime(), text: `  ${clock(item.start)}–${clock(item.end)} · ${typeLabel(t, input.lists, item.action)} · ${input.leadName(item.action.leadId)}${item.action.location ? ` · ${item.action.location}` : ""}${item.overlap ? ` ⚠ ${t("leadPlan.overlap")}` : ""}` })),
      ...row.gaps.map((gap) => ({ at: gap.from.getTime() + 1, text: `  ${t("leadPlan.free")} ${clock(gap.from)}–${clock(gap.to)} (${t("leadAction.minutes", { count: String(gap.minutes) })})` })),
    ].sort((left, right) => left.at - right.at);
    lines.push(...events.map((event) => event.text));
  }
  return lines.join("\n");
}

export function planCsv(input: {
  t: Translate;
  lists: LeadLists;
  rows: Array<{ date: string; plan: DayPlan }>;
  leadPhone: (id: string) => string;
  leadName: (id: string) => string;
  employeeName: (id: string) => string;
}) {
  const { t } = input;
  const out: Array<Array<string | number>> = [[
    t("leadPlan.employee"), t("leadDaily.day"), t("leadPlan.start"), t("leadPlan.end"), t("leadDaily.action"), t("crm.lead"), t("common.phone"), t("leadPlan.place"), t("common.note"), t("leadPlan.overlap"),
  ]];
  for (const { date, plan } of input.rows) {
    for (const row of plan.employees) {
      for (const item of row.items) {
        out.push([
          input.employeeName(row.employeeId) || t("common.unassigned"),
          date,
          clock(item.start),
          clock(item.end),
          typeLabel(t, input.lists, item.action),
          input.leadName(item.action.leadId),
          input.leadPhone(item.action.leadId),
          item.action.location,
          item.action.note,
          item.overlap ? "⚠" : "",
        ]);
      }
    }
  }
  return toCsv(out);
}

/** Loads the planned actions of [first, last] (browser days) with their leads. */
function usePlanActions(businessId: string, first: string, last: string) {
  const [actions, setActions] = useState<LeadAction[]>([]);
  const [leads, setLeads] = useState<AgendaLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchAgenda(businessId, startOf(first), startOf(shiftDateOnly(last, 1)));
    setLoading(false);
    if (!result.ok) {
      setError(true);
      return;
    }
    setError(false);
    setActions(result.actions);
    setLeads(result.leads);
  }, [businessId, first, last]);
  useEffect(() => {
    void load();
  }, [load]);
  return { actions, leads, loading, error };
}

export type PlanExport = { text: string; csv: string } | null;

/** Today / a future day: what is planned, by employee and time, with free time and overlaps. */
export function LeadDayPlan({
  businessId,
  date,
  employees,
  onOpenLead,
  onExport,
}: {
  businessId: string;
  date: string;
  employees: Employee[];
  onOpenLead: (id: string) => void;
  onExport: (value: PlanExport) => void;
}) {
  const { t, locale } = useI18n();
  const { lists } = useLeadLists();
  const { actions, leads, loading, error } = usePlanActions(businessId, date, date);
  const now = useMemo(() => new Date(), []);
  const plan = useMemo(() => buildDayPlan(actions), [actions]);
  const leadById = useMemo(() => new Map(leads.map((lead) => [lead.id, lead])), [leads]);
  const leadName = useCallback((id: string) => leadById.get(id)?.name || leadById.get(id)?.phone || t("crm.noName"), [leadById, t]);
  const employeeName = useCallback((id: string) => employees.find((item) => item.id === id)?.displayName ?? "", [employees]);

  useEffect(() => {
    if (loading) return;
    onExport({
      text: planText({ t, lists, date, plan, leadName, employeeName }),
      csv: planCsv({ t, lists, rows: [{ date, plan }], leadName, leadPhone: (id) => leadById.get(id)?.phone ?? "", employeeName }),
    });
  }, [date, employeeName, leadById, leadName, lists, loading, onExport, plan, t]);

  const tile = "rounded-[var(--radius)] border border-[var(--line)] bg-white p-3 shadow-[var(--shadow)]";

  return (
    <div className="space-y-4" data-testid="lead-plan-day">
      <p className="text-sm text-slate-500">
        {t("leadPlan.dayIntro", { date: new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { weekday: "long", day: "numeric", month: "long" }).format(startOf(date)) })}
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className={tile} data-testid="plan-total"><p className="text-xs text-slate-500">{t("leadPlan.total")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{plan.total}</p></div>
        <div className={tile} data-testid="plan-meetings"><p className="text-xs text-slate-500">{t("leadAgenda.meetings")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{plan.meetings}</p></div>
        <div className={tile} data-testid="plan-calls"><p className="text-xs text-slate-500">{t("leadAgenda.calls")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{plan.calls + plan.other}</p></div>
        <div className={tile} data-testid="plan-overlaps">
          <p className="text-xs text-slate-500">{t("leadPlan.overlaps")}</p>
          <p className={`mt-1 text-2xl font-bold tabular-nums ${plan.overlaps ? "text-red-600" : "text-slate-900"}`}>{plan.overlaps}</p>
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {loading && !actions.length ? <Spinner label={t("common.loading")} /> : null}
      {!loading && !plan.total ? <EmptyState icon={CalendarClock} title={t("leadPlan.empty")} /> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        {plan.employees.map((row) => {
          const events = [
            ...row.items.map((item) => ({ kind: "item" as const, at: item.start.getTime(), item })),
            ...row.gaps.map((gap) => ({ kind: "gap" as const, at: gap.from.getTime() + 1, gap })),
          ].sort((left, right) => left.at - right.at);
          return (
            <section key={row.employeeId || "none"} className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]" data-testid="plan-employee">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <h3 className="font-semibold text-slate-900">{employeeName(row.employeeId) || t("common.unassigned")}</h3>
                <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{t("leadPlan.items", { count: String(row.items.length) })}</span>
                  {row.meetingMinutes ? <span>· {t("leadPlan.meetingTime", { count: String(Math.round((row.meetingMinutes / 60) * 10) / 10) })}</span> : null}
                  {row.overlaps ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700" data-testid="plan-overlap-badge">
                      <AlertTriangle className="h-3 w-3" /> {t("leadPlan.overlapCount", { count: String(row.overlaps) })}
                    </span>
                  ) : null}
                </p>
              </header>
              <ol className="space-y-1.5 p-3">
                {events.map((event) => {
                  if (event.kind === "gap") {
                    return (
                      <li key={`gap-${event.at}`} data-testid="plan-gap" className="flex items-center gap-2 rounded-xl border border-dashed border-emerald-200 px-3 py-1.5 text-xs text-emerald-700">
                        <Clock3 className="h-3.5 w-3.5" />
                        {t("leadPlan.free")} <bdi className="tabular-nums" dir="ltr">{clock(event.gap.from)}–{clock(event.gap.to)}</bdi>
                        <span className="text-emerald-600/80">({t("leadAction.minutes", { count: String(event.gap.minutes) })})</span>
                      </li>
                    );
                  }
                  const { item } = event;
                  const Icon = KIND_ICONS[item.action.kind];
                  const state = actionState(item.action, now);
                  const lead = leadById.get(item.action.leadId);
                  return (
                    <li key={item.action.id} data-testid="plan-item" data-overlap={item.overlap ? "1" : "0"} className={`rounded-xl border px-3 py-2 ${item.overlap ? "border-red-200 bg-red-50/70" : "border-[var(--line)] bg-white"}`}>
                      <div className="flex items-start gap-2.5">
                        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${state === "MISSED" ? "bg-red-100 text-red-600" : KIND_TONE[item.action.kind]}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-x-2 text-sm">
                            <bdi className="font-semibold tabular-nums text-slate-900" dir="ltr">{clock(item.start)}–{clock(item.end)}</bdi>
                            <button type="button" onClick={() => onOpenLead(item.action.leadId)} className="min-w-0 truncate font-medium text-slate-900 hover:underline">
                              {leadName(item.action.leadId)}
                            </button>
                            <span className="text-xs text-slate-500">{typeLabel(t, lists, item.action)}</span>
                            {state === "DONE" ? <span className="rounded-full bg-emerald-50 px-2 text-[11px] text-emerald-700">{t("leadAction.state.DONE")}</span> : null}
                            {state === "MISSED" ? <span className="rounded-full bg-red-50 px-2 text-[11px] text-red-700">{t("leadAction.state.MISSED")}</span> : null}
                          </p>
                          {lead?.phone ? <p className="text-xs text-slate-500"><bdi dir="ltr">{lead.phone}</bdi></p> : null}
                          {item.action.location ? (
                            item.action.kind === "MEETING_ZOOM" && /^https?:\/\//.test(item.action.location) ? (
                              <a href={item.action.location} target="_blank" rel="noreferrer" dir="ltr" className="mt-0.5 flex items-center gap-1 truncate text-xs text-[var(--brand-primary)] underline">
                                <Video className="h-3 w-3 shrink-0" /> {item.action.location}
                              </a>
                            ) : (
                              <div>
                                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600"><MapPin className="h-3 w-3 shrink-0" /> {item.action.location}</p>
                                {item.action.kind === "MEETING_SITE" ? <NavLinks address={item.action.location} /> : null}
                              </div>
                            )
                          ) : null}
                          {item.action.note ? <p className="mt-0.5 text-xs text-slate-600">{item.action.note}</p> : null}
                          {item.overlap ? (
                            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-700" data-testid="plan-overlap">
                              <AlertTriangle className="h-3 w-3" /> {t("leadPlan.overlapHint")}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Next week in short: per day the number of actions and meetings, first – last, overlaps. */
export function LeadWeekPlan({
  businessId,
  today,
  employees,
  onPickDay,
  onExport,
}: {
  businessId: string;
  today: string;
  employees: Employee[];
  onPickDay: (date: string) => void;
  onExport: (value: PlanExport) => void;
}) {
  const { t, locale } = useI18n();
  const { lists } = useLeadLists();
  const dates = useMemo(() => nextWeekDates(today), [today]);
  const { actions, leads, loading, error } = usePlanActions(businessId, dates[0]!, dates[6]!);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const days: WeekPlanDay[] = useMemo(() => buildWeekPlan(actions, dates, zone), [actions, dates, zone]);
  const leadById = useMemo(() => new Map(leads.map((lead) => [lead.id, lead])), [leads]);

  useEffect(() => {
    if (loading) return;
    const employeeName = (id: string) => employees.find((item) => item.id === id)?.displayName ?? "";
    const leadName = (id: string) => leadById.get(id)?.name || leadById.get(id)?.phone || t("crm.noName");
    const rows = dates.map((date) => ({ date, plan: buildDayPlan(actions.filter((action) => action.at && localDate(action.at) === date)) }));
    const text = [
      `${t("leadPlan.weekTitle")} · ${dates[0]!.split("-").reverse().join("/")} – ${dates[6]!.split("-").reverse().join("/")}`,
      ...days.map((day) => `${day.date.split("-").reverse().join("/")}: ${day.total} (${t("leadAgenda.meetings")} ${day.meetings})${day.first ? ` ${day.first}–${day.last}` : ""}${day.overlaps ? ` ⚠ ${t("leadPlan.overlaps")} ${day.overlaps}` : ""}`),
    ].join("\n");
    onExport({ text, csv: planCsv({ t, lists, rows, leadName, leadPhone: (id) => leadById.get(id)?.phone ?? "", employeeName }) });
  }, [actions, dates, days, employees, leadById, lists, loading, onExport, t]);

  const format = (date: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar" : "he-IL", { weekday: "short", day: "numeric", month: "numeric" }).format(startOf(date));

  return (
    <div className="space-y-3" data-testid="lead-plan-week">
      {error ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}
      {loading && !actions.length ? <Spinner label={t("common.loading")} /> : null}
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-7">
        {days.map((day) => (
          <li key={day.date}>
            <button
              type="button"
              data-testid="plan-week-day"
              onClick={() => onPickDay(day.date)}
              className="flex w-full flex-row items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--line)] bg-white p-3 text-start shadow-[var(--shadow)] transition hover:border-[var(--brand-gold)] xl:flex-col xl:items-start"
            >
              <span className="text-sm font-semibold text-slate-900">{format(day.date)}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1"><PhoneCall className="h-3 w-3" /> {day.calls + (day.total - day.calls - day.meetings)}</span>
                <span className="inline-flex items-center gap-1 text-sky-700"><CalendarClock className="h-3 w-3" /> {day.meetings}</span>
                {day.first ? <bdi className="tabular-nums text-slate-500" dir="ltr">{day.first}–{day.last}</bdi> : <span className="text-slate-400">—</span>}
                {day.overlaps ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-1.5 font-semibold text-red-700"><AlertTriangle className="h-3 w-3" />{day.overlaps}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

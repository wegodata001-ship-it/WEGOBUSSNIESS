"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlarmClock,
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  List,
  Clock,
  Flame,
  MessageCircle,
  Phone,
  PhoneCall,
  PhoneMissed,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Field, GhostButton, Modal, ModalSection, PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { CallLogModal } from "@/components/crm/call-log-modal";
import { callOutcomeKey, LeadSourceBadge, LeadStatusBadge, leadSourceKey } from "@/components/crm/lead-badges";
import { LeadDetailModal } from "@/components/crm/lead-detail-modal";
import { LeadAgenda } from "@/components/crm/lead-agenda";
import { LeadAnalyticsView } from "@/components/crm/lead-analytics";
import { LeadDailySummary } from "@/components/crm/lead-daily-summary";
import { LeadListSelect, LeadListTags, LeadListsProvider, listValueLabel, useLeadLists, useLeadListsState } from "@/components/crm/lead-lists";
import { needsNextStep } from "@/lib/crm/lead-actions";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { dateTimeLabel, relativeTimeLabel } from "@/lib/admin/relative-time";
import {
  createLeadRequest,
  fetchLeads,
  fetchMetaStatus,
  runMetaSync,
  type LeadsAccess,
  type MetaStatus,
} from "@/lib/crm/client";
import {
  compareCallQueue,
  isClosedStatus,
  isStaleNewLead,
  leadBucket,
  matchesLeadSearch,
  matchesListFilter,
  needsCallNow,
  normalizePhone,
  whatsappNumber,
} from "@/lib/crm/lead-rules";
import { listBusinessEmployees } from "@/lib/data/employees";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import { LEAD_SOURCES, type Lead, type LeadSource } from "@/types/lead";
import { useWindowDraft } from "@/components/ui/use-window-draft";

type Tab = "callNow" | "noAnswer" | "active" | "all" | "closed";
const TABS: Tab[] = ["callNow", "noAnswer", "active", "all", "closed"];
type PageView = "list" | "agenda" | "daily" | "analytics";
const PAGE_VIEWS: Array<{ id: PageView; icon: typeof List }> = [
  { id: "list", icon: List },
  { id: "agenda", icon: CalendarDays },
  { id: "daily", icon: ClipboardList },
  { id: "analytics", icon: BarChart3 },
];
const REFRESH_MS = 60_000;

export function LeadsView() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { business, can, membership } = useBusinessContext();
  const businessId = business?.id ?? null;
  const allowed = can("leads.view") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";

  const [leads, setLeads] = useState<Lead[]>([]);
  const [access, setAccess] = useState<LeadsAccess>({ viewAll: false, manage: false, employeeId: null });
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [tab, setTab] = useState<Tab>("callNow");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<LeadSource | "">("");
  const [assignee, setAssignee] = useState<string>("");
  const [category, setCategory] = useState("");
  const [industry, setIndustry] = useState("");
  const [callFor, setCallFor] = useState<{ lead: Lead; actionId: string | null } | null>(null);
  const callLead = callFor?.lead ?? null;
  const setCallLead = (lead: Lead | null, actionId: string | null = null) => setCallFor(lead ? { lead, actionId } : null);
  const [refreshKey, setRefreshKey] = useState(0);
  const listsState = useLeadListsState(allowed ? businessId : null);
  const viewParam = searchParams.get("view");
  const pageView: PageView = viewParam === "agenda" || viewParam === "daily" || viewParam === "analytics" ? viewParam : "list";
  const [creating, setCreating] = useState(false);
  const [meta, setMeta] = useState<MetaStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const openLeadId = searchParams.get("leadId");
  const wantsNew = searchParams.get("new") === "1";

  // "/leads?new=1" (from the phone's quick-add button) opens the new-lead form.
  useEffect(() => {
    if (!wantsNew) return;
    setCreating(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("new");
    const qs = params.toString();
    router.replace(qs ? `/leads?${qs}` : "/leads", { scroll: false });
  }, [router, searchParams, wantsNew]);

  const load = useCallback(async (silent = false) => {
    if (!businessId) return;
    if (!silent) setLoading(true);
    const result = await fetchLeads(businessId);
    if (result.ok) {
      setLeads(result.leads);
      setAccess(result.access);
      setLoadError("");
    } else {
      setLoadError(result.error);
    }
    setNow(new Date());
    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    if (!allowed) return;
    void load();
    const timer = window.setInterval(() => void load(true), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [allowed, load]);

  useEffect(() => {
    if (!businessId || !allowed) return;
    void listBusinessEmployees(businessId).then((result) => {
      setEmployees((result.data ?? []).filter((item) => item.status !== "INACTIVE"));
    });
  }, [allowed, businessId]);

  useEffect(() => {
    if (!businessId || !access.manage) return;
    void fetchMetaStatus(businessId).then(setMeta);
  }, [access.manage, businessId]);

  const filtered = useMemo(() => leads.filter((lead) => {
    if (!matchesLeadSearch(lead, query)) return false;
    if (source && lead.source !== source) return false;
    if (assignee === "none" && lead.assignedEmployeeId) return false;
    if (assignee && assignee !== "none" && lead.assignedEmployeeId !== assignee) return false;
    if (!matchesListFilter(lead.categoryId, category)) return false;
    if (!matchesListFilter(lead.industryId, industry)) return false;
    return true;
  }), [assignee, category, industry, leads, query, source]);

  const byTab = useMemo(() => {
    const closed = filtered.filter((lead) => isClosedStatus(lead.status));
    const open = filtered.filter((lead) => !isClosedStatus(lead.status));
    const newestFirst = (left: Lead, right: Lead) => (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0);
    return {
      callNow: open.filter((lead) => needsCallNow(lead, now)).sort(compareCallQueue),
      noAnswer: open.filter((lead) => lead.status === "NO_ANSWER").sort(compareCallQueue),
      active: open.filter((lead) => !needsCallNow(lead, now)).sort(compareCallQueue),
      all: [...filtered].sort(newestFirst),
      closed: closed.sort((left, right) => (right.updatedAt?.getTime() ?? 0) - (left.updatedAt?.getTime() ?? 0)),
    } satisfies Record<Tab, Lead[]>;
  }, [filtered, now]);

  const stats = useMemo(() => {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      callNow: leads.filter((lead) => needsCallNow(lead, now)).length,
      noAnswer: leads.filter((lead) => lead.status === "NO_ANSWER").length,
      today: leads.filter((lead) => (lead.createdAt?.getTime() ?? 0) >= startOfDay.getTime()).length,
      wonMonth: leads.filter((lead) => lead.status === "WON" && (lead.updatedAt?.getTime() ?? 0) >= startOfMonth.getTime()).length,
    };
  }, [leads, now]);

  function setPageView(next: PageView) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "list") params.delete("view");
    else params.set("view", next);
    const qs = params.toString();
    router.replace(qs ? `/leads?${qs}` : "/leads", { scroll: false });
  }

  function changed() {
    void load(true);
    setRefreshKey((value) => value + 1);
  }

  function openLead(id: string | null, convert = false) {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("leadId", id);
    else params.delete("leadId");
    if (id && convert) params.set("convert", "1");
    else params.delete("convert");
    const qs = params.toString();
    router.replace(qs ? `/leads?${qs}` : "/leads", { scroll: false });
  }

  async function syncMeta() {
    if (!businessId) return;
    setSyncing(true);
    setSyncMessage("");
    const result = await runMetaSync(businessId);
    setSyncing(false);
    if (result.ok) {
      setSyncMessage(t("crm.syncDone", { imported: String(result.data.imported), repaired: String(result.data.repaired) }));
      await load(true);
    } else {
      setSyncMessage(t("crm.syncFailed"));
    }
  }

  if (!allowed) return <EmptyState icon={UsersRound} title={t("empty.noAccess")} />;
  if (loading && !leads.length) return <Spinner label={t("common.loading")} />;

  const employeeName = (id: string | null) => employees.find((item) => item.id === id)?.displayName ?? "";
  const rows = byTab[tab];

  return (
    <LeadListsProvider value={listsState}>
    <div className="space-y-5">
      <PageHeader
        title={t("crm.title")}
        subtitle={t("crm.subtitle")}
        actions={
          <>
            {access.manage && meta?.ready && meta.connectedToThisBusiness ? (
              <GhostButton disabled={syncing} onClick={() => void syncMeta()}>
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                {t("crm.syncMeta")}
              </GhostButton>
            ) : null}
            <PrimaryButton onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              {t("crm.newLead")}
            </PrimaryButton>
          </>
        }
      />

      {access.manage && meta && !(meta.ready && meta.connectedToThisBusiness) ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{t("crm.metaNotConnected")}</p>
        </div>
      ) : null}
      {syncMessage ? <p className="text-sm text-slate-600">{syncMessage}</p> : null}
      {loadError ? <p className="text-sm text-red-600">{t("crm.loadFailed")}</p> : null}

      <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-[var(--line)] bg-white p-1 shadow-[var(--shadow)]" data-testid="leads-views">
        {PAGE_VIEWS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            data-testid={`leads-view-${id}`}
            aria-pressed={pageView === id}
            onClick={() => setPageView(id)}
            className={`flex shrink-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm transition ${
              pageView === id ? "brand-gold-bg font-semibold" : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Icon className="h-4 w-4" />
            {t(`leadsPage.view.${id}` as MessageKey)}
          </button>
        ))}
      </nav>

      {pageView === "agenda" && businessId ? (
        <LeadAgenda
          businessId={businessId}
          leads={leads}
          employees={employees}
          viewAll={access.viewAll}
          canAssign={access.manage}
          myEmployeeId={access.employeeId}
          refreshKey={refreshKey}
          onOpenLead={(id) => openLead(id)}
          onConvertLead={access.manage ? (id) => openLead(id, true) : undefined}
          onLogCall={(lead, actionId) => setCallLead(lead, actionId)}
          onChanged={() => void load(true)}
        />
      ) : null}
      {pageView === "daily" && businessId ? <LeadDailySummary businessId={businessId} employees={employees} onOpenLead={(id) => openLead(id)} /> : null}
      {pageView === "analytics" && businessId ? <LeadAnalyticsView businessId={businessId} employees={employees} viewAll={access.viewAll} canAssign={access.manage} myEmployeeId={access.employeeId} onChanged={() => void load(true)} onOpenLead={(id) => openLead(id)} /> : null}

      {pageView === "list" ? (
      <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={Flame} tone="gold" label={t("crm.kpi.callNow")} value={stats.callNow} onClick={() => setTab("callNow")} />
        <Stat icon={PhoneMissed} tone="amber" label={t("crm.kpi.noAnswer")} value={stats.noAnswer} onClick={() => setTab("noAnswer")} />
        <Stat icon={Sparkles} tone="sky" label={t("crm.kpi.today")} value={stats.today} onClick={() => setTab("all")} />
        <Stat icon={CheckCircle2} tone="emerald" label={t("crm.kpi.wonMonth")} value={stats.wonMonth} onClick={() => setTab("closed")} />
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white shadow-[var(--shadow)]">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 md:flex-row md:items-center md:justify-between">
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
            {TABS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTab(item)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                  tab === item ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {t(`crm.tab.${item}` as MessageKey)}
                <span className={`rounded-full px-1.5 text-[11px] ${tab === item ? "brand-gold-bg" : "bg-slate-200 text-slate-600"}`}>
                  {byTab[item].length}
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 md:w-56 md:flex-none">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${inputClass} h-10 ps-9`}
                placeholder={t("crm.searchPlaceholder")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <select className={`${inputClass} h-10 w-auto`} value={source} onChange={(event) => setSource(event.target.value as LeadSource | "")}>
              <option value="">{t("crm.allSources")}</option>
              {LEAD_SOURCES.map((item) => <option key={item} value={item}>{t(leadSourceKey(item))}</option>)}
            </select>
            {access.viewAll ? (
              <select className={`${inputClass} h-10 w-auto`} value={assignee} onChange={(event) => setAssignee(event.target.value)}>
                <option value="">{t("crm.allAssignees")}</option>
                <option value="none">{t("common.unassigned")}</option>
                {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
              </select>
            ) : null}
            <LeadListSelect
              list="categories"
              value={category}
              onChange={setCategory}
              emptyLabel={t("leadList.allCategories")}
              className={`${inputClass} h-10 w-auto`}
              testId="filter-category"
              filter
            />
            <LeadListSelect
              list="industries"
              value={industry}
              onChange={setIndustry}
              emptyLabel={t("leadList.allIndustries")}
              className={`${inputClass} h-10 w-auto`}
              testId="filter-industry"
              filter
            />
            {query || source || assignee || category || industry ? (
              <button
                type="button"
                data-testid="leads-filters-clear"
                onClick={() => {
                  setQuery("");
                  setSource("");
                  setAssignee("");
                  setCategory("");
                  setIndustry("");
                }}
                className="inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-medium text-[var(--brand-primary)] hover:bg-amber-50"
              >
                × {t("filters.clear")}
              </button>
            ) : null}
          </div>
        </div>

        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((lead) => (
              <LeadRow
                key={lead.id}
                lead={lead}
                now={now}
                assigneeName={employeeName(lead.assignedEmployeeId)}
                onOpen={() => openLead(lead.id)}
                onLogCall={() => setCallLead(lead)}
              />
            ))}
          </ul>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={tab === "callNow" ? CheckCircle2 : UsersRound}
              title={tab === "callNow" ? t("crm.emptyCallNow") : t("crm.empty")}
            />
          </div>
        )}
      </div>
      </>
      ) : null}

      {callLead && businessId ? (
        <CallLogModal
          businessId={businessId}
          lead={callLead}
          actionId={callFor?.actionId ?? null}
          employees={employees}
          canAssign={access.manage}
          myEmployeeId={access.employeeId}
          onClose={() => setCallLead(null)}
          onSaved={() => {
            setCallLead(null);
            changed();
          }}
        />
      ) : null}

      {openLeadId && businessId && !callLead ? (
        <LeadDetailModal
          businessId={businessId}
          leadId={openLeadId}
          autoConvert={searchParams.get("convert") === "1"}
          employees={employees}
          canManage={access.manage}
          myEmployeeId={access.employeeId}
          onClose={() => openLead(null)}
          onChanged={changed}
          onLogCall={(lead, actionId) => setCallLead(lead, actionId ?? null)}
        />
      ) : null}

      {creating && businessId ? (
        <NewLeadModal
          businessId={businessId}
          employees={employees}
          canAssign={access.manage}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            changed();
            openLead(id);
          }}
        />
      ) : null}
    </div>
    </LeadListsProvider>
  );
}

const STAT_TONES = {
  gold: "brand-gold-bg",
  amber: "bg-amber-50 text-amber-600",
  sky: "bg-sky-50 text-sky-600",
  emerald: "bg-emerald-50 text-emerald-600",
} as const;

function Stat({
  icon: Icon,
  label,
  value,
  tone,
  onClick,
}: {
  icon: typeof Flame;
  label: string;
  value: number;
  tone: keyof typeof STAT_TONES;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 text-start shadow-[var(--shadow)] transition hover:-translate-y-0.5 hover:border-[var(--brand-gold)]/50"
    >
      <div>
        <p className="text-sm text-slate-600">{label}</p>
        <p data-kpi className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{value}</p>
      </div>
      <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${STAT_TONES[tone]}`}>
        <Icon className="h-5 w-5" />
      </span>
    </button>
  );
}

export function LeadRow({
  lead,
  now,
  assigneeName,
  onOpen,
  onLogCall,
}: {
  lead: Lead;
  now: Date;
  assigneeName: string;
  onOpen: () => void;
  onLogCall: () => void;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const bucket = leadBucket(lead, now);
  const stale = isStaleNewLead(lead, now);
  const overdue = bucket === "due";
  const noNextStep = needsNextStep(lead);
  const nextType = listValueLabel(t, lists, "actionTypes", lead.nextActionTypeId);

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50 md:flex-row md:items-center">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-start gap-3 text-start">
        <span
          className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
            stale || overdue ? "bg-red-50 text-red-600 ring-2 ring-red-200" : "brand-gold-bg"
          }`}
        >
          {(lead.name || lead.phone || "?").slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold text-slate-900">{lead.name || t("crm.noName")}</span>
            <LeadStatusBadge status={lead.status} />
            <LeadSourceBadge source={lead.source} platform={lead.metaPlatform} />
            <LeadListTags categoryId={lead.categoryId} industryId={lead.industryId} />
            {noNextStep ? (
              <span data-testid="lead-no-next-step-tag" className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200/60">
                <AlertTriangle className="h-3 w-3" />
                {t("leadAction.noNextStep")}
              </span>
            ) : null}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            {lead.phone ? <span dir="ltr">{lead.phone}</span> : null}
            {lead.interest || lead.campaignName ? <span className="truncate">{lead.interest || lead.campaignName}</span> : null}
            {assigneeName ? <span>· {assigneeName}</span> : null}
            <span>· {relativeTimeLabel(lead.createdAt)}</span>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {lead.lastCallOutcome ? (
              <span className="text-slate-500">
                <PhoneCall className="me-1 inline h-3 w-3" />
                {t(callOutcomeKey(lead.lastCallOutcome))} · {relativeTimeLabel(lead.lastCallAt)}
                {lead.unreachedCount > 1 ? ` · ${t("crm.attempts", { count: String(lead.unreachedCount) })}` : ""}
              </span>
            ) : null}
            {lead.nextFollowUpAt && !isClosedStatus(lead.status) ? (
              <span className={overdue ? "font-semibold text-red-600" : "text-violet-700"}>
                {overdue ? <AlarmClock className="me-1 inline h-3 w-3" /> : <Clock className="me-1 inline h-3 w-3" />}
                {nextType ? `${nextType} · ` : overdue ? `${t("crm.callbackDue")} ` : `${t("crm.callbackAt")} `}{dateTimeLabel(lead.nextFollowUpAt)}
              </span>
            ) : null}
            {stale ? <span className="font-semibold text-red-600">{t("crm.waitingTooLong")}</span> : null}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-2 ps-[3.25rem] md:ps-0">
        {lead.phone ? (
          <>
            <a
              href={`tel:${normalizePhone(lead.phone)}`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
              aria-label={t("crm.callNow")}
              title={t("crm.callNow")}
            >
              <Phone className="h-4 w-4" />
            </a>
            <a
              href={`https://wa.me/${whatsappNumber(lead.phone)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-emerald-600 hover:bg-slate-50"
              aria-label="WhatsApp"
              title="WhatsApp"
            >
              <MessageCircle className="h-4 w-4" />
            </a>
          </>
        ) : null}
        {!isClosedStatus(lead.status) ? (
          <button
            type="button"
            onClick={onLogCall}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--brand-gold)]/50 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <PhoneCall className="h-4 w-4 text-[var(--brand-gold-deep)]" />
            {t("crm.logCall")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function NewLeadModal({
  businessId,
  employees,
  canAssign,
  onClose,
  onCreated,
}: {
  businessId: string;
  employees: Employee[];
  canAssign: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState({ name: "", phone: "", email: "", interest: "", source: "PHONE" as LeadSource, assignedEmployeeId: "", notes: "", categoryId: "", industryId: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const win = useWindowDraft({ form: "lead", recordId: "new", value: draft, onRestore: setDraft, onClose });

  async function save() {
    setBusy(true);
    setError("");
    const result = await createLeadRequest(businessId, {
      ...draft,
      assignedEmployeeId: draft.assignedEmployeeId || null,
      categoryId: draft.categoryId || null,
      industryId: draft.industryId || null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error === "NAME_OR_PHONE_REQUIRED" ? t("crm.nameOrPhone") : t("crm.saveFailed"));
      return;
    }
    win.markSaved();
    onCreated(result.data.id);
  }

  return (
    <Modal title={t("crm.newLead")} onClose={win.requestClose}>
      <div className="grid gap-3">
      {win.notice}
      <ModalSection title={t("modalSection.contact")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("common.name")}>
          <input className={inputClass} autoFocus value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </Field>
        <Field label={t("common.phone")}>
          <input className={inputClass} dir="ltr" inputMode="tel" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} />
        </Field>
        <Field label={t("common.email")}>
          <input className={inputClass} dir="ltr" type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
        </Field>
      </div>
      </ModalSection>
      <ModalSection title={t("modalSection.lead")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("crm.interest")}>
          <input className={inputClass} value={draft.interest} onChange={(event) => setDraft({ ...draft, interest: event.target.value })} />
        </Field>
        <Field label={t("crm.source")}>
          <select className={inputClass} value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value as LeadSource })}>
            {LEAD_SOURCES.map((item) => <option key={item} value={item}>{t(leadSourceKey(item))}</option>)}
          </select>
        </Field>
        <Field label={t("leadList.category")}>
          <LeadListSelect list="categories" value={draft.categoryId ?? ""} onChange={(value) => setDraft({ ...draft, categoryId: value })} testId="new-lead-category" />
        </Field>
        <Field label={t("leadList.industry")}>
          <LeadListSelect list="industries" value={draft.industryId ?? ""} onChange={(value) => setDraft({ ...draft, industryId: value })} testId="new-lead-industry" />
        </Field>
        {canAssign ? (
          <Field label={t("crm.assignee")}>
            <select className={inputClass} value={draft.assignedEmployeeId} onChange={(event) => setDraft({ ...draft, assignedEmployeeId: event.target.value })}>
              <option value="">{t("common.unassigned")}</option>
              {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          </Field>
        ) : null}
        <div className="sm:col-span-2">
          <Field label={t("common.notes")}>
            <textarea className={`${inputClass} h-20 py-2`} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
          </Field>
        </div>
      </div>
      </ModalSection>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {win.unsavedLabel ? <div className="me-auto">{win.unsavedLabel}</div> : null}
        <GhostButton onClick={win.requestClose}>{t("common.cancel")}</GhostButton>
        <PrimaryButton disabled={busy || (!draft.name.trim() && !draft.phone.trim())} onClick={() => void save()}>
          {busy ? t("crm.saving") : t("crm.addLead")}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

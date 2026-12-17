"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarCheck2, CalendarPlus, CalendarX2, CircleDot, MessageCircle, Phone, PhoneCall, StickyNote, Trash2, UserPlus, UserRoundCheck } from "lucide-react";
import { ConvertDoneNotice, LeadConvertWizard } from "@/components/crm/lead-convert-wizard";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { callOutcomeKey, LeadSourceBadge, LeadStatusBadge, leadSourceKey, leadStatusKey } from "@/components/crm/lead-badges";
import { useI18n } from "@/components/providers/i18n-provider";
import { Spinner } from "@/components/ui/spinner";
import type { MessageKey } from "@/lib/i18n/types";
import { dateTimeLabel } from "@/lib/admin/relative-time";
import {
  addNoteRequest,
  deleteLeadRequest,
  fetchLeadDetail,
  updateLeadRequest,
  type ConvertResult,
} from "@/lib/crm/client";
import { needsNextStep } from "@/lib/crm/lead-actions";
import { isClosedStatus, normalizePhone, whatsappNumber } from "@/lib/crm/lead-rules";
import type { Employee } from "@/types/employee";
import { LEAD_SOURCES, LEAD_STATUSES, type Lead, type LeadAction, type LeadActivity, type LeadLists } from "@/types/lead";
import { LeadListSelect, listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { ActionCard, useActionWindows } from "@/components/crm/lead-next-step";
import { useWindowDraft } from "@/components/ui/use-window-draft";
import { confirmDelete } from "@/components/ui/confirm-delete";

export function LeadDetailModal({
  businessId,
  leadId,
  employees,
  canManage,
  myEmployeeId = null,
  onClose,
  onChanged,
  onLogCall,
  autoConvert = false,
}: {
  /** Opens "הפיכה ללקוח" as soon as the lead is loaded (after a positive "done" in the agenda). */
  autoConvert?: boolean;
  businessId: string;
  leadId: string;
  employees: Employee[];
  canManage: boolean;
  myEmployeeId?: string | null;
  onClose: () => void;
  onChanged: () => void;
  /** Opens the call log; with an action id the call closes that planned call. */
  onLogCall: (lead: Lead, actionId?: string | null) => void;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const [lead, setLead] = useState<Lead | null>(null);
  const [activity, setActivity] = useState<LeadActivity[]>([]);
  const [actions, setActions] = useState<LeadAction[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  /** The lead as loaded — unsaved changes (and the browser draft) compare against it. */
  const [loaded, setLoaded] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [converting, setConverting] = useState(false);
  const [offer, setOffer] = useState(false);
  const [converted, setConverted] = useState<Extract<ConvertResult, { ok: true }> | null>(null);
  const [autoOpened, setAutoOpened] = useState(false);

  const load = useCallback(async () => {
    const result = await fetchLeadDetail(businessId, leadId);
    if (!result.ok) {
      setError(result.error === "NOT_FOUND" ? t("crm.notFound") : t("crm.loadFailed"));
      return;
    }
    setLead(result.lead);
    setActivity(result.activity);
    setActions(result.actions);
    setNow(new Date());
    const fields = {
      name: result.lead.name,
      phone: result.lead.phone,
      email: result.lead.email,
      interest: result.lead.interest,
      notes: result.lead.notes,
      source: result.lead.source,
      status: result.lead.status,
      assignedEmployeeId: result.lead.assignedEmployeeId ?? "",
      categoryId: result.lead.categoryId ?? "",
      industryId: result.lead.industryId ?? "",
      lostReason: result.lead.lostReason,
      lostReasonId: result.lead.lostReasonId ?? "",
      estimatedValue: result.lead.estimatedValue === null ? "" : String(result.lead.estimatedValue),
    };
    setDraft(fields);
    setLoaded(fields);
  }, [businessId, leadId, t]);

  const win = useWindowDraft<Record<string, string>>({
    form: "lead",
    recordId: leadId,
    enabled: Boolean(lead),
    value: { ...draft, note },
    baseline: { ...loaded, note: "" },
    onRestore: ({ note: restoredNote, ...fields }) => {
      setDraft(fields);
      setNote(restoredNote ?? "");
    },
    onClose,
  });

  useEffect(() => {
    void load();
  }, [load]);

  const employeeName = (id: string | null) => employees.find((item) => item.id === id)?.displayName ?? "";

  async function save() {
    if (!lead) return;
    setBusy(true);
    setError("");
    const patch: Record<string, unknown> = {
      name: draft.name,
      phone: draft.phone,
      email: draft.email,
      interest: draft.interest,
      notes: draft.notes,
      source: draft.source,
      status: draft.status,
      lostReason: draft.lostReason,
      lostReasonId: draft.lostReasonId || null,
      estimatedValue: draft.estimatedValue?.trim() ? draft.estimatedValue : null,
      categoryId: draft.categoryId || null,
      industryId: draft.industryId || null,
    };
    if (canManage) patch.assignedEmployeeId = draft.assignedEmployeeId || null;
    const result = await updateLeadRequest(businessId, lead.id, patch);
    setBusy(false);
    if (!result.ok) {
      setError(t("crm.saveFailed"));
      return;
    }
    onChanged();
    // Closed as won and not linked to a client yet: offer "הפיכה ללקוח".
    if (draft.status === "WON" && lead.status !== "WON" && !lead.clientId && canManage) setOffer(true);
    await load();
  }

  async function saveNote() {
    if (!lead || !note.trim()) return;
    setBusy(true);
    const result = await addNoteRequest(businessId, lead.id, note);
    setBusy(false);
    if (result.ok) {
      setNote("");
      await load();
    }
  }

  async function remove() {
    if (!lead || !(await confirmDelete(lead.name || lead.phone))) return;
    setBusy(true);
    const result = await deleteLeadRequest(businessId, lead.id);
    setBusy(false);
    if (result.ok) {
      onChanged();
      onClose();
    } else {
      setError(t("crm.saveFailed"));
    }
  }

  const set = (key: string, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const steps = useActionWindows({
    businessId,
    employees,
    canAssign: canManage,
    myEmployeeId,
    onChanged: () => {
      onChanged();
      void load();
    },
    onPositive: canManage ? () => setConverting(true) : undefined,
  });

  useEffect(() => {
    if (!autoConvert || autoOpened || !lead) return;
    setAutoOpened(true);
    if (!lead.clientId && canManage) setConverting(true);
  }, [autoConvert, autoOpened, canManage, lead]);
  const planned = actions
    .filter((item) => item.status === "PLANNED")
    .sort((left, right) => (left.at?.getTime() ?? 0) - (right.at?.getTime() ?? 0));
  const leadOpen = lead ? !isClosedStatus(lead.status) : false;

  return (
    <>
    <Modal title={lead?.name || lead?.phone || t("crm.lead")} onClose={win.requestClose}>
      {!lead ? (
        error ? <p className="py-10 text-center text-sm text-red-600">{error}</p> : <Spinner label={t("common.loading")} />
      ) : (
        <div className="space-y-6">
          {win.notice}
          <div className="flex flex-wrap items-center gap-2">
            <LeadStatusBadge status={lead.status} />
            <LeadSourceBadge source={lead.source} platform={lead.metaPlatform} />
            {lead.campaignName ? <span className="text-xs text-slate-500">{lead.campaignName}</span> : null}
            {lead.formName ? <span className="text-xs text-slate-400">· {lead.formName}</span> : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {lead.phone ? (
              <>
                <a
                  href={`tel:${normalizePhone(lead.phone)}`}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Phone className="h-4 w-4" />
                  {t("crm.callNow")}
                </a>
                <a
                  href={`https://wa.me/${whatsappNumber(lead.phone)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-600" />
                  WhatsApp
                </a>
              </>
            ) : null}
            <PrimaryButton onClick={() => onLogCall(lead)}>
              <PhoneCall className="h-4 w-4" />
              {t("crm.logCall")}
            </PrimaryButton>
            {canManage && !lead.clientId ? (
              <button
                type="button"
                onClick={() => setConverting(true)}
                data-testid="lead-convert"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <UserRoundCheck className="h-4 w-4" />
                {t("leadConvert.button")}
              </button>
            ) : null}
          </div>

          {lead.clientId ? (
            <Link
              href={`/clients/${lead.clientId}`}
              data-testid="lead-client-link"
              className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 hover:bg-emerald-100"
            >
              <span className="flex items-center gap-2"><UserRoundCheck className="h-4 w-4" /> {t("leadConvert.converted")}{lead.convertedAt ? ` · ${dateTimeLabel(lead.convertedAt)}` : ""}</span>
              <span className="font-semibold underline">{t("leadConvert.openClient")}</span>
            </Link>
          ) : null}

          <section data-testid="lead-next-step" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{t("leadAction.nextStep")}</h3>
              {leadOpen ? (
                <button
                  type="button"
                  onClick={() => steps.plan(lead)}
                  data-testid="plan-next-step"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--brand-gold)]/50 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  <CalendarPlus className="h-4 w-4 text-[var(--brand-gold-deep)]" />
                  {t("leadAction.planStep")}
                </button>
              ) : null}
            </div>
            {planned.map((item) => (
              <ActionCard
                key={item.id}
                action={item}
                employees={employees}
                now={now}
                onDone={() => steps.markDone(lead, item)}
                onEdit={() => steps.edit(lead, item)}
                onCancel={() => void steps.cancel(lead, item)}
                onLogCall={item.kind === "CALL" ? () => onLogCall(lead, item.id) : undefined}
              />
            ))}
            {leadOpen && !planned.length && needsNextStep(lead) ? (
              <p data-testid="lead-no-next-step" className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {t("leadAction.noNextStepHint")}
              </p>
            ) : null}
            {steps.error ? <p className="text-sm text-red-600">{steps.error}</p> : null}
          </section>

          {lead.extraFields.length ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="mb-2 text-xs font-semibold text-slate-500">{t("crm.formAnswers")}</p>
              <dl className="grid gap-2 sm:grid-cols-2">
                {lead.extraFields.map((field) => (
                  <div key={field.name}>
                    <dt className="text-xs text-slate-500">{field.name.replace(/_/g, " ")}</dt>
                    <dd className="text-sm text-slate-800">{field.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("common.name")}>
              <input className={inputClass} value={draft.name ?? ""} onChange={(event) => set("name", event.target.value)} />
            </Field>
            <Field label={t("common.phone")}>
              <input className={inputClass} dir="ltr" value={draft.phone ?? ""} onChange={(event) => set("phone", event.target.value)} />
            </Field>
            <Field label={t("common.email")}>
              <input className={inputClass} dir="ltr" value={draft.email ?? ""} onChange={(event) => set("email", event.target.value)} />
            </Field>
            <Field label={t("crm.interest")}>
              <input className={inputClass} value={draft.interest ?? ""} onChange={(event) => set("interest", event.target.value)} />
            </Field>
            <Field label={t("common.status")}>
              <select className={inputClass} value={draft.status} onChange={(event) => set("status", event.target.value)}>
                {LEAD_STATUSES.map((item) => <option key={item} value={item}>{t(leadStatusKey(item))}</option>)}
              </select>
            </Field>
            <Field label={t("crm.source")}>
              <select className={inputClass} value={draft.source} onChange={(event) => set("source", event.target.value)}>
                {LEAD_SOURCES.map((item) => <option key={item} value={item}>{t(leadSourceKey(item))}</option>)}
              </select>
            </Field>
            <Field label={t("crm.assignee")}>
              <select
                className={inputClass}
                disabled={!canManage}
                value={draft.assignedEmployeeId ?? ""}
                onChange={(event) => set("assignedEmployeeId", event.target.value)}
              >
                <option value="">{t("common.unassigned")}</option>
                {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
              </select>
            </Field>
            <Field label={t("leadList.category")}>
              <LeadListSelect list="categories" value={draft.categoryId ?? ""} onChange={(next) => set("categoryId", next)} testId="lead-category" />
            </Field>
            <Field label={t("leadList.industry")}>
              <LeadListSelect list="industries" value={draft.industryId ?? ""} onChange={(next) => set("industryId", next)} testId="lead-industry" />
            </Field>
            <Field label={t("leadConvert.estimatedValue")}>
              <input className={inputClass} dir="ltr" inputMode="decimal" value={draft.estimatedValue ?? ""} onChange={(event) => set("estimatedValue", event.target.value)} data-testid="lead-estimated-value" />
            </Field>
            {draft.status === "LOST" ? (
              <>
                <Field label={t("leadList.lostReason")}>
                  <LeadListSelect list="lostReasons" value={draft.lostReasonId ?? ""} onChange={(next) => set("lostReasonId", next)} testId="lead-lost-reason" />
                </Field>
                <Field label={t("crm.lostReason")}>
                  <input className={inputClass} value={draft.lostReason ?? ""} onChange={(event) => set("lostReason", event.target.value)} />
                </Field>
              </>
            ) : null}
            <div className="sm:col-span-2">
              <Field label={t("common.notes")}>
                <textarea className={`${inputClass} h-20 py-2`} value={draft.notes ?? ""} onChange={(event) => set("notes", event.target.value)} />
              </Field>
            </div>
          </div>

          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canManage ? (
              <button
                type="button"
                onClick={() => void remove()}
                disabled={busy}
                className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
                {t("common.delete")}
              </button>
            ) : <span />}
            {win.unsavedLabel}
            <PrimaryButton disabled={busy} onClick={() => void save()}>{busy ? t("crm.saving") : t("common.save")}</PrimaryButton>
          </div>

          <section>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">{t("crm.history")}</h3>
            <div className="mb-4 flex gap-2">
              <input
                className={inputClass}
                value={note}
                placeholder={t("crm.addNote")}
                onChange={(event) => setNote(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void saveNote();
                }}
              />
              <GhostButton disabled={busy || !note.trim()} onClick={() => void saveNote()}>{t("common.send")}</GhostButton>
            </div>
            <ol className="relative space-y-4 border-s border-slate-200 ps-5">
              {activity.map((item) => (
                <li key={item.id} className="relative">
                  <span className="absolute -start-[27px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500">
                    <ActivityIcon type={item.type} />
                  </span>
                  <p className="text-sm text-slate-800" data-testid="lead-history-item" data-type={item.type}>
                    {activityText(item, t, employeeName, lists)}
                  </p>
                  {item.note && item.type !== "ASSIGN" && item.type !== "CONVERTED" ? <p className="mt-0.5 whitespace-pre-line text-sm text-slate-600">{item.note}</p> : null}
                  <p className="mt-0.5 text-xs text-slate-400">
                    {item.byName ? `${item.byName} · ` : ""}{dateTimeLabel(item.createdAt)}
                  </p>
                </li>
              ))}
              {!activity.length ? <li className="text-sm text-slate-400">{t("crm.noHistory")}</li> : null}
            </ol>
          </section>
        </div>
      )}
    </Modal>
    {steps.windows}
    {offer && lead && !converting ? (
      <Modal title={t("leadConvert.offerTitle")} onClose={() => setOffer(false)}>
        <div className="space-y-4" data-testid="convert-offer">
          <p className="text-sm text-slate-700">{t("leadConvert.offerText")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <GhostButton onClick={() => setOffer(false)}>{t("leadConvert.later")}</GhostButton>
            <PrimaryButton testId="convert-offer-yes" onClick={() => { setOffer(false); setConverting(true); }}>
              <UserRoundCheck className="h-4 w-4" /> {t("leadConvert.button")}
            </PrimaryButton>
          </div>
        </div>
      </Modal>
    ) : null}
    {converting && lead ? (
      <LeadConvertWizard
        businessId={businessId}
        lead={lead}
        employees={employees}
        openSteps={planned.length}
        onClose={() => setConverting(false)}
        onDone={(result) => {
          setConverting(false);
          setConverted(result);
          onChanged();
          void load();
        }}
      />
    ) : null}
    {converted ? <ConvertDoneNotice result={converted} onClose={() => setConverted(null)} /> : null}
    </>
  );
}

function ActivityIcon({ type }: { type: LeadActivity["type"] }) {
  const className = "h-3 w-3";
  if (type === "CALL") return <PhoneCall className={className} />;
  if (type === "NOTE") return <StickyNote className={className} />;
  if (type === "ASSIGN") return <UserPlus className={className} />;
  if (type === "ACTION_PLANNED" || type === "ACTION_UPDATED") return <CalendarPlus className={className} />;
  if (type === "ACTION_DONE") return <CalendarCheck2 className={className} />;
  if (type === "ACTION_CANCELLED") return <CalendarX2 className={className} />;
  if (type === "CONVERTED") return <UserRoundCheck className={className} />;
  return <CircleDot className={className} />;
}

function activityText(
  item: LeadActivity,
  t: ReturnType<typeof useI18n>["t"],
  employeeName: (id: string | null) => string,
  lists: LeadLists,
) {
  if (item.type.startsWith("ACTION_")) {
    const label = listValueLabel(t, lists, "actionTypes", item.actionTypeId) || t("leadAction.step");
    const when = item.actionAt ? ` · ${dateTimeLabel(item.actionAt)}` : "";
    return `${t(`crm.activity.${item.type}` as MessageKey)}: ${label}${when}`;
  }
  if (item.type === "CALL" && item.outcome) return `${t("crm.activity.call")}: ${t(callOutcomeKey(item.outcome))}`;
  if (item.type === "STATUS" && item.status) return `${t("crm.activity.status")}: ${t(leadStatusKey(item.status))}`;
  if (item.type === "ASSIGN") return `${t("crm.activity.assign")}: ${employeeName(item.note || null) || t("common.unassigned")}`;
  if (item.type === "CREATED") return t("crm.activity.created");
  if (item.type === "CONVERTED") return `${t("crm.activity.CONVERTED")}: ${item.note}`;
  return t("crm.activity.note");
}

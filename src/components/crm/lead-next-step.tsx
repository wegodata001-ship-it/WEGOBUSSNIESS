"use client";

import { useState } from "react";
import {
  Building2,
  CalendarPlus,
  Check,
  CircleDot,
  FileText,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  Video,
  X,
} from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { LeadListSelect, listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { useI18n } from "@/components/providers/i18n-provider";
import { confirmDelete } from "@/components/ui/confirm-delete";
import { DateTimeField } from "@/components/ui/date-fields";
import { dateTimeLabel } from "@/lib/admin/relative-time";
import {
  changeActionRequest,
  createActionRequest,
  followUpPreset,
  fromLocalInputValue,
  toLocalInputValue,
  type NextStepPayload,
} from "@/lib/crm/client";
import { actionKindOf, actionState, isMeetingKind, mapsLink, wazeLink } from "@/lib/crm/lead-actions";
import { normalizePhone, whatsappNumber } from "@/lib/crm/lead-rules";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { Lead, LeadAction, LeadActionKind, LeadActionState } from "@/types/lead";

type Translate = ReturnType<typeof useI18n>["t"];

export const KIND_ICONS: Record<LeadActionKind, typeof Phone> = {
  CALL: Phone,
  MEETING_OFFICE: Building2,
  MEETING_SITE: MapPin,
  MEETING_ZOOM: Video,
  WHATSAPP: MessageCircle,
  QUOTE: FileText,
  OTHER: CircleDot,
};

/** Colour of an action by its kind (agenda cells, plan rows). */
export const KIND_TONE: Record<LeadActionKind, string> = {
  CALL: "bg-amber-50 text-amber-700",
  MEETING_OFFICE: "bg-sky-50 text-sky-700",
  MEETING_SITE: "bg-emerald-50 text-emerald-700",
  MEETING_ZOOM: "bg-violet-50 text-violet-700",
  WHATSAPP: "bg-emerald-50 text-emerald-700",
  QUOTE: "bg-slate-100 text-slate-700",
  OTHER: "bg-slate-100 text-slate-700",
};

const STATE_TONE: Record<LeadActionState, string> = {
  PLANNED: "bg-violet-50 text-violet-700",
  DONE: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-500",
  MISSED: "bg-red-50 text-red-700",
};

export function ActionStateBadge({ state }: { state: LeadActionState }) {
  const { t } = useI18n();
  return (
    <span data-testid="action-state" data-state={state} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATE_TONE[state]}`}>
      {t(`leadAction.state.${state}` as MessageKey)}
    </span>
  );
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

export type NextStepDraft = {
  typeId: string;
  at: string;
  durationMinutes: number;
  assigneeEmployeeId: string;
  location: string;
  note: string;
};

export function emptyNextStep(lead: Pick<Lead, "assignedEmployeeId">, myEmployeeId: string | null, typeId = "CALL"): NextStepDraft {
  return {
    typeId,
    at: toLocalInputValue(followUpPreset("tomorrow")),
    durationMinutes: 60,
    assigneeEmployeeId: lead.assignedEmployeeId ?? myEmployeeId ?? "",
    location: "",
    note: "",
  };
}

export function draftFromAction(action: LeadAction): NextStepDraft {
  return {
    typeId: action.typeId,
    at: toLocalInputValue(action.at),
    durationMinutes: action.durationMinutes || 60,
    assigneeEmployeeId: action.assigneeEmployeeId ?? "",
    location: action.location,
    note: action.note,
  };
}

export function nextStepPayload(draft: NextStepDraft): NextStepPayload | null {
  const at = fromLocalInputValue(draft.at);
  if (!at || !draft.typeId) return null;
  return {
    typeId: draft.typeId,
    at: at.toISOString(),
    durationMinutes: draft.durationMinutes,
    assigneeEmployeeId: draft.assigneeEmployeeId || null,
    location: draft.location,
    note: draft.note,
  };
}

export function actionErrorText(t: Translate, error: string) {
  if (error === "FORBIDDEN") return t("empty.noAccess");
  if (error === "ACTION_WHEN") return t("leadAction.error.when");
  if (error === "ACTION_TYPE") return t("leadAction.error.type");
  if (error === "KIND_CHANGE") return t("leadAction.error.kindChange");
  if (error === "LEAD_CLOSED") return t("leadAction.error.closed");
  return t("crm.saveFailed");
}

/** The "next step" fields: type, date + time, length (meetings), owner, place, note. */
export function NextStepFields({
  draft,
  onChange,
  employees,
  canAssign,
  testId = "next-step",
}: {
  draft: NextStepDraft;
  onChange: (next: NextStepDraft) => void;
  employees: Employee[];
  canAssign: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const kind = actionKindOf(lists, draft.typeId);
  const meeting = isMeetingKind(kind);
  const set = <K extends keyof NextStepDraft>(key: K, value: NextStepDraft[K]) => onChange({ ...draft, [key]: value });

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid={testId}>
      <Field label={t("leadAction.type")}>
        <LeadListSelect list="actionTypes" allowEmpty={false} value={draft.typeId} onChange={(value) => set("typeId", value)} testId={`${testId}-type`} />
      </Field>
      <Field label={t("leadAction.when")}>
        <div className="space-y-2">
          <DateTimeField value={draft.at} onChange={(value) => set("at", value)} />
          <div className="flex flex-wrap gap-1.5">
            {(["hour", "tomorrow", "twoDays", "week"] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => set("at", toLocalInputValue(followUpPreset(preset)))}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200"
              >
                {t(`crm.preset.${preset}` as MessageKey)}
              </button>
            ))}
          </div>
        </div>
      </Field>
      {meeting ? (
        <Field label={t("leadAction.duration")}>
          <select className={inputClass} value={draft.durationMinutes} onChange={(event) => set("durationMinutes", Number(event.target.value))} data-testid={`${testId}-duration`}>
            {DURATIONS.map((minutes) => <option key={minutes} value={minutes}>{t("leadAction.minutes", { count: String(minutes) })}</option>)}
          </select>
        </Field>
      ) : null}
      <Field label={t("leadAction.assignee")}>
        <select
          className={inputClass}
          disabled={!canAssign}
          value={draft.assigneeEmployeeId}
          onChange={(event) => set("assigneeEmployeeId", event.target.value)}
          data-testid={`${testId}-assignee`}
        >
          <option value="">{t("common.unassigned")}</option>
          {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
        </select>
      </Field>
      {kind === "MEETING_SITE" || kind === "MEETING_ZOOM" ? (
        <div className="sm:col-span-2">
          <Field label={kind === "MEETING_SITE" ? t("leadAction.address") : t("leadAction.zoomLink")}>
            <input
              className={inputClass}
              dir={kind === "MEETING_ZOOM" ? "ltr" : undefined}
              value={draft.location}
              onChange={(event) => set("location", event.target.value)}
              data-testid={`${testId}-location`}
            />
          </Field>
          {kind === "MEETING_SITE" && draft.location.trim() ? <NavLinks address={draft.location} /> : null}
        </div>
      ) : null}
      <div className="sm:col-span-2">
        <Field label={t("common.note")}>
          <textarea className={`${inputClass} h-16 py-2`} value={draft.note} onChange={(event) => set("note", event.target.value)} />
        </Field>
      </div>
    </div>
  );
}

export function NavLinks({ address }: { address: string }) {
  const { t } = useI18n();
  const link = "inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50";
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      <a href={wazeLink(address)} target="_blank" rel="noreferrer" className={link} data-testid="nav-waze">
        <MapPin className="h-3.5 w-3.5 text-sky-600" /> Waze
      </a>
      <a href={mapsLink(address)} target="_blank" rel="noreferrer" className={link} data-testid="nav-maps">
        <MapPin className="h-3.5 w-3.5 text-emerald-600" /> {t("leadAction.maps")}
      </a>
    </div>
  );
}

/** One action: what, when, who, where — and done / change / cancel while it is open. */
export function ActionCard({
  action,
  lead,
  employees,
  now,
  onDone,
  onEdit,
  onCancel,
  onLogCall,
  onOpenLead,
  showLead = false,
}: {
  action: LeadAction;
  lead?: Pick<Lead, "id" | "name" | "phone"> | null;
  employees: Employee[];
  now: Date;
  onDone?: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
  onLogCall?: () => void;
  /** Shows an "open the lead" link in the card header (agenda). */
  onOpenLead?: () => void;
  showLead?: boolean;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const state = actionState(action, now);
  const Icon = KIND_ICONS[action.kind] ?? CircleDot;
  const typeLabel = listValueLabel(t, lists, "actionTypes", action.typeId) || t(`leadAction.type.${action.kind}` as MessageKey);
  const owner = employees.find((item) => item.id === action.assigneeEmployeeId)?.displayName ?? "";
  const open = action.status === "PLANNED";
  const iconButton = "inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium";

  return (
    <article
      data-testid="lead-action"
      data-state={state}
      data-kind={action.kind}
      className={`rounded-2xl border px-3 py-2.5 ${state === "MISSED" ? "border-red-200 bg-red-50/80" : "border-[var(--line)] bg-white"}`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${state === "MISSED" ? "bg-red-100 text-red-600" : "brand-gold-bg"}`}>
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {showLead && lead ? <span className="font-semibold text-slate-900">{lead.name || lead.phone || t("crm.noName")}</span> : null}
            <span className={showLead ? "text-sm text-slate-600" : "font-semibold text-slate-900"}>{typeLabel}</span>
            <ActionStateBadge state={state} />
            {action.legacy ? <span className="text-[11px] text-slate-400">{t("leadAction.fromOldFollowUp")}</span> : null}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <bdi className="tabular-nums">{dateTimeLabel(action.at)}</bdi>
            {action.durationMinutes && isMeetingKind(action.kind) ? <span>· {t("leadAction.minutes", { count: String(action.durationMinutes) })}</span> : null}
            {owner ? <span>· {owner}</span> : null}
            {showLead && lead?.phone ? <bdi dir="ltr">· {lead.phone}</bdi> : null}
          </p>
          {action.location ? (
            action.kind === "MEETING_SITE" ? (
              <div>
                <p className="mt-1 text-xs text-slate-600">{action.location}</p>
                <NavLinks address={action.location} />
              </div>
            ) : action.kind === "MEETING_ZOOM" && /^https?:\/\//.test(action.location) ? (
              <a href={action.location} target="_blank" rel="noreferrer" dir="ltr" className="mt-1 block truncate text-xs text-[var(--brand-primary)] underline">{action.location}</a>
            ) : (
              <p className="mt-1 text-xs text-slate-600">{action.location}</p>
            )
          ) : null}
          {action.note ? <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{action.note}</p> : null}
          {action.doneNote ? <p className="mt-1 whitespace-pre-line text-xs text-emerald-700">{action.doneNote}</p> : null}
        </div>
        {onOpenLead ? (
          <button
            type="button"
            onClick={onOpenLead}
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-amber-50"
          >
            {t("leadAction.openLead")}
          </button>
        ) : null}
      </div>
      {open && (onDone || onEdit || onCancel || lead) ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 ps-12">
          {showLead && lead?.phone ? (
            <>
              <a href={`tel:${normalizePhone(lead.phone)}`} className={`${iconButton} bg-emerald-600 text-white hover:bg-emerald-700`} aria-label={t("crm.callNow")} data-testid="agenda-dial">
                <Phone className="h-4 w-4" />
              </a>
              <a href={`https://wa.me/${whatsappNumber(lead.phone)}`} target="_blank" rel="noreferrer" className={`${iconButton} border border-slate-200 bg-white text-emerald-600 hover:bg-slate-50`} aria-label="WhatsApp">
                <MessageCircle className="h-4 w-4" />
              </a>
            </>
          ) : null}
          {onLogCall ? (
            <button type="button" onClick={onLogCall} className={`${iconButton} border border-[var(--brand-gold)]/50 bg-white text-slate-800 hover:bg-slate-50`} data-testid="action-log-call">
              <PhoneCall className="h-4 w-4 text-[var(--brand-gold-deep)]" />
              {t("crm.logCall")}
            </button>
          ) : null}
          {onDone ? (
            <button type="button" onClick={onDone} className={`${iconButton} bg-[var(--brand-primary)] text-white hover:brightness-110`} data-testid="action-done">
              <Check className="h-4 w-4" />
              {t("leadAction.markDone")}
            </button>
          ) : null}
          {onEdit ? (
            <button type="button" onClick={onEdit} className={`${iconButton} text-slate-600 hover:bg-slate-100`} data-testid="action-edit">
              <Pencil className="h-4 w-4" />
              {t("common.edit")}
            </button>
          ) : null}
          {onCancel ? (
            <button type="button" onClick={onCancel} className={`${iconButton} text-red-600 hover:bg-red-50`} data-testid="action-cancel">
              <X className="h-4 w-4" />
              {t("leadAction.cancel")}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/**
 * "Done" → "What is the next step?". Saving plans it in the same call; "no follow-up" leaves
 * the lead open without a next step (it is then flagged in the list).
 */
export function ActionDoneModal({
  businessId,
  lead,
  action,
  employees,
  canAssign,
  myEmployeeId,
  onClose,
  onSaved,
  onPositive,
}: {
  businessId: string;
  lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">;
  action: LeadAction;
  employees: Employee[];
  canAssign: boolean;
  myEmployeeId: string | null;
  onClose: () => void;
  onSaved: () => void;
  /** Shown for a meeting / call: "positive result" → offer "הפיכה ללקוח" after saving. */
  onPositive?: () => void;
}) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const [positive, setPositive] = useState(false);
  const canBePositive = Boolean(onPositive) && (isMeetingKind(action.kind) || action.kind === "CALL");
  const [draft, setDraft] = useState<NextStepDraft>(() => emptyNextStep(lead, myEmployeeId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(withNext: boolean) {
    const next = withNext ? nextStepPayload(draft) : null;
    if (withNext && !next) {
      setError(t("leadAction.error.when"));
      return;
    }
    setBusy(true);
    setError("");
    const result = await changeActionRequest(businessId, lead.id, action.id, { op: "done", note, next });
    setBusy(false);
    if (!result.ok) {
      setError(actionErrorText(t, result.error));
      return;
    }
    onSaved();
    if (positive && canBePositive) onPositive?.();
  }

  return (
    <Modal title={`${t("leadAction.markDone")} · ${lead.name || lead.phone}`} onClose={onClose}>
      <div className="space-y-5" data-testid="action-done-modal">
        <Field label={t("leadAction.whatWasDone")}>
          <textarea className={`${inputClass} h-16 py-2`} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {canBePositive ? (
          <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            <input type="checkbox" checked={positive} onChange={(event) => setPositive(event.target.checked)} data-testid="done-positive" />
            {t("leadConvert.positive")}
          </label>
        ) : null}
        <section className="rounded-2xl border border-[var(--brand-gold)]/40 bg-[rgb(var(--brand-primary-rgb)/0.04)] p-3">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarPlus className="h-4 w-4 text-[var(--brand-gold-deep)]" />
            {t("leadAction.whatsNext")}
          </h3>
          <NextStepFields draft={draft} onChange={setDraft} employees={employees} canAssign={canAssign} testId="done-next" />
        </section>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <GhostButton onClick={onClose}>{t("common.cancel")}</GhostButton>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(false)}
            data-testid="done-no-next"
            className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {t("leadAction.noFollowUp")}
          </button>
          <PrimaryButton disabled={busy} onClick={() => void save(true)}>
            {busy ? t("crm.saving") : t("leadAction.saveWithNext")}
          </PrimaryButton>
        </div>
      </div>
    </Modal>
  );
}

/** Plan a new step, or change a planned one. */
export function ActionFormModal({
  businessId,
  lead,
  action,
  employees,
  canAssign,
  myEmployeeId,
  onClose,
  onSaved,
}: {
  businessId: string;
  lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">;
  action: LeadAction | null;
  employees: Employee[];
  canAssign: boolean;
  myEmployeeId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<NextStepDraft>(() => (action ? draftFromAction(action) : emptyNextStep(lead, myEmployeeId)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const payload = nextStepPayload(draft);
    if (!payload) {
      setError(t("leadAction.error.when"));
      return;
    }
    setBusy(true);
    setError("");
    const result = action
      ? await changeActionRequest(businessId, lead.id, action.id, { op: "update", action: payload })
      : await createActionRequest(businessId, lead.id, payload);
    setBusy(false);
    if (!result.ok) {
      setError(actionErrorText(t, result.error));
      return;
    }
    onSaved();
  }

  return (
    <Modal title={`${action ? t("leadAction.editStep") : t("leadAction.planStep")} · ${lead.name || lead.phone}`} onClose={onClose}>
      <div className="space-y-4" data-testid="action-form-modal">
        <NextStepFields draft={draft} onChange={setDraft} employees={employees} canAssign={canAssign} testId="action-form" />
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <GhostButton onClick={onClose}>{t("common.cancel")}</GhostButton>
          <PrimaryButton disabled={busy} onClick={() => void save()}>{busy ? t("crm.saving") : t("common.save")}</PrimaryButton>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Shared state for opening the done / plan / edit windows and cancelling, used by the lead
 * window, the agenda and "my work".
 */
export function useActionWindows(input: {
  businessId: string | null;
  employees: Employee[];
  canAssign: boolean;
  myEmployeeId: string | null;
  onChanged: () => void;
  /** After "done" with a positive result on a meeting / call (the lead id is passed). */
  onPositive?: (leadId: string) => void;
}) {
  const { t } = useI18n();
  const [doneFor, setDoneFor] = useState<{ lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">; action: LeadAction } | null>(null);
  const [formFor, setFormFor] = useState<{ lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">; action: LeadAction | null } | null>(null);
  const [error, setError] = useState("");

  async function cancel(lead: Pick<Lead, "id">, action: LeadAction) {
    if (!input.businessId) return;
    if (!(await confirmDelete("", { message: t("leadAction.cancelConfirm"), confirmLabel: t("leadAction.cancel") }))) return;
    const result = await changeActionRequest(input.businessId, lead.id, action.id, { op: "cancel" });
    if (!result.ok) {
      setError(actionErrorText(t, result.error));
      return;
    }
    setError("");
    input.onChanged();
  }

  const windows = input.businessId ? (
    <>
      {doneFor ? (
        <ActionDoneModal
          businessId={input.businessId}
          lead={doneFor.lead}
          action={doneFor.action}
          employees={input.employees}
          canAssign={input.canAssign}
          myEmployeeId={input.myEmployeeId}
          onClose={() => setDoneFor(null)}
          onSaved={() => { setDoneFor(null); input.onChanged(); }}
          onPositive={input.onPositive ? () => input.onPositive?.(doneFor.lead.id) : undefined}
        />
      ) : null}
      {formFor ? (
        <ActionFormModal
          businessId={input.businessId}
          lead={formFor.lead}
          action={formFor.action}
          employees={input.employees}
          canAssign={input.canAssign}
          myEmployeeId={input.myEmployeeId}
          onClose={() => setFormFor(null)}
          onSaved={() => { setFormFor(null); input.onChanged(); }}
        />
      ) : null}
    </>
  ) : null;

  return {
    windows,
    error,
    markDone: (lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">, action: LeadAction) => setDoneFor({ lead, action }),
    plan: (lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">) => setFormFor({ lead, action: null }),
    edit: (lead: Pick<Lead, "id" | "name" | "phone" | "assignedEmployeeId">, action: LeadAction) => setFormFor({ lead, action }),
    cancel,
  };
}

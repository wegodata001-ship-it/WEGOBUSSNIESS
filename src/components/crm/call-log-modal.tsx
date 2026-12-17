"use client";

import { useState } from "react";
import { Ban, Phone, PhoneMissed, PhoneOff, Voicemail } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { callOutcomeKey, leadStatusKey } from "@/components/crm/lead-badges";
import { useI18n } from "@/components/providers/i18n-provider";
import { logCallRequest } from "@/lib/crm/client";
import { isUnreached, retryDelayFor } from "@/lib/crm/lead-rules";
import { actionKindOf, isMeetingKind } from "@/lib/crm/lead-actions";
import type { Employee } from "@/types/employee";
import { type CallOutcome, type Lead, type LeadStatus } from "@/types/lead";
import { useWindowDraft } from "@/components/ui/use-window-draft";
import { useLeadLists } from "@/components/crm/lead-lists";
import { emptyNextStep, NextStepFields, nextStepPayload, type NextStepDraft } from "@/components/crm/lead-next-step";

/** auto = the automatic callback (not reached), plan = the step chosen here, none = no follow-up. */
type StepMode = "auto" | "plan" | "none";

const OUTCOME_ICONS = {
  ANSWERED: Phone,
  NO_ANSWER: PhoneMissed,
  BUSY: PhoneOff,
  VOICEMAIL: Voicemail,
  WRONG_NUMBER: Ban,
} as const;

const OUTCOMES: CallOutcome[] = ["ANSWERED", "NO_ANSWER", "BUSY", "VOICEMAIL", "WRONG_NUMBER"];
const AFTER_ANSWER_STATUSES: LeadStatus[] = ["FOLLOW_UP", "INTERESTED", "MEETING", "WON", "LOST"];

function delayLabel(ms: number, t: ReturnType<typeof useI18n>["t"]) {
  const hours = Math.round(ms / 3_600_000);
  if (hours < 24) return t("crm.inHours", { count: String(hours) });
  return t("crm.inDays", { count: String(Math.round(hours / 24)) });
}

export function CallLogModal({
  businessId,
  lead,
  actionId = null,
  employees = [],
  canAssign = false,
  myEmployeeId = null,
  onClose,
  onSaved,
}: {
  businessId: string;
  lead: Lead;
  /** The planned call this log is for (closed when the call is saved). */
  actionId?: string | null;
  employees?: Employee[];
  canAssign?: boolean;
  myEmployeeId?: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [status, setStatus] = useState<LeadStatus>(lead.status === "NEW" || lead.status === "NO_ANSWER" ? "FOLLOW_UP" : lead.status);
  const [stepMode, setStepMode] = useState<StepMode>("plan");
  const [step, setStep] = useState<NextStepDraft>(() => emptyNextStep(lead, myEmployeeId));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const win = useWindowDraft({
    form: "callLog",
    recordId: lead.id,
    value: { outcome, status, stepMode, step, note },
    onRestore: (draft) => {
      setOutcome(draft.outcome);
      setStatus(draft.status);
      if (draft.stepMode) setStepMode(draft.stepMode);
      if (draft.step) setStep(draft.step);
      setNote(draft.note);
    },
    onClose,
  });

  const unreached = outcome ? isUnreached(outcome) : false;
  const autoDelay = retryDelayFor(lead.unreachedCount + 1);
  const closes = outcome === "WRONG_NUMBER" || (outcome === "ANSWERED" && (status === "WON" || status === "LOST"));
  const wantsStep = Boolean(outcome) && !closes;

  function pickOutcome(next: CallOutcome) {
    setOutcome(next);
    // Not reached → the automatic callback by default; reached → choose the next step.
    setStepMode(isUnreached(next) ? "auto" : "plan");
  }

  function pickStatus(next: LeadStatus) {
    setStatus(next);
    // "Meeting set" suggests a meeting as the next step.
    if (next === "MEETING" && !isMeetingKind(actionKindOf(lists, step.typeId))) setStep((current) => ({ ...current, typeId: "MEETING_OFFICE" }));
  }

  async function save() {
    if (!outcome) return;
    const nextStep = wantsStep && stepMode === "plan" ? nextStepPayload(step) : null;
    if (wantsStep && stepMode === "plan" && !nextStep) {
      setError(t("leadAction.error.when"));
      return;
    }
    setBusy(true);
    setError("");
    const result = await logCallRequest(businessId, lead.id, {
      outcome,
      note,
      nextStatus: outcome === "ANSWERED" ? status : null,
      actionId,
      nextStep,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error === "FORBIDDEN" ? t("empty.noAccess") : t("crm.saveFailed"));
      return;
    }
    win.markSaved();
    onSaved();
  }

  return (
    <Modal title={`${t("crm.logCall")} · ${lead.name || lead.phone}`} onClose={win.requestClose}>
      <div className="space-y-5">
        {win.notice}
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">{t("crm.howWasCall")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {OUTCOMES.map((item) => {
              const Icon = OUTCOME_ICONS[item];
              const active = outcome === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => pickOutcome(item)}
                  className={`flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-sm font-medium transition ${
                    active
                      ? item === "ANSWERED"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                        : item === "WRONG_NUMBER"
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {t(callOutcomeKey(item))}
                </button>
              );
            })}
          </div>
        </div>

        {outcome === "ANSWERED" ? (
          <Field label={t("crm.newStatus")}>
            <div className="flex flex-wrap gap-2">
              {AFTER_ANSWER_STATUSES.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => pickStatus(item)}
                  className={`rounded-xl border px-3 py-2 text-sm transition ${
                    status === item
                      ? "border-[var(--brand-gold)] bg-[rgb(var(--brand-primary-rgb)/0.08)] font-semibold text-[var(--brand-primary)]"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {t(leadStatusKey(item))}
                </button>
              ))}
            </div>
          </Field>
        ) : null}


        {wantsStep ? (
          <section data-testid="call-next-step" className="rounded-2xl border border-[var(--brand-gold)]/40 bg-[rgb(var(--brand-primary-rgb)/0.04)] p-3">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">{t("leadAction.nextStep")}</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {(unreached ? (["auto", "plan", "none"] as const) : (["plan", "none"] as const)).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`call-step-${mode}`}
                  onClick={() => setStepMode(mode)}
                  className={`rounded-xl border px-3 py-1.5 text-sm transition ${
                    stepMode === mode
                      ? "border-[var(--brand-gold)] bg-white font-semibold text-[var(--brand-primary)]"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {mode === "auto" ? t("leadAction.autoCallback") : mode === "plan" ? t("leadAction.planStep") : t("leadAction.noFollowUp")}
                </button>
              ))}
            </div>
            {stepMode === "auto" && unreached ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {t("crm.autoCallback", { when: delayLabel(autoDelay, t) })}
              </p>
            ) : null}
            {stepMode === "plan" ? (
              <NextStepFields draft={step} onChange={setStep} employees={employees} canAssign={canAssign} testId="call-step" />
            ) : null}
            {stepMode === "none" ? (
              <p className="text-sm text-amber-700">{t("leadAction.noNextStepHint")}</p>
            ) : null}
          </section>
        ) : null}

        <Field label={t("common.note")}>
          <textarea
            className={`${inputClass} h-24 py-2`}
            value={note}
            placeholder={t("crm.notePlaceholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {win.unsavedLabel ? <div className="me-auto">{win.unsavedLabel}</div> : null}
          <GhostButton onClick={win.requestClose}>{t("common.cancel")}</GhostButton>
          <PrimaryButton disabled={!outcome || busy} onClick={() => void save()}>
            {busy ? t("crm.saving") : t("crm.saveCall")}
          </PrimaryButton>
        </div>
      </div>
    </Modal>
  );
}

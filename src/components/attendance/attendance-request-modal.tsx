"use client";

import { useState } from "react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import type { MessageKey } from "@/lib/i18n/types";
import { createAttendanceRequestCall, type AttendanceRequestForm } from "@/lib/attendance/requests-client";
import { WORKPLACES, type AttendanceRequest, type Workplace } from "@/types/work-hours";

const ERROR_KEYS = new Set([
  "INVALID_DATE",
  "FUTURE_DATE",
  "INVALID_TIME",
  "END_BEFORE_START",
  "FUTURE_TIME",
  "INVALID_WORKPLACE",
  "REASON_REQUIRED",
  "OVERLAP",
  "OVERLAP_REQUEST",
  "NOT_PENDING",
  "NOTE_REQUIRED",
  "FORBIDDEN",
]);

/** Message for an error code from the requests API. */
export function requestErrorKey(error: string): MessageKey {
  return (ERROR_KEYS.has(error) ? `attReq.error.${error}` : "attReq.error.generic") as MessageKey;
}

/**
 * "Request to complete attendance": date, in, out, place and a reason. It is saved as pending;
 * the shift is added only when a manager approves it.
 */
export function AttendanceRequestModal({
  businessId,
  today,
  initial,
  onClose,
  onSent,
}: {
  businessId: string;
  today: string;
  initial?: Partial<AttendanceRequestForm>;
  onClose: () => void;
  onSent: (request: AttendanceRequest) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<AttendanceRequestForm>({
    date: initial?.date ?? today,
    startTime: initial?.startTime ?? "",
    endTime: initial?.endTime ?? "",
    workplace: initial?.workplace ?? "OFFICE",
    reason: initial?.reason ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const patch = (next: Partial<AttendanceRequestForm>) => setForm((current) => ({ ...current, ...next }));

  // Quick checks before sending (the server checks again, including overlaps).
  const localError = !form.date
    ? "INVALID_DATE"
    : !form.startTime || !form.endTime
      ? "INVALID_TIME"
      : form.endTime <= form.startTime
        ? "END_BEFORE_START"
        : !form.reason.trim()
          ? "REASON_REQUIRED"
          : "";

  async function send() {
    if (localError) {
      setError(localError);
      return;
    }
    setBusy(true);
    setError("");
    const result = await createAttendanceRequestCall(businessId, { ...form, reason: form.reason.trim() });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSent(result.request);
  }

  return (
    <Modal
      title={t("attReq.title")}
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{t("common.cancel")}</GhostButton>
          <PrimaryButton disabled={busy} onClick={() => void send()}>
            {busy ? t("work.saving") : t("attReq.send")}
          </PrimaryButton>
        </>
      }
    >
      <div className="grid gap-3" data-testid="attendance-request-form">
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">{t("attReq.hint")}</p>
        <Field label={`${t("attReq.date")} *`}>
          <DateField value={form.date} max={today} today={today} onChange={(next) => patch({ date: next })} aria-label={t("attReq.date")} />
        </Field>
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <Field label={`${t("attReq.in")} *`}>
            <input type="time" dir="ltr" className={`${inputClass} tabular-nums`} value={form.startTime} onChange={(event) => patch({ startTime: event.target.value })} />
          </Field>
          <Field label={`${t("attReq.out")} *`}>
            <input type="time" dir="ltr" className={`${inputClass} tabular-nums`} value={form.endTime} onChange={(event) => patch({ endTime: event.target.value })} />
          </Field>
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("attReq.place")} *</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("attReq.place")}>
            {WORKPLACES.map((place: Workplace) => (
              <button
                key={place}
                type="button"
                role="radio"
                aria-checked={form.workplace === place}
                onClick={() => patch({ workplace: place })}
                className={`inline-flex h-10 items-center rounded-full border px-4 text-sm font-medium transition ${
                  form.workplace === place
                    ? "border-transparent bg-[var(--brand-primary)] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {t(`attendance.workplace.${place}` as MessageKey)}
              </button>
            ))}
          </div>
        </div>
        <Field label={`${t("attReq.reason")} *`}>
          <textarea
            className={`${inputClass} h-auto min-h-20 py-2`}
            maxLength={500}
            value={form.reason}
            placeholder={t("attReq.reasonPlaceholder")}
            onChange={(event) => patch({ reason: event.target.value })}
          />
        </Field>
        {error ? <p className="text-sm font-medium text-red-600" role="alert">{t(requestErrorKey(error))}</p> : null}
      </div>
    </Modal>
  );
}

/** Small status pill for a request. */
export function RequestStatusPill({ status }: { status: AttendanceRequest["status"] }) {
  const { t } = useI18n();
  const tone = status === "APPROVED"
    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
    : status === "REJECTED"
      ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
      : "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300";
  return <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>{t(`attReq.status.${status}` as MessageKey)}</span>;
}

"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { requestErrorKey } from "@/components/attendance/attendance-request-modal";
import { useI18n } from "@/components/providers/i18n-provider";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { bulkDraftError, bulkDrafts, bulkPayload, type BulkDraft } from "@/lib/attendance/bulk-completion";
import type { TaskSlot } from "@/lib/attendance/task-days";
import { createAttendanceRequestsCall } from "@/lib/attendance/requests-client";
import type { MessageKey } from "@/lib/i18n/types";
import { WORKPLACES, type AttendanceRequest, type Workplace } from "@/types/work-hours";

type DayLike = { date: string; taskSlots: TaskSlot[]; entries: Array<{ startTime: string | null; endTime: string | null }> };

/**
 * "Complete attendance from tasks": every day in the range with work and no clock-in, with in/out
 * suggested from the day's tasks (and log rows). The employee edits, drops days and gives one reason;
 * "send" makes a separate completion request per day — a manager still approves each one.
 */
export function BulkCompletionModal({
  businessId,
  days,
  onClose,
  onSent,
}: {
  businessId: string;
  days: DayLike[];
  onClose: () => void;
  onSent: (requests: AttendanceRequest[]) => void;
}) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<BulkDraft[]>(() => bulkDrafts(days));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Per day after sending: "sent" or the server's error code. */
  const [outcome, setOutcome] = useState<Record<string, string>>({});
  const patch = (date: string, next: Partial<BulkDraft>) =>
    setDrafts((current) => current.map((draft) => (draft.date === date ? { ...draft, ...next } : draft)));
  const included = drafts.filter((draft) => draft.include).length;
  const allSent = drafts.length > 0 && drafts.every((draft) => outcome[draft.date] === "sent" || !draft.include);

  async function send() {
    const payload = bulkPayload(drafts, reason);
    if (!payload.ok) {
      setError(payload.error);
      return;
    }
    setBusy(true);
    setError("");
    const result = await createAttendanceRequestsCall(businessId, payload.days, payload.reason);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const next: Record<string, string> = { ...outcome };
    const sent: AttendanceRequest[] = [];
    for (const item of result.results) {
      next[item.date] = item.ok ? "sent" : item.error;
      if (item.ok) sent.push(item.request);
    }
    setOutcome(next);
    // Sent days are done; days that failed stay selected so they can be fixed and sent again.
    setDrafts((current) => current.map((draft) => (next[draft.date] === "sent" ? { ...draft, include: false } : draft)));
    if (sent.length) onSent(sent);
  }

  return (
    <Modal
      title={t("attReq.bulkTitle")}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <GhostButton onClick={onClose}>{allSent ? t("common.close") : t("common.cancel")}</GhostButton>
          {!allSent ? (
            <PrimaryButton disabled={busy || !included} onClick={() => void send()}>
              {busy ? t("work.saving") : t("attReq.bulkSend", { count: String(included) })}
            </PrimaryButton>
          ) : null}
        </div>
      }
    >
      <div className="grid gap-3" data-testid="bulk-completion">
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">{t("attReq.bulkHint")}</p>
        {!drafts.length ? <p className="py-6 text-center text-sm text-slate-500">{t("attReq.bulkEmpty")}</p> : null}
        <ul className="grid gap-2">
          {drafts.map((draft) => {
            const sent = outcome[draft.date] === "sent";
            const serverError = !sent ? outcome[draft.date] : "";
            const localError = draft.include ? bulkDraftError(draft) : null;
            return (
              <li
                key={draft.date}
                className={`rounded-2xl border p-3 ${draft.include ? "border-[var(--line)] bg-white" : "border-slate-200 bg-slate-50 opacity-80"}`}
                data-testid="bulk-day"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--brand-primary)]"
                      checked={draft.include}
                      disabled={sent}
                      onChange={(event) => patch(draft.date, { include: event.target.checked })}
                      aria-label={formatDateDisplay(draft.date)}
                    />
                    {formatDateDisplay(draft.date)}
                  </label>
                  {sent ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" /> {t("attReq.bulkSent")}
                    </span>
                  ) : null}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Field label={t("attReq.in")}>
                    <input type="time" dir="ltr" className={`${inputClass} tabular-nums`} value={draft.startTime} disabled={!draft.include || sent}
                      onChange={(event) => patch(draft.date, { startTime: event.target.value })} data-testid="bulk-start" />
                  </Field>
                  <Field label={t("attReq.out")}>
                    <input type="time" dir="ltr" className={`${inputClass} tabular-nums`} value={draft.endTime} disabled={!draft.include || sent}
                      onChange={(event) => patch(draft.date, { endTime: event.target.value })} data-testid="bulk-end" />
                  </Field>
                  <div className="col-span-2 sm:col-span-1">
                    <Field label={t("attReq.place")}>
                      <select className={inputClass} value={draft.workplace} disabled={!draft.include || sent}
                        onChange={(event) => patch(draft.date, { workplace: event.target.value as Workplace })} data-testid="bulk-place">
                        {WORKPLACES.map((place) => <option key={place} value={place}>{t(`attendance.workplace.${place}` as MessageKey)}</option>)}
                      </select>
                    </Field>
                  </div>
                </div>
                {draft.tasks.length || draft.loggedRows ? (
                  <ul className="mt-2 grid gap-0.5 text-xs text-slate-600">
                    {draft.tasks.map((task) => (
                      <li key={task.taskId} className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 tabular-nums text-slate-500" dir="ltr">{task.startTime}–{task.endTime}</span>
                        <span className="min-w-0 truncate">{task.title || t("attReq.bulkUntitled")}</span>
                      </li>
                    ))}
                    {draft.loggedRows ? <li className="text-slate-500">{t("attReq.bulkLogged", { count: String(draft.loggedRows) })}</li> : null}
                  </ul>
                ) : null}
                {localError ? <p className="mt-1 text-xs font-medium text-red-600">{t(requestErrorKey(localError))}</p> : null}
                {serverError ? <p className="mt-1 text-xs font-medium text-red-600" role="alert">{t(requestErrorKey(serverError))}</p> : null}
              </li>
            );
          })}
        </ul>
        {drafts.length && !allSent ? (
          <Field label={`${t("attReq.bulkReason")} *`}>
            <textarea
              className={`${inputClass} h-auto min-h-20 py-2`}
              maxLength={500}
              value={reason}
              placeholder={t("attReq.bulkReasonPlaceholder")}
              onChange={(event) => setReason(event.target.value)}
              data-testid="bulk-reason"
            />
          </Field>
        ) : null}
        {error ? <p className="text-sm font-medium text-red-600" role="alert">{t(error === "NO_DAYS" ? "attReq.bulkNoDays" : requestErrorKey(error))}</p> : null}
      </div>
    </Modal>
  );
}

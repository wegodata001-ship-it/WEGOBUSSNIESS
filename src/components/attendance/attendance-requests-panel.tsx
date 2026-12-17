"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckCheck, Inbox, X } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { WorkplaceBadge } from "@/components/admin/workplace-badge";
import { RequestStatusPill, requestErrorKey } from "@/components/attendance/attendance-request-modal";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { employeeName } from "@/lib/admin/catalog";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { approveAttendanceRequestsCall, fetchAttendanceRequests, reviewAttendanceRequestCall } from "@/lib/attendance/requests-client";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { rangeMinutes } from "@/lib/work-log/rules";
import type { Employee } from "@/types/employee";
import type { AttendanceRequest } from "@/types/work-hours";

/**
 * "Completion requests" (attendance page, managers): pending first. Approving adds the shift
 * (marked "completed manually"); rejecting needs a note for the employee.
 */
export function AttendanceRequestsPanel({
  businessId,
  employees,
  onApproved,
  onPendingCount,
}: {
  businessId: string;
  employees: Employee[];
  onApproved: () => void;
  onPendingCount?: (count: number) => void;
}) {
  const { t, locale } = useI18n();
  const [requests, setRequests] = useState<AttendanceRequest[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<AttendanceRequest | null>(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  /** "Approve selected": ids of pending requests ticked by the manager. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");
  /** Pending requests for days already counted "by the tasks" (before the attendance clock start). */
  const [countedFromTasks, setCountedFromTasks] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const result = await fetchAttendanceRequests(businessId, "all");
    if (!result.ok) {
      setLoadError(true);
      setRequests((current) => current ?? []);
      return;
    }
    setLoadError(false);
    setRequests(result.requests);
    setCountedFromTasks(new Set(result.countedFromTasks));
    onPendingCount?.(result.pendingCount);
  }, [businessId, onPendingCount]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => (requests ?? []).filter((item) => filter === "all" || item.status === "PENDING"),
    [filter, requests],
  );

  const pendingVisible = visible.filter((item) => item.status === "PENDING");
  const selectedPending = pendingVisible.filter((item) => selected.has(item.id));
  const allSelected = pendingVisible.length > 0 && selectedPending.length === pendingVisible.length;

  function toggle(id: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function approveSelected() {
    const ids = selectedPending.map((item) => item.id);
    if (!ids.length || bulkBusy) return;
    setBulkBusy(true);
    setBulkNotice("");
    const result = await approveAttendanceRequestsCall(businessId, ids);
    setBulkBusy(false);
    if (!result.ok) {
      setBulkNotice(t(requestErrorKey(result.error)));
      return;
    }
    const nextErrors: Record<string, string> = {};
    let approved = 0;
    for (const item of result.results) {
      if (item.ok) {
        approved += 1;
        applyResult(item.request);
      } else {
        nextErrors[item.requestId] = item.error;
      }
    }
    setErrors((current) => ({ ...current, ...nextErrors }));
    // Approved ones leave the selection; failed ones stay ticked with their reason shown.
    setSelected(new Set(Object.keys(nextErrors)));
    setBulkNotice(t("attReq.approvedCount", { count: String(approved) }));
    if (approved) onApproved();
  }

  function applyResult(updated: AttendanceRequest) {
    setRequests((current) => {
      const next = (current ?? []).map((item) => (item.id === updated.id ? updated : item));
      onPendingCount?.(next.filter((item) => item.status === "PENDING").length);
      return next;
    });
  }

  async function approve(request: AttendanceRequest) {
    setBusyId(request.id);
    setErrors((current) => ({ ...current, [request.id]: "" }));
    const result = await reviewAttendanceRequestCall(businessId, request.id, "approve", "");
    setBusyId(null);
    if (!result.ok) {
      setErrors((current) => ({ ...current, [request.id]: result.error }));
      if (result.error === "NOT_PENDING") void load();
      return;
    }
    applyResult(result.request);
    onApproved();
  }

  async function reject() {
    if (!rejecting) return;
    if (!note.trim()) {
      setNoteError("NOTE_REQUIRED");
      return;
    }
    setBusyId(rejecting.id);
    const result = await reviewAttendanceRequestCall(businessId, rejecting.id, "reject", note.trim());
    setBusyId(null);
    if (!result.ok) {
      setNoteError(result.error);
      return;
    }
    applyResult(result.request);
    setRejecting(null);
    setNote("");
    setNoteError("");
  }

  if (!requests) return <Spinner label={t("common.loading")} />;

  return (
    <div className="space-y-3" data-testid="attendance-requests">
      <div className="flex gap-1" role="tablist">
        {(["pending", "all"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium ${
              filter === key ? "border-transparent bg-[var(--brand-primary)] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t(key === "pending" ? "attReq.filterPending" : "attReq.filterAll")}
          </button>
        ))}
      </div>

      {pendingVisible.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line)] bg-white px-3 py-2" data-testid="attendance-requests-bulk">
          <label className="inline-flex min-h-9 items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--brand-primary)]"
              checked={allSelected}
              onChange={(event) => setSelected(event.target.checked ? new Set(pendingVisible.map((item) => item.id)) : new Set())}
            />
            {t("attReq.selectAll")}
          </label>
          <span className="ms-auto">
            <PrimaryButton disabled={!selectedPending.length || bulkBusy} onClick={() => void approveSelected()}>
              <CheckCheck className="h-4 w-4" /> {t("attReq.approveSelected", { count: String(selectedPending.length) })}
            </PrimaryButton>
          </span>
          {bulkNotice ? <p className="w-full text-xs font-medium text-slate-600" role="status">{bulkNotice}</p> : null}
        </div>
      ) : null}

      {loadError ? <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{t("attReq.loadFailed")}</p> : null}

      {visible.length ? (
        <ul className="grid gap-3">
          {visible.map((request) => {
            const minutes = rangeMinutes(request.startTime, request.endTime) ?? 0;
            const error = errors[request.id];
            return (
              <li key={request.id} className="rounded-2xl border border-[var(--line)] bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    {request.status === "PENDING" ? (
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                        checked={selected.has(request.id)}
                        onChange={(event) => toggle(request.id, event.target.checked)}
                        aria-label={t("attReq.selectRequest")}
                        data-testid="attendance-request-select"
                      />
                    ) : null}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{employeeName(employees, request.employeeId)}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                      <span>{formatDateDisplay(request.date)}</span>
                      <span className="tabular-nums" dir="ltr">{request.startTime}–{request.endTime}</span>
                      <span className="tabular-nums text-slate-500" dir="ltr">({formatHoursMinutes(minutes)})</span>
                      <WorkplaceBadge workplace={request.workplace} />
                    </p>
                  </div>
                  </div>
                  <RequestStatusPill status={request.status} />
                </div>
                {request.status === "PENDING" && countedFromTasks.has(request.id) ? (
                  <p className="mt-2 inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" data-testid="request-counted-from-tasks">
                    {t("attReq.countedFromTasks")}
                  </p>
                ) : null}
                <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">{request.reason}</p>
                {request.createdAt ? (
                  <p className="mt-1 text-xs text-slate-500">
                    {t("attReq.sentAt", { time: request.createdAt.toLocaleString(locale === "ar" ? "ar" : "he-IL", { dateStyle: "short", timeStyle: "short" }) })}
                  </p>
                ) : null}
                {request.reviewNote ? <p className="mt-1 text-xs text-slate-600">{t("attReq.reviewNote")}: {request.reviewNote}</p> : null}
                {error ? <p className="mt-2 text-sm font-medium text-red-600" role="alert">{t(requestErrorKey(error))}</p> : null}
                {request.status === "PENDING" ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PrimaryButton disabled={busyId === request.id} onClick={() => void approve(request)}>
                      <Check className="h-4 w-4" /> {t("attReq.approve")}
                    </PrimaryButton>
                    <GhostButton
                      disabled={busyId === request.id}
                      onClick={() => {
                        setRejecting(request);
                        setNote("");
                        setNoteError("");
                      }}
                    >
                      <X className="h-4 w-4" /> {t("attReq.reject")}
                    </GhostButton>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : <EmptyState icon={Inbox} title={t("attReq.empty")} />}

      {rejecting ? (
        <Modal
          title={t("attReq.rejectTitle")}
          onClose={() => setRejecting(null)}
          footer={
            <>
              <GhostButton onClick={() => setRejecting(null)}>{t("common.cancel")}</GhostButton>
              <PrimaryButton disabled={busyId === rejecting.id} onClick={() => void reject()}>{t("attReq.reject")}</PrimaryButton>
            </>
          }
        >
          <div className="grid gap-3">
            <p className="text-sm text-slate-600">
              {employeeName(employees, rejecting.employeeId)} · {formatDateDisplay(rejecting.date)} · <span dir="ltr">{rejecting.startTime}–{rejecting.endTime}</span>
            </p>
            <Field label={`${t("attReq.rejectNote")} *`}>
              <textarea className={`${inputClass} h-auto min-h-20 py-2`} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            {noteError ? <p className="text-sm font-medium text-red-600" role="alert">{t(requestErrorKey(noteError))}</p> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

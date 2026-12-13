"use client";

import { Clock3, LogIn, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { ClockInModal, type ClockInChoice } from "@/components/admin/clock-in-modal";
import { GhostButton, Modal, PrimaryButton } from "@/components/admin/ui";
import { WorkplaceBadge } from "@/components/admin/workplace-badge";
import { useI18n } from "@/components/providers/i18n-provider";
import { postAttendance } from "@/lib/admin/api";
import {
  formatDurationWords,
  formatLiveDuration,
  openAttendanceFor,
  sessionMinutes,
} from "@/lib/admin/attendance";
import type { WorkSession } from "@/types/work-hours";

export function AttendanceCard({
  businessId,
  employeeId,
  sessions,
  onChanged,
  compact = false,
}: {
  businessId: string;
  employeeId: string | null;
  sessions: WorkSession[];
  onChanged: () => Promise<void> | void;
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const wordsLocale = locale === "ar" ? "ar" : "he";
  const open = openAttendanceFor(sessions, employeeId);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open?.startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open?.startedAt]);

  async function clockIn(choice: ClockInChoice) {
    if (!employeeId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await postAttendance("clock-in", { businessId, ...choice });
      setChoosing(false);
      await onChanged();
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      setChoosing(false);
      setError(code === "ALREADY_OPEN" ? t("attendance.workingNow") : t("attendance.noEmployee"));
    } finally {
      setBusy(false);
    }
  }

  async function clockOut() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await postAttendance("clock-out", { businessId });
      setConfirm(false);
      await onChanged();
    } catch {
      setError(t("attendance.noEmployee"));
    } finally {
      setBusy(false);
    }
  }

  if (!employeeId) {
    return (
      <section className={`rounded-2xl border border-[#E2E8F0] bg-white ${compact ? "px-4 py-3" : "p-5"}`}>
        <h2 className="text-sm font-semibold text-[#0F172A]">{t("attendance.workDay")}</h2>
        <p className="mt-1 text-sm text-[#64748B]">{t("attendance.noEmployee")}</p>
      </section>
    );
  }

  if (compact) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#0F172A]">{t("attendance.workDay")}</h2>
          {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
          {open ? (
            <p className="mt-1 text-sm text-slate-600">
              {t("work.start")}: <span className="tabular-nums font-medium text-[#0F172A]">{open.startTime || "—"}</span>
              <span className="mx-2 text-slate-300">·</span>
              {t("work.duration")}: <span className="tabular-nums font-medium text-[#0F172A]">{formatLiveDuration(open.startedAt, now)}</span>
              {open.workplace ? <span className="ms-2 inline-block align-middle"><WorkplaceBadge workplace={open.workplace} clientName={open.workplaceClientName} /></span> : null}
            </p>
          ) : (
            <p className="mt-1 text-sm text-[#64748B]">{t("attendance.notStarted")}</p>
          )}
        </div>
        {open ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirm(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F172A] px-3 text-sm font-medium text-white disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t("attendance.clockOut")}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setChoosing(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-medium text-white disabled:opacity-60"
          >
            <LogIn className="h-3.5 w-3.5" />
            {t("attendance.clockIn")}
          </button>
        )}
        {choosing && !open ? (
          <ClockInModal businessId={businessId} busy={busy} onCancel={() => setChoosing(false)} onConfirm={clockIn} />
        ) : null}
        {confirm && open ? (
          <Modal title={t("attendance.confirmTitle")} onClose={() => setConfirm(false)}>
            <p className="text-sm text-slate-600">{t("attendance.confirmIn", { time: open.startTime || "—" })}</p>
            <p className="mt-2 text-sm text-slate-600">
              {t("attendance.confirmDuration", { time: formatDurationWords(sessionMinutes(open, now), wordsLocale) })}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton onClick={() => setConfirm(false)}>{t("attendance.cancel")}</GhostButton>
              <PrimaryButton disabled={busy} onClick={() => void clockOut()}>
                {t("attendance.clockOut")}
              </PrimaryButton>
            </div>
          </Modal>
        ) : null}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5">
      <h2 className="text-base font-semibold text-[#0F172A]">{t("attendance.workDay")}</h2>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}

      {open ? (
        <div className="mt-4">
          <p className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            {t("attendance.workingNow")}
          </p>
          {open.workplace ? (
            <div className="mt-2"><WorkplaceBadge workplace={open.workplace} clientName={open.workplaceClientName} /></div>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#F5F7FB] px-3 py-3">
              <p className="text-xs text-[#64748B]">{t("attendance.clockInAt")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">{open.startTime || "—"}</p>
            </div>
            <div className="rounded-xl bg-[#F5F7FB] px-3 py-3">
              <p className="text-xs text-[#64748B]">{t("attendance.worked")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">
                {formatLiveDuration(open.startedAt, now)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirm(true)}
            className="mt-4 inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] text-sm font-semibold text-white transition hover:bg-[#1E293B] disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            {t("attendance.clockOut")}
          </button>
        </div>
      ) : (
        <div className="mt-4">
          <p className="text-sm text-[#64748B]">{t("attendance.notStarted")}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => setChoosing(true)}
            className="mt-4 inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] text-sm font-semibold text-white transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            <Clock3 className="h-4 w-4" />
            {t("attendance.clockIn")}
          </button>
        </div>
      )}

      {choosing && !open ? (
        <ClockInModal businessId={businessId} busy={busy} onCancel={() => setChoosing(false)} onConfirm={clockIn} />
      ) : null}

      {confirm && open ? (
        <Modal title={t("attendance.confirmTitle")} onClose={() => setConfirm(false)}>
          <p className="text-sm text-slate-600">{t("attendance.confirmIn", { time: open.startTime || "—" })}</p>
          <p className="mt-2 text-sm text-slate-600">
            {t("attendance.confirmDuration", { time: formatDurationWords(sessionMinutes(open, now), wordsLocale) })}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <GhostButton onClick={() => setConfirm(false)}>{t("attendance.cancel")}</GhostButton>
            <PrimaryButton disabled={busy} onClick={() => void clockOut()}>
              {t("attendance.clockOut")}
            </PrimaryButton>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

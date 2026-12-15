"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { undoTaskDone } from "@/lib/business/api";

export const UNDO_SECONDS = 10;

/**
 * After "בוצע" / "בוצע היום": a small message at the bottom with "ביטול" for 10 seconds.
 * "ביטול" removes exactly that mark (one day of a repeating task, or the task back to its earlier status).
 */
export function useUndoDone(businessId: string | null | undefined, onUndone: () => void | Promise<void>) {
  const [offer, setOffer] = useState<{ taskId: string; date?: string; key: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | null>(null);
  const undone = useRef(onUndone);
  undone.current = onUndone;

  const clear = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setOffer(null);
    setFailed(false);
  }, []);

  const show = useCallback((taskId: string, date?: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    setFailed(false);
    setOffer({ taskId, date, key: Date.now() });
    timer.current = window.setTimeout(() => setOffer(null), UNDO_SECONDS * 1000);
  }, []);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  async function undo() {
    if (!offer || !businessId || busy) return;
    setBusy(true);
    const result = await undoTaskDone({ businessId, id: offer.taskId, date: offer.date });
    setBusy(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    clear();
    await undone.current();
  }

  const toast = offer ? <UndoToast key={offer.key} busy={busy} failed={failed} onUndo={() => void undo()} onClose={clear} /> : null;
  return { show, toast };
}

function UndoToast({ busy, failed, onUndo, onClose }: { busy: boolean; failed: boolean; onUndo: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm text-white shadow-lg lg:bottom-8"
      data-testid="undo-done-toast"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
      <span className="min-w-0 flex-1">{failed ? t("undoDone.failed") : t("undoDone.marked")}</span>
      <button type="button" disabled={busy} onClick={onUndo} className="min-h-9 shrink-0 rounded-lg px-2 font-semibold text-amber-300 hover:bg-white/10 disabled:opacity-50" data-testid="undo-done-button">
        {t("undoDone.undo")}
      </button>
      <button type="button" onClick={onClose} aria-label={t("common.close")} className="min-h-9 shrink-0 rounded-lg px-1.5 text-white/60 hover:bg-white/10">×</button>
    </div>
  );
}

/** "לבטל את הסימון?" — a small yes/no next to a "בוצע היום" tag. */
export function UndoQuestion({ onYes, onNo, busy }: { onYes: () => void; onNo: () => void; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700" data-testid="undo-done-question">
      {t("undoDone.question")}
      <button type="button" disabled={busy} onClick={onYes} className="font-semibold text-[var(--brand-primary)] hover:underline disabled:opacity-50">{t("common.yes")}</button>
      <button type="button" onClick={onNo} className="text-slate-500 hover:underline">{t("common.no")}</button>
    </span>
  );
}

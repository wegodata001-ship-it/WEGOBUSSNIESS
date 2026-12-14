"use client";

import { History } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/components/providers/i18n-provider";

/** "A draft that was not saved was restored" + "Discard draft". */
export function DraftRestoredNotice({ onDiscard }: { onDiscard: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      data-testid="draft-restored"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-gold)]/50 bg-[rgb(229_169_60/0.12)] px-3 py-2 text-sm text-slate-700"
    >
      <span className="flex items-center gap-2">
        <History className="h-4 w-4 shrink-0 text-[var(--brand-gold-deep,#b7791f)]" />
        {t("forms.draft.restored")}
      </span>
      <button type="button" onClick={onDiscard} className="min-h-9 rounded-lg px-2 text-sm font-medium text-[var(--brand-primary)] hover:underline">
        {t("forms.draft.discard")}
      </button>
    </div>
  );
}

/** The "unsaved changes" line — on its own, for a modal footer. */
export function UnsavedLabel() {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-2 text-sm text-slate-600" data-testid="unsaved-label">
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--brand-gold,#e5a93c)]" />
      {t("forms.unsaved.bar")}
    </span>
  );
}

/**
 * Sticky bottom bar for a long page form: "unsaved changes" + save.
 * Sits above the phone's bottom navigation.
 */
export function UnsavedChangesBar({ visible, children }: { visible: boolean; children: ReactNode }) {
  if (!visible) return null;
  return (
    <div
      role="region"
      aria-live="polite"
      data-testid="unsaved-bar"
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--brand-gold)]/50 bg-[var(--surface,#fffdf8)]/95 p-3 shadow-lg backdrop-blur md:bottom-4"
    >
      <UnsavedLabel />
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

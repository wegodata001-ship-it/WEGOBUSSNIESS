"use client";

import { useState } from "react";
import { Check, Eye } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { approveProjectRequest, approveTaskRequest } from "@/lib/work-catalog/client";

/**
 * "לבדיקה" / "ממתין לאישור מנהל" — a review flag that never blocks work.
 * A manager sees an "אישור" button next to it; everyone else only sees the flag.
 */
export function ReviewBadge({
  businessId,
  kind,
  id,
  canApprove,
  onApproved,
}: {
  businessId: string;
  kind: "task" | "project";
  id: string;
  canApprove: boolean;
  onApproved: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function approve() {
    setBusy(true);
    setFailed(false);
    const result = kind === "task" ? await approveTaskRequest(businessId, id) : await approveProjectRequest(businessId, id);
    setBusy(false);
    if (result.ok) onApproved();
    else setFailed(true);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1" onClick={(event) => event.stopPropagation()}>
      <span
        className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
        data-testid={`${kind}-review-badge`}
      >
        <Eye className="h-3 w-3" /> {kind === "task" ? t("review.pending") : t("taskForm.projectPending")}
      </span>
      {canApprove ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void approve()}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
          data-testid={`${kind}-review-approve`}
        >
          <Check className="h-3 w-3" /> {t("review.approve")}
        </button>
      ) : null}
      {failed ? <span className="text-[11px] text-rose-600">{t("review.failed")}</span> : null}
    </span>
  );
}

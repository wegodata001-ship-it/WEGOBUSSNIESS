"use client";

import { useState } from "react";
import { Check, Eye } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { approveProjectRequest } from "@/lib/work-catalog/client";

/**
 * Top bar of a project an employee added (from a task or the work log) that no manager
 * approved yet: who added it, and "אישור" for whoever may manage projects.
 */
export function ProjectReviewBanner({
  businessId,
  projectId,
  addedBy,
  canApprove,
  onApproved,
}: {
  businessId: string;
  projectId: string;
  addedBy: string;
  canApprove: boolean;
  onApproved: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function approve() {
    setBusy(true);
    setFailed(false);
    const result = await approveProjectRequest(businessId, projectId);
    setBusy(false);
    if (result.ok) onApproved();
    else setFailed(true);
  }

  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      role="status"
      data-testid="project-review-banner"
    >
      <Eye className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1 font-medium">
        {addedBy ? t("projects.pendingBanner", { name: addedBy }) : t("projects.pendingBannerUnknown")}
      </p>
      {failed ? <span className="text-xs text-rose-600">{t("review.failed")}</span> : null}
      {canApprove ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void approve()}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          data-testid="project-review-approve"
        >
          <Check className="h-4 w-4" /> {t("review.approve")}
        </button>
      ) : null}
    </div>
  );
}

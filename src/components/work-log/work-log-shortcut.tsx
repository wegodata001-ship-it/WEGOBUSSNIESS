"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NotebookPen } from "lucide-react";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { fetchOwnLog } from "@/lib/work-log/client";

export const WORK_LOG_HREF = "/work-hours?tab=log";

/** Prominent "Work log" button for the home screens, with a dot when yesterday's log was auto-saved. */
export function WorkLogShortcut() {
  const { t } = useI18n();
  const { business, membership, can, isSuperAdmin } = useBusinessContext();
  const manager = isSuperAdmin || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const allowed = Boolean(membership?.employeeId) && (manager || can("workHours.viewOwn"));
  const businessId = business?.id ?? null;
  const [reminder, setReminder] = useState(false);

  useEffect(() => {
    if (!allowed || !businessId) return;
    let active = true;
    void fetchOwnLog(businessId, null).then((result) => {
      if (active && result.ok) setReminder(Boolean(result.state.reminderDate));
    });
    return () => {
      active = false;
    };
  }, [allowed, businessId]);

  if (!allowed) return null;
  return (
    <Link
      href={WORK_LOG_HREF}
      className="relative inline-flex h-10 items-center gap-2 rounded-xl brand-gold-bg px-4 text-sm font-semibold text-[#1E2B45] shadow-[0_6px_16px_rgb(229_169_60/0.3)] transition hover:brightness-105"
      data-testid="work-log-shortcut"
    >
      <NotebookPen className="h-4 w-4" />
      {t("workLog.title")}
      {reminder ? (
        <span className="absolute -end-1 -top-1 flex h-3 w-3" aria-label={t("workLog.reminderShort")} title={t("workLog.reminderShort")}>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--brand-primary)] opacity-60" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-[var(--brand-primary)]" />
        </span>
      ) : null}
    </Link>
  );
}

"use client";

import { Rocket } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

/** "עדכון מערכת" — marks a document that belongs to a system release. */
export function ReleaseTag() {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[rgb(94_122_104/0.14)] px-2 text-[11px] font-semibold text-[var(--brand-sage)] dark:text-[#a7c4b0]">
      <Rocket className="h-3 w-3" aria-hidden />
      {t("pc.releaseTag")}
    </span>
  );
}

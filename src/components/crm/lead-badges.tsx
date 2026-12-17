"use client";

import { useI18n } from "@/components/providers/i18n-provider";
import type { MessageKey } from "@/lib/i18n/types";
import type { CallOutcome, LeadSource, LeadStatus } from "@/types/lead";

const STATUS_TONE: Record<LeadStatus, string> = {
  NEW: "bg-sky-50 text-sky-700 ring-sky-200/60",
  NO_ANSWER: "bg-amber-50 text-amber-700 ring-amber-200/60",
  FOLLOW_UP: "bg-violet-50 text-violet-700 ring-violet-200/60",
  INTERESTED: "bg-[rgb(var(--brand-primary-rgb)/0.08)] text-[var(--brand-primary)] ring-[var(--brand-gold)]/40",
  MEETING: "bg-emerald-50 text-emerald-700 ring-emerald-200/60",
  WON: "bg-emerald-50 text-emerald-700 ring-emerald-300",
  LOST: "bg-slate-100 text-slate-500 ring-slate-200",
};

export function leadStatusKey(status: LeadStatus) {
  return `crm.status.${status}` as MessageKey;
}

export function callOutcomeKey(outcome: CallOutcome) {
  return `crm.outcome.${outcome}` as MessageKey;
}

export function leadSourceKey(source: LeadSource) {
  return `crm.source.${source}` as MessageKey;
}

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${STATUS_TONE[status]}`}>
      {t(leadStatusKey(status))}
    </span>
  );
}

export function LeadSourceBadge({ source, platform = "" }: { source: LeadSource; platform?: string }) {
  const { t } = useI18n();
  if (source === "META") {
    const label = platform === "instagram" ? t("crm.source.instagram") : platform === "facebook" ? t("crm.source.facebook") : t(leadSourceKey(source));
    const tone = platform === "instagram" ? "bg-[linear-gradient(135deg,#f58529,#dd2a7b,#8134af)]" : platform === "facebook" ? "bg-[#1877f2]" : "bg-[linear-gradient(135deg,#1877f2,#c13584)]";
    return (
      <span className={`inline-flex items-center gap-1 rounded-full ${tone} px-2 py-0.5 text-[11px] font-semibold text-white`}>
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden>
          <path d="M6.9 6C4.2 6 2 9.4 2 13.1 2 15.8 3.4 18 5.6 18c1.7 0 2.9-1 4.6-3.8l1.8-3 .3.5 1.6 2.6C15.6 16.9 16.9 18 18.6 18c2.2 0 3.4-2.1 3.4-4.8C22 9.4 19.8 6 17 6c-1.6 0-3 1-4.5 3.1L12 9.9l-.5-.8C10 7 8.6 6 6.9 6Zm.1 2c1 0 1.9.8 3.5 3.2l-1.6 2.6C7.5 15.9 6.7 16 6 16c-1 0-1.9-1-1.9-2.9C4.1 10.4 5.4 8 7 8Zm10 0c1.6 0 2.9 2.4 2.9 5.1 0 1.9-.8 2.9-1.8 2.9-.8 0-1.4-.4-2.9-2.8l-1.8-3c1.4-2 2.4-2.2 3.6-2.2Z" />
        </svg>
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
      {t(leadSourceKey(source))}
    </span>
  );
}

/** Marks a meeting that was planned from a lead (meetings calendar). */
export function LeadMeetingTag({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <span
      data-testid="lead-meeting-tag"
      className={`inline-flex shrink-0 items-center rounded-full bg-emerald-600 font-semibold text-white ${compact ? "px-1 text-[9px] leading-[13px]" : "px-2 py-0.5 text-[11px]"}`}
    >
      {t("leadAction.leadTag")}
    </span>
  );
}

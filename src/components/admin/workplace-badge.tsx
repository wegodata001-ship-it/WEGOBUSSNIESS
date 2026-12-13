"use client";

import { Building2, Home, MapPin, Users } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { mapLink } from "@/lib/attendance/workplace";
import type { Workplace, WorkSessionGeo } from "@/types/work-hours";

const ICONS = { OFFICE: Building2, HOME: Home, CLIENT: Users } as const;

export function WorkplaceBadge({ workplace, clientName }: { workplace: Workplace | null; clientName?: string | null }) {
  const { t } = useI18n();
  if (!workplace) return <span className="text-slate-400">—</span>;
  const Icon = ICONS[workplace];
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
      <span className="truncate">
        {t(`attendance.workplace.${workplace}`)}
        {workplace === "CLIENT" && clientName ? ` · ${clientName}` : ""}
      </span>
    </span>
  );
}

export function MapLink({ geo }: { geo: WorkSessionGeo | null | undefined }) {
  const { t } = useI18n();
  const href = mapLink(geo);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-primary)] hover:underline"
    >
      <MapPin className="h-3.5 w-3.5" />
      {t("attendance.workplace.map")}
    </a>
  );
}

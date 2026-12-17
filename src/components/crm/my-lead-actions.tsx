"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Target } from "lucide-react";
import { localDate } from "@/components/crm/lead-agenda";
import { LeadListsProvider, useLeadListsState } from "@/components/crm/lead-lists";
import { ActionCard, useActionWindows } from "@/components/crm/lead-next-step";
import { useI18n } from "@/components/providers/i18n-provider";
import { fetchAgenda, type AgendaLead } from "@/lib/crm/client";
import { actionState, sortAgendaDay } from "@/lib/crm/lead-actions";
import { shiftDateOnly } from "@/lib/dates/format";
import type { LeadAction } from "@/types/lead";

/**
 * "My work": today's lead follow-ups of the signed-in person (and earlier ones still missed).
 * Renders nothing when there are none or leads are not available to them.
 */
export function MyLeadActionsToday({ businessId, myEmployeeId }: { businessId: string; myEmployeeId: string | null }) {
  const listsState = useLeadListsState(businessId);
  return (
    <LeadListsProvider value={listsState}>
      <MyLeadActionsCard businessId={businessId} myEmployeeId={myEmployeeId} />
    </LeadListsProvider>
  );
}

function MyLeadActionsCard({ businessId, myEmployeeId }: { businessId: string; myEmployeeId: string | null }) {
  const { t } = useI18n();
  const [actions, setActions] = useState<LeadAction[]>([]);
  const [leads, setLeads] = useState<AgendaLead[]>([]);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const today = localDate();
    const result = await fetchAgenda(businessId, new Date(`${shiftDateOnly(today, -14)}T00:00:00`), new Date(`${shiftDateOnly(today, 1)}T00:00:00`), true);
    setNow(new Date());
    if (!result.ok) return;
    setActions(result.actions);
    setLeads(result.leads);
  }, [businessId]);

  useEffect(() => {
    void load();
  }, [load]);

  const steps = useActionWindows({ businessId, employees: [], canAssign: false, myEmployeeId, onChanged: () => void load() });
  const today = localDate(now);
  const shown = useMemo(() => sortAgendaDay(
    actions.filter((action) => action.status === "PLANNED" && action.at && (localDate(action.at) === today || actionState(action, now) === "MISSED")),
    now,
  ), [actions, now, today]);

  if (!shown.length) return null;
  const leadOf = (id: string) => leads.find((lead) => lead.id === id) ?? null;

  return (
    <section className="rounded-2xl border border-[var(--line)] bg-white p-4" data-testid="my-lead-actions">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Target className="h-4 w-4 text-[var(--brand-gold-deep)]" />
          {t("leadAgenda.myToday")}
          <span className="rounded-full bg-slate-100 px-2 text-xs text-slate-600">{shown.length}</span>
        </h2>
        <Link href="/leads?view=agenda" className="text-sm font-medium text-[var(--brand-primary)] hover:underline">{t("leadAgenda.openAgenda")}</Link>
      </div>
      <div className="space-y-2">
        {shown.slice(0, 8).map((action) => {
          const lead = leadOf(action.leadId);
          const target = lead ?? { id: action.leadId, name: "", phone: "", assignedEmployeeId: null };
          return (
            <ActionCard
              key={action.id}
              action={action}
              lead={lead}
              showLead
              employees={[]}
              now={now}
              onDone={() => steps.markDone(target, action)}
            />
          );
        })}
      </div>
      {steps.error ? <p className="mt-2 text-sm text-red-600">{steps.error}</p> : null}
      {steps.windows}
    </section>
  );
}

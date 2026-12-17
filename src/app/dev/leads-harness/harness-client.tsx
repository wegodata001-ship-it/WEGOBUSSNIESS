"use client";

import { useState } from "react";
import { CallLogModal } from "@/components/crm/call-log-modal";
import { LeadAgenda } from "@/components/crm/lead-agenda";
import { LeadAnalyticsView } from "@/components/crm/lead-analytics";
import { LeadDailySummary } from "@/components/crm/lead-daily-summary";
import { LeadDetailModal } from "@/components/crm/lead-detail-modal";
import { LeadListsProvider, useLeadListsState } from "@/components/crm/lead-lists";
import { LeadListsSettings } from "@/components/crm/lead-lists-settings";
import { LeadRow } from "@/components/crm/leads-view";
import { toLead } from "@/lib/crm/lead-rules";
import type { Employee } from "@/types/employee";
import type { Lead } from "@/types/lead";

/**
 * Leads follow-up screens without Firebase or a session: every /api/business/leads/* call is
 * answered by the UI test in the browser. Nothing is saved anywhere.
 */
const EMPLOYEES = [
  { id: "e1", displayName: "דנה", status: "ACTIVE" },
  { id: "e2", displayName: "יוסי", status: "ACTIVE" },
] as unknown as Employee[];

const NOW = Date.now();
const LEADS: Lead[] = [
  toLead("L1", { name: "משה כהן – קבלן שלד בצפון", phone: "0501234567", status: "FOLLOW_UP", assignedEmployeeId: "e1", categoryId: "c-vip", industryId: "FRAME_CONTRACTOR", nextFollowUpAt: new Date(NOW + 3_600_000).toISOString(), nextActionId: "a-call", nextActionTypeId: "CALL", callCount: 1, createdAt: new Date(NOW - 86_400_000).toISOString() }),
  toLead("L2", { name: "ליד בלי צעד", phone: "0521111111", status: "INTERESTED", assignedEmployeeId: "e2", callCount: 2, createdAt: new Date(NOW - 5 * 86_400_000).toISOString() }),
  toLead("L3", { name: "ליד ישן", phone: "0532222222", status: "NO_ANSWER", nextFollowUpAt: new Date(NOW + 86_400_000).toISOString(), callCount: 1, createdAt: new Date(NOW - 40 * 86_400_000).toISOString() }),
];

type Panel = "list" | "agenda" | "daily" | "analytics" | "settings";

export function LeadsHarnessClient() {
  const lists = useLeadListsState("harness");
  const [panel, setPanel] = useState<Panel>("list");
  const [openLead, setOpenLead] = useState<string | null>(null);
  const [callFor, setCallFor] = useState<{ lead: Lead; actionId: string | null } | null>(null);
  const [saved, setSaved] = useState(0);

  return (
    <LeadListsProvider value={lists}>
      <main className="min-h-screen space-y-4 bg-[var(--bg,#F8FAFC)] p-3 md:p-8" data-testid="leads-harness">
        <div className="flex flex-wrap gap-2">
          {(["list", "agenda", "daily", "analytics", "settings"] as const).map((item) => (
            <button key={item} type="button" data-testid={`harness-${item}`} onClick={() => setPanel(item)} className="rounded-lg border px-3 py-2 text-sm">{item}</button>
          ))}
          <span data-testid="harness-saved" className="text-xs text-slate-500">{saved}</span>
        </div>

        {panel === "list" ? (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-[var(--line)] bg-white">
            {LEADS.map((lead) => (
              <LeadRow
                key={lead.id}
                lead={lead}
                now={new Date()}
                assigneeName={EMPLOYEES.find((item) => item.id === lead.assignedEmployeeId)?.displayName ?? ""}
                onOpen={() => setOpenLead(lead.id)}
                onLogCall={() => setCallFor({ lead, actionId: null })}
              />
            ))}
          </ul>
        ) : null}
        {panel === "agenda" ? (
          <LeadAgenda
            businessId="harness"
            leads={LEADS}
            employees={EMPLOYEES}
            viewAll
            canAssign
            myEmployeeId="e1"
            refreshKey={saved}
            onOpenLead={setOpenLead}
            onLogCall={(lead, actionId) => setCallFor({ lead, actionId })}
            onChanged={() => setSaved((value) => value + 1)}
          />
        ) : null}
        {panel === "daily" ? <LeadDailySummary businessId="harness" employees={EMPLOYEES} onOpenLead={setOpenLead} /> : null}
        {panel === "analytics" ? <LeadAnalyticsView businessId="harness" employees={EMPLOYEES} onOpenLead={setOpenLead} /> : null}
        {panel === "settings" ? <LeadListsSettings businessId="harness" /> : null}

        {openLead && !callFor ? (
          <LeadDetailModal
            businessId="harness"
            leadId={openLead}
            employees={EMPLOYEES}
            canManage
            myEmployeeId="e1"
            onClose={() => setOpenLead(null)}
            onChanged={() => setSaved((value) => value + 1)}
            onLogCall={(lead, actionId) => setCallFor({ lead, actionId: actionId ?? null })}
          />
        ) : null}
        {callFor ? (
          <CallLogModal
            businessId="harness"
            lead={callFor.lead}
            actionId={callFor.actionId}
            employees={EMPLOYEES}
            canAssign
            myEmployeeId="e1"
            onClose={() => setCallFor(null)}
            onSaved={() => { setCallFor(null); setSaved((value) => value + 1); }}
          />
        ) : null}
      </main>
    </LeadListsProvider>
  );
}

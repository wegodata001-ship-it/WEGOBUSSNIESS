import { zonedDateTime } from "@/lib/admin/meeting-time";
import type { ServerActor } from "@/lib/auth/server-actor";
import { serializeAction } from "@/lib/crm/lead-actions-server";
import { toLeadAction } from "@/lib/crm/lead-actions";
import { buildDailySummary, buildLeadAnalytics, previousRange } from "@/lib/crm/lead-report";
import { toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import { canUseLeads, canViewAllLeads } from "@/lib/crm/lead-store";
import { isDateOnly, shiftDateOnly } from "@/lib/dates/format";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { businessDocPath, leadActionsPath, leadActivityPath, leadsPath } from "@/lib/firebase/paths";
import { MEETING_ACTION_KINDS, type Lead, type LeadAction, type LeadActivity } from "@/types/lead";

/** Most leads whose history is read for one report (newest activity first). */
const MAX_LEADS_WITH_HISTORY = 400;
const MAX_RANGE_DAYS = 366;

type Failure = { ok: false; error: string; status: number };

/**
 * Daily summary + analysis for a date range (business time zone), over the leads the actor
 * may see. Reads only.
 */
export async function buildLeadReport(actor: ServerActor, input: { from: string; to: string; employeeId?: string }) {
  if (!canUseLeads(actor)) return { ok: false, error: "FORBIDDEN", status: 403 } satisfies Failure;
  if (!isDateOnly(input.from) || !isDateOnly(input.to) || input.to < input.from) {
    return { ok: false, error: "BAD_RANGE", status: 400 } satisfies Failure;
  }
  const db = getAdminDb();
  const business = await db.doc(businessDocPath(actor.businessId)).get();
  const timezone = typeof business.data()?.timezone === "string" && business.data()!.timezone ? business.data()!.timezone as string : DEFAULT_TIMEZONE;
  const from = zonedDateTime(input.from, "00:00", timezone);
  const to = zonedDateTime(shiftDateOnly(input.to, 1), "00:00", timezone);
  if (!from || !to || (to.getTime() - from.getTime()) / 86_400_000 > MAX_RANGE_DAYS + 1) {
    return { ok: false, error: "BAD_RANGE", status: 400 } satisfies Failure;
  }

  const viewAll = canViewAllLeads(actor);
  const leadsSnap = viewAll
    ? await db.collection(leadsPath(actor.businessId)).get()
    : actor.employeeId
      ? await db.collection(leadsPath(actor.businessId)).where("assignedEmployeeId", "==", actor.employeeId).get()
      : null;
  // Employee filter (only for those who see every lead): "none" = leads without an owner.
  const filter = viewAll ? (input.employeeId ?? "").trim() : "";
  const leads: Lead[] = (leadsSnap?.docs ?? [])
    .map((doc) => toLead(doc.id, doc.data()))
    .filter((lead) => !filter || (filter === "none" ? !lead.assignedEmployeeId : lead.assignedEmployeeId === filter));
  // KPIs are compared with the period of the same length just before.
  const previous = previousRange({ from, to });
  const visibleIds = new Set(leads.map((lead) => lead.id));

  // History is needed for leads created in the range or touched since it started.
  const touched = leads
    .filter((lead) => {
      const created = lead.createdAt?.getTime() ?? 0;
      const updated = lead.updatedAt?.getTime() ?? created;
      return created < to.getTime() && (updated >= previous.from.getTime() || created >= previous.from.getTime());
    })
    .sort((left, right) => (right.updatedAt?.getTime() ?? 0) - (left.updatedAt?.getTime() ?? 0))
    .slice(0, MAX_LEADS_WITH_HISTORY);

  const activity = new Map<string, LeadActivity[]>();
  await Promise.all(touched.map(async (lead) => {
    const snap = await db.collection(leadActivityPath(actor.businessId, lead.id)).orderBy("createdAt", "asc").limit(300).get();
    activity.set(lead.id, snap.docs.map((doc) => toLeadActivity(doc.id, doc.data())));
  }));

  const [byTime, byCreated, meetings] = await Promise.all([
    db.collection(leadActionsPath(actor.businessId)).where("at", ">=", previous.from).where("at", "<", to).get(),
    db.collection(leadActionsPath(actor.businessId)).where("createdAt", ">=", from).where("createdAt", "<", to).get(),
    db.collection(leadActionsPath(actor.businessId)).where("kind", "in", [...MEETING_ACTION_KINDS]).get(),
  ]);
  const actions = new Map<string, LeadAction>();
  for (const doc of [...byTime.docs, ...byCreated.docs, ...meetings.docs]) {
    const action = toLeadAction(doc.id, doc.data());
    if (visibleIds.has(action.leadId)) actions.set(action.id, action);
  }
  const actionList = [...actions.values()];
  const range = { from, to };
  const now = new Date();

  return {
    ok: true as const,
    timezone,
    from: from.toISOString(),
    to: to.toISOString(),
    truncated: touched.length >= MAX_LEADS_WITH_HISTORY,
    summary: buildDailySummary({ leads, activity, actions: actionList, range }),
    analytics: buildLeadAnalytics({ leads, activity, actions: actionList, range, now, timeZone: timezone, withPrevious: true }),
    actions: actionList.filter((action) => action.at && action.at >= from && action.at < to).map(serializeAction),
  };
}

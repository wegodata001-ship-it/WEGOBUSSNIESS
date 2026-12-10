import { NextResponse } from "next/server";
import { canManageLeads, canViewAllLeads, createLead, listLeadsForActor, serializeLead } from "@/lib/crm/lead-write";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await listLeadsForActor(resolved.actor);
  if (!result.ok) return failure(result);
  return NextResponse.json({
    data: result.leads.map(serializeLead),
    access: {
      viewAll: canViewAllLeads(resolved.actor),
      manage: canManageLeads(resolved.actor),
      employeeId: resolved.actor.employeeId,
    },
  });
}

export async function POST(request: Request) {
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await createLead(resolved.actor, resolved.body);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, id: result.id });
}

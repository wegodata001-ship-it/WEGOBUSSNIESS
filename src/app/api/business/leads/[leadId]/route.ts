import { NextResponse } from "next/server";
import { deleteLead, getLeadWithActivity, serializeLead, updateLead } from "@/lib/crm/lead-write";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ leadId: string }> };

export async function GET(request: Request, context: Context) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await getLeadWithActivity(resolved.actor, leadId);
  if (!result.ok) return failure(result);
  return NextResponse.json({
    data: {
      lead: serializeLead(result.lead),
      activity: result.activity.map((item) => ({ ...item, createdAt: item.createdAt?.toISOString() ?? null, actionAt: item.actionAt?.toISOString() ?? null })),
      actions: result.actions,
    },
  });
}

export async function PATCH(request: Request, context: Context) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await updateLead(resolved.actor, leadId, resolved.body);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, id: result.id });
}

export async function DELETE(request: Request, context: Context) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await deleteLead(resolved.actor, leadId);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, id: result.id });
}

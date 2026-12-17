import { NextResponse } from "next/server";
import { createLeadAction, listLeadActions, serializeAction } from "@/lib/crm/lead-actions-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ leadId: string }> };

export async function GET(request: Request, context: Context) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await listLeadActions(resolved.actor, leadId);
  if (!result.ok) return failure(result);
  return NextResponse.json({ data: result.actions.map(serializeAction) });
}

/** Plans a follow-up action (a meeting type also creates the meeting). */
export async function POST(request: Request, context: Context) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await createLeadAction(resolved.actor, leadId, resolved.body);
  if (!result.ok) return failure(result);
  return NextResponse.json(result);
}

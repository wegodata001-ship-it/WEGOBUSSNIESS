import { NextResponse } from "next/server";
import { changeLeadAction } from "@/lib/crm/lead-actions-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

/** { op: "done" (+ next) | "cancel" | "update" (+ action) } */
export async function PATCH(request: Request, context: { params: Promise<{ leadId: string; actionId: string }> }) {
  const { leadId, actionId } = await context.params;
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await changeLeadAction(resolved.actor, leadId, actionId, resolved.body);
  if (!result.ok) return failure(result);
  return NextResponse.json(result);
}

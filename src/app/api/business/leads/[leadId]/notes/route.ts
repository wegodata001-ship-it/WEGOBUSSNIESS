import { NextResponse } from "next/server";
import { addLeadNote } from "@/lib/crm/lead-write";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await context.params;
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await addLeadNote(resolved.actor, leadId, resolved.body);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, id: result.id });
}

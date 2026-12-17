import { NextResponse } from "next/server";
import { listAgenda, serializeAction } from "@/lib/crm/lead-actions-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

/** ?from=ISO&to=ISO[&mine=1] — follow-up actions in the range, for the leads agenda and "my work". */
export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const params = new URL(request.url).searchParams;
  const from = new Date(params.get("from") ?? "");
  const to = new Date(params.get("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return NextResponse.json({ error: "BAD_RANGE" }, { status: 400 });
  }
  const result = await listAgenda(resolved.actor, { from, to, mine: params.get("mine") === "1" });
  if (!result.ok) return failure(result);
  return NextResponse.json({ data: result.actions.map(serializeAction), leads: result.leads, viewAll: result.viewAll });
}

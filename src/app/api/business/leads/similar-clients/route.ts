import { NextResponse } from "next/server";
import { similarClientsForLead } from "@/lib/crm/lead-convert-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

/** ?name=&phone=&taxId= — existing clients that look like the lead (for "הפיכה ללקוח"). */
export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const params = new URL(request.url).searchParams;
  const result = await similarClientsForLead(resolved.actor, {
    name: params.get("name") ?? "",
    phone: params.get("phone") ?? "",
    taxId: params.get("taxId") ?? "",
  });
  if (!result.ok) return failure(result);
  return NextResponse.json({ data: result.matches });
}

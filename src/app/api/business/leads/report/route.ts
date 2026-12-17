import { NextResponse } from "next/server";
import { buildLeadReport } from "@/lib/crm/lead-report-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD[&employeeId=] — daily summary and analysis (read only). */
export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const params = new URL(request.url).searchParams;
  const result = await buildLeadReport(resolved.actor, { from: params.get("from") ?? "", to: params.get("to") ?? "", employeeId: params.get("employeeId") ?? "" });
  if (!result.ok) return failure(result);
  return NextResponse.json({
    data: {
      timezone: result.timezone,
      from: result.from,
      to: result.to,
      truncated: result.truncated,
      summary: result.summary,
      analytics: result.analytics,
      actions: result.actions,
    },
  });
}

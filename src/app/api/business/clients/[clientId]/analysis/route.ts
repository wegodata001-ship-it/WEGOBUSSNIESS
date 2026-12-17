import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { getClientAnalysis } from "@/lib/projects/analysis-server";

export const dynamic = "force-dynamic";

/** Client analysis (read only): projects, tasks, hours by month, source lead, documents, money (finance.view). */
export async function GET(request: Request, context: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await context.params;
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await getClientAnalysis(resolved.actor!, clientId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

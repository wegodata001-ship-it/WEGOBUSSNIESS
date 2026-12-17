import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { getProjectAnalysis } from "@/lib/projects/analysis-server";

export const dynamic = "force-dynamic";

/** Project analysis (read only): tasks, hours, timeline, summary data, documents, money (finance.view). */
export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await getProjectAnalysis(resolved.actor!, projectId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

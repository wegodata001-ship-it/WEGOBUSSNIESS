import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { getMonthHoursByProject } from "@/lib/work-log/project-hours-server";

export const dynamic = "force-dynamic";

/** Work-log minutes per project in the current month (department tiles on the projects page). */
export async function GET(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await getMonthHoursByProject(resolved.actor!);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

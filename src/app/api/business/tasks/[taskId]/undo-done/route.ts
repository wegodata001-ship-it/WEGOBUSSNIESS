import { NextResponse } from "next/server";
import { undoTaskDone } from "@/lib/admin/task-write";
import { requireActor } from "@/lib/auth/server-actor";

/** "ביטול סימון 'בוצע'" — one day of a repeating task, or a one-time task back to its earlier status. */
export async function POST(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await context.params;
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await undoTaskDone({
    actor: resolved.actor!,
    businessId: resolved.actor!.businessId,
    taskId,
    date: typeof body.date === "string" ? body.date : undefined,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, id: result.id });
}

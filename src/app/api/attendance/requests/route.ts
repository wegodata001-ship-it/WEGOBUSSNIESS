import { NextResponse } from "next/server";
import {
  approveAttendanceRequests,
  createAttendanceRequest,
  createAttendanceRequests,
  listAttendanceRequests,
  reviewAttendanceRequest,
  serializeAttendanceRequest,
} from "@/lib/attendance/requests-server";
import { resolveWorkLogActor } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** Own requests, or every request for those who review them (?scope=all). */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await listAttendanceRequests(resolved.actor, new URL(request.url).searchParams);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ requests: result.requests.map(serializeAttendanceRequest), pendingCount: result.pendingCount, countedFromTasks: result.countedFromTasks });
}

/**
 * action "create" / "createMany" (employee: one request per day) ·
 * "approve" / "reject" / "approveMany" (owner, manager, workHours.manage).
 */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const action = resolved.body.action;
  if (action === "createMany" || action === "approveMany") {
    const many = action === "createMany"
      ? await createAttendanceRequests(resolved.actor, resolved.body)
      : await approveAttendanceRequests(resolved.actor, resolved.body);
    if (!many.ok) return NextResponse.json({ error: many.error }, { status: many.status });
    return NextResponse.json({
      ok: true,
      results: many.results.map((item) => (item.ok ? { ...item, request: serializeAttendanceRequest(item.request) } : item)),
    });
  }
  const result = action === "create"
    ? await createAttendanceRequest(resolved.actor, resolved.body)
    : action === "approve" || action === "reject"
      ? await reviewAttendanceRequest(resolved.actor, resolved.body)
      : { ok: false as const, error: "UNKNOWN_ACTION", status: 400 };
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, request: serializeAttendanceRequest(result.request) });
}

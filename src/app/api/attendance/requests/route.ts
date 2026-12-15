import { NextResponse } from "next/server";
import {
  createAttendanceRequest,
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
  return NextResponse.json({ requests: result.requests.map(serializeAttendanceRequest), pendingCount: result.pendingCount });
}

/** action "create" (employee) · "approve" / "reject" (owner, manager, workHours.manage). */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const action = resolved.body.action;
  const result = action === "create"
    ? await createAttendanceRequest(resolved.actor, resolved.body)
    : action === "approve" || action === "reject"
      ? await reviewAttendanceRequest(resolved.actor, resolved.body)
      : { ok: false as const, error: "UNKNOWN_ACTION", status: 400 };
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, request: serializeAttendanceRequest(result.request) });
}

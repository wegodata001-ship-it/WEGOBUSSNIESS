import { NextResponse } from "next/server";
import { failureResponse, listLogs, resolveWorkLogActor, serializeForClient } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** Manager view: every employee's logs in a date range, with attendance per employee/day. */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await listLogs(resolved.actor, new URL(request.url).searchParams);
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({
    today: result.today,
    from: result.from,
    to: result.to,
    logs: result.logs.map(serializeForClient),
    attendance: result.attendance,
    taskSlots: result.taskSlots,
    clockStarts: result.clockStarts,
  });
}

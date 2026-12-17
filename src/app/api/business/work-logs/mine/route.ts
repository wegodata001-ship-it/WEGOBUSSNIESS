import { NextResponse } from "next/server";
import { failureResponse, listOwnLogs, resolveWorkLogActor, serializeForClient } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** The signed-in employee's own logs in a date range (read-only, for the hours report). */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await listOwnLogs(resolved.actor, new URL(request.url).searchParams);
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ today: result.today, from: result.from, to: result.to, logs: result.logs.map(serializeForClient), taskSlots: result.taskSlots, clockStarts: result.clockStarts });
}

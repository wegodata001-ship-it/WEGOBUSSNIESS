import { NextResponse } from "next/server";
import { failureResponse, reopenLog, resolveWorkLogActor, serializeForClient } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** Manager: reopen an employee's day for correction (editable through the end of today). */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await reopenLog(resolved.actor, resolved.body);
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ log: serializeForClient(result.log) });
}

import { NextResponse } from "next/server";
import { failureResponse, getPickers, resolveWorkLogActor } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** Names-only client/project list and the employee's own tasks, for the log rows. */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await getPickers(resolved.actor);
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ clients: result.clients, tasks: result.tasks });
}

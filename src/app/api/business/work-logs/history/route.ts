import { NextResponse } from "next/server";
import { serializeHistoryItem } from "@/lib/work-log/rules";
import { failureResponse, getLogHistory, resolveWorkLogActor } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** What changed in a log after it was finished (or on a past day): owner or managers. */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await getLogHistory(resolved.actor, new URL(request.url).searchParams.get("logId") ?? "");
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ items: result.items.map(serializeHistoryItem) });
}

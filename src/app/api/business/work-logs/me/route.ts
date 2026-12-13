import { NextResponse } from "next/server";
import {
  dismissOwnReminder,
  failureResponse,
  getOwnLog,
  resolveWorkLogActor,
  saveOwnDraft,
  saveOwnFinal,
  serializeForClient,
} from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** The signed-in employee's log for one day (default: today in the business zone). */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await getOwnLog(resolved.actor, new URL(request.url).searchParams.get("date"));
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({
    today: result.today,
    date: result.date,
    log: result.log ? serializeForClient(result.log) : null,
    editable: result.editable,
    attendance: result.attendance,
    timers: result.timers,
    reminderDate: result.reminderDate,
    days: result.days,
  });
}

/** Draft autosave. Carries the version it was based on; a stale save is merged, never overwritten. */
export async function PUT(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await saveOwnDraft(resolved.actor, {
    date: resolved.body.date,
    entries: resolved.body.entries,
    deletedIds: resolved.body.deletedIds,
    baseVersion: resolved.body.baseVersion,
  });
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ log: serializeForClient(result.log), conflict: result.conflict });
}

/** action: "save" locks the log; "dismissReminder" hides the auto-saved reminder. */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const { body, actor } = resolved;
  if (body.action === "dismissReminder") {
    const result = await dismissOwnReminder(actor, body.date);
    if (!result.ok) return failureResponse(result);
    return NextResponse.json({ ok: true });
  }
  if (body.action !== "save") return NextResponse.json({ error: "BAD_ACTION" }, { status: 400 });
  const result = await saveOwnFinal(actor, {
    date: body.date,
    entries: body.entries,
    deletedIds: body.deletedIds,
    baseVersion: body.baseVersion,
  });
  if (!result.ok) return failureResponse(result);
  return NextResponse.json({ log: serializeForClient(result.log) });
}

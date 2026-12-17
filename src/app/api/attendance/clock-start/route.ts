import { NextResponse } from "next/server";
import { canSetClockStart } from "@/lib/attendance/clock-start";
import { readClockStart, setClockStart } from "@/lib/attendance/clock-start-server";
import { getAdminDb } from "@/lib/firebase/admin";
import { resolveWorkLogActor } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** The attendance clock start in effect (set, or the first shift) — read-only. */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  const info = await readClockStart(getAdminDb(), resolved.actor.businessId, { withFirstShift: true });
  return NextResponse.json({ ...info, canEdit: canSetClockStart(resolved.actor) });
}

/** Owner/manager: { clockStart: "YYYY-MM-DD" | null } (null = back to the first shift). */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await setClockStart(resolved.actor, resolved.body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ clockStart: result.clockStart, configured: result.configured, firstShiftDate: result.firstShiftDate, canEdit: true });
}

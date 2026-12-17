import { NextResponse } from "next/server";
import { canSetClockStart } from "@/lib/attendance/clock-start";
import { readClockStartSettings, setClockStart } from "@/lib/attendance/clock-start-server";
import { getAdminDb } from "@/lib/firebase/admin";
import { resolveWorkLogActor } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";

/** Read-only: the override, each employee's first shift and the employee list (settings screen). */
export async function GET(request: Request) {
  const resolved = await resolveWorkLogActor(request, false);
  if (resolved.error) return resolved.error;
  if (!canSetClockStart(resolved.actor)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  const info = await readClockStartSettings(getAdminDb(), resolved.actor.businessId);
  return NextResponse.json({ ...info, canEdit: true });
}

/** Owner/manager: { clockStart: "YYYY-MM-DD" | null } — an override for everyone; null removes it. */
export async function POST(request: Request) {
  const resolved = await resolveWorkLogActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await setClockStart(resolved.actor, resolved.body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ override: result.override, byEmployee: result.byEmployee, employees: result.employees, canEdit: true });
}

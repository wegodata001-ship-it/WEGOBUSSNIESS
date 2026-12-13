import { NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/auth/cron-auth";
import { autoCloseAllDrafts } from "@/lib/work-log/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runs daily at 22:15 UTC = 00:15 (winter) / 01:15 (summer) in Israel, i.e. always after midnight there.
 * Closes every draft whose date is before today in the business zone. Status only — rows are not touched.
 */
export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 401 });
  }
  const summary = await autoCloseAllDrafts();
  return NextResponse.json({ ok: true, summary });
}

export async function POST(request: Request) {
  return GET(request);
}

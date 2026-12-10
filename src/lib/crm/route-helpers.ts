import { NextResponse } from "next/server";
import { requireActor, type ServerActor } from "@/lib/auth/server-actor";

type Resolved =
  | { error: NextResponse; actor?: undefined; body: Record<string, unknown> }
  | { error?: undefined; actor: ServerActor; body: Record<string, unknown> };

/** Reads businessId from the JSON body (POST/PATCH) or the query string (GET/DELETE). */
export async function resolveLeadActor(request: Request, withBody: boolean): Promise<Resolved> {
  const body = withBody
    ? ((await request.json().catch(() => ({}))) as Record<string, unknown>)
    : {};
  const fromBody = typeof body.businessId === "string" ? body.businessId.trim() : "";
  const businessId = fromBody || (new URL(request.url).searchParams.get("businessId") ?? "").trim();
  if (!businessId) {
    return { error: NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 }), body };
  }
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return { error: resolved.error, body };
  return { actor: resolved.actor!, body };
}

export function failure(result: { error: string; status: number }) {
  return NextResponse.json({ error: result.error }, { status: result.status });
}

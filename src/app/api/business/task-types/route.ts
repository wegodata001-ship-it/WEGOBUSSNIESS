import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { changeTaskTypes, listTaskTypes } from "@/lib/tasks/task-types-server";

export const dynamic = "force-dynamic";

/** The business's task types. Read only: with nothing saved yet, the starting list from the code. */
export async function GET(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId") ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await listTaskTypes(resolved.actor!.businessId);
  return NextResponse.json({ data: result.types, stored: result.stored });
}

/** Owner / manager only: add, rename, turn off/on, or remove an unused type. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await changeTaskTypes(resolved.actor!, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, id: result.id, data: result.types });
}

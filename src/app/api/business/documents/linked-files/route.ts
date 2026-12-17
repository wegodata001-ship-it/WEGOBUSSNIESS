import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { listLinkedFiles } from "@/lib/docs/linked-files-server";

export const dynamic = "force-dynamic";

/** Task files and project system files the viewer may open, for the documents archive (read only). */
export async function GET(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const result = await listLinkedFiles(resolved.actor!, businessId);
  return NextResponse.json({ data: result.files });
}

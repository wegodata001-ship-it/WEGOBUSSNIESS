import { NextResponse } from "next/server";
import {
  deleteProjectAccessRow,
  listProjectAccess,
  revealProjectAccessPassword,
  saveProjectAccessRow,
  setProjectSystemUrl,
} from "@/lib/admin/project-credentials";
import { requireActor } from "@/lib/auth/server-actor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/** "פרטי גישה למערכת": the rows without passwords (managers only). */
export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return json({ error: "MISSING_BUSINESS" }, 400);
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) {
    resolved.error.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
    return resolved.error;
  }
  const result = await listProjectAccess(resolved.actor!, projectId);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json(result);
}

/**
 * action: "save" (row add/edit) · "delete" · "reveal" (one password, purpose view|copy) · "setUrl".
 */
export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  if (!businessId) return json({ error: "MISSING_BUSINESS" }, 400);
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const actor = resolved.actor!;
  const rowId = typeof body.rowId === "string" ? body.rowId.trim().slice(0, 128) : "";

  let result: { ok: boolean; error?: string; status?: number } & Record<string, unknown>;
  switch (body.action) {
    case "save":
      result = await saveProjectAccessRow(actor, projectId, rowId || null, body.row);
      break;
    case "delete":
      if (!rowId) return json({ error: "MISSING_ID" }, 400);
      result = await deleteProjectAccessRow(actor, projectId, rowId);
      break;
    case "reveal":
      if (!rowId) return json({ error: "MISSING_ID" }, 400);
      result = await revealProjectAccessPassword(actor, projectId, rowId, body.purpose === "copy" ? "copy" : "view");
      break;
    case "setUrl":
      result = await setProjectSystemUrl(actor, projectId, body.url);
      break;
    default:
      return json({ error: "UNKNOWN_ACTION" }, 400);
  }
  if (!result.ok) return json({ error: result.error }, result.status ?? 400);
  return json(result);
}

import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import {
  approveProject,
  approveTaskReview,
  clientRenamePreview,
  clientUsage,
  createClient,
  createProjectInline,
  renameClientEverywhere,
  setClientTypes,
  updateClient,
} from "@/lib/work-catalog/server";

const ACTIONS = {
  createClient,
  setClientTypes,
  clientUsage,
  updateClient,
  clientRenamePreview,
  renameClientEverywhere,
  createProject: createProjectInline,
  approveProject,
  approveTask: approveTaskReview,
} as const;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as { businessId?: unknown; action?: unknown; data?: unknown };
  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (!businessId || !(action in ACTIONS)) return NextResponse.json({ error: "MISSING_PARAMS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const data = body.data && typeof body.data === "object" ? body.data as Record<string, unknown> : {};
  try {
    const result = await ACTIONS[action as keyof typeof ACTIONS](resolved.actor!, data);
    if (!result.ok) {
      const { ok: _ok, status, ...rest } = result;
      void _ok;
      // A client in use answers 409 with its name and what uses it, for a clear message.
      return NextResponse.json(rest, { status });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("[work-catalog]", action, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "SERVER_ERROR" }, { status: 500 });
  }
}

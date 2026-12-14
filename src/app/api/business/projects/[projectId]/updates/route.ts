import { NextResponse } from "next/server";
import { addProjectFix, addProjectRelease, deleteProjectUpdate, listProjectUpdates } from "@/lib/admin/project-updates";
import { requireActor } from "@/lib/auth/server-actor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ projectId: string }> };

function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return Boolean(value) && typeof value === "object" && "size" in (value as File) && (value as File).size > 0;
}

function reply(result: { ok: boolean; error?: string; status?: number } & Record<string, unknown>) {
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status ?? 400 });
  return NextResponse.json(result);
}

/** "עדכונים ותיקונים": fixes and system releases of the project. */
export async function GET(request: Request, context: Params) {
  const { projectId } = await context.params;
  const businessId = new URL(request.url).searchParams.get("businessId")?.trim() ?? "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  return reply(await listProjectUpdates(resolved.actor!, projectId));
}

/** JSON { action: "addFix", fix } — or multipart (action=addRelease, release=JSON, file) for a release. */
export async function POST(request: Request, context: Params) {
  const { projectId } = await context.params;
  const multipart = (request.headers.get("content-type") ?? "").includes("multipart/form-data");
  if (multipart) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "INVALID_FORM" }, { status: 400 });
    const businessId = String(form.get("businessId") ?? "").trim();
    if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
    const resolved = await requireActor(request, businessId);
    if ("error" in resolved && resolved.error) return resolved.error;
    if (form.get("action") !== "addRelease") return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
    let release: unknown = null;
    try {
      release = JSON.parse(String(form.get("release") ?? "null"));
    } catch {
      return NextResponse.json({ error: "INVALID_FORM" }, { status: 400 });
    }
    const file = form.get("file");
    return reply(await addProjectRelease(resolved.actor!, projectId, release, isUploadedFile(file) ? file : null));
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  if (body.action === "addFix") return reply(await addProjectFix(resolved.actor!, projectId, body.fix));
  if (body.action === "delete") {
    const id = typeof body.id === "string" ? body.id.trim().slice(0, 140) : "";
    if (!id) return NextResponse.json({ error: "MISSING_ID" }, { status: 400 });
    return reply(await deleteProjectUpdate(resolved.actor!, projectId, body.kind, id));
  }
  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}

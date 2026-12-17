import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth/server-actor";
import { listLabelPrefix } from "@/lib/crm/lead-actions";
import { convertLeadToClient } from "@/lib/crm/lead-convert-server";
import { readLeadLists } from "@/lib/crm/lead-store";
import { he } from "@/lib/i18n/he";
import type { MessageKey } from "@/lib/i18n/types";

export const dynamic = "force-dynamic";

/**
 * "הפיכה ללקוח" — multipart form: businessId, payload (JSON of the wizard), file (optional
 * quote). Only for those who may manage leads.
 */
export async function POST(request: Request, context: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await context.params;
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "INVALID_FORM" }, { status: 400 });
  const businessId = String(form.get("businessId") ?? "").trim();
  if (!businessId) return NextResponse.json({ error: "MISSING_BUSINESS" }, { status: 400 });
  const resolved = await requireActor(request, businessId);
  if ("error" in resolved && resolved.error) return resolved.error;
  const actor = resolved.actor!;

  let payload: unknown = null;
  try {
    payload = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    return NextResponse.json({ error: "INVALID_FORM" }, { status: 400 });
  }
  const file = form.get("file");
  const lists = await readLeadLists(actor.businessId);
  const typeLabel = (typeId: string) => {
    const item = lists.actionTypes.find((entry) => entry.id === typeId);
    return item?.label || he[`${listLabelPrefix("actionTypes")}.${typeId}` as MessageKey] || typeId;
  };
  const result = await convertLeadToClient(actor, leadId, payload, file instanceof File ? file : null, typeLabel);
  if (!result.ok) {
    // SIMILAR_CLIENTS carries the matches; ALREADY_CONVERTED the client id.
    return NextResponse.json({ error: result.error, matches: result.matches, clientId: result.clientId }, { status: result.status });
  }
  return NextResponse.json(result);
}

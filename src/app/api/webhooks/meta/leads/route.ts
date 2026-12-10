import { NextResponse } from "next/server";
import { upsertMetaLead } from "@/lib/crm/lead-write";
import { fetchMetaLead, metaConfig, parseLeadgenChanges, verifyMetaSignature } from "@/lib/crm/meta";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Meta webhook verification handshake (done once when the webhook is set up). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  const { verifyToken } = metaConfig();
  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
}

/** New lead from a Facebook / Instagram lead form. */
export async function POST(request: Request) {
  const config = metaConfig();
  const raw = await request.text();

  if (!config.appSecret || !verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), config.appSecret)) {
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 401 });
  }
  if (!config.businessId || !config.pageAccessToken) {
    console.error("[meta-leads] META_LEADS_BUSINESS_ID / META_PAGE_ACCESS_TOKEN not configured");
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const changes = parseLeadgenChanges(payload);
  let saved = 0;
  for (const change of changes) {
    const lead = await fetchMetaLead(change, config.pageAccessToken);
    if (lead.fetchError) console.error("[meta-leads] could not load lead details", change.leadgenId, lead.fetchError);
    try {
      await upsertMetaLead(config.businessId, lead);
      saved += 1;
    } catch (error) {
      console.error("[meta-leads] save failed", change.leadgenId, error);
      // Non-200 makes Meta retry later, so the lead is not lost.
      return NextResponse.json({ error: "SAVE_FAILED" }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true, received: changes.length, saved });
}

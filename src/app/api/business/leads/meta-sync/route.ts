import { NextResponse } from "next/server";
import { canManageLeads, listMetaLeadsMissingDetails, upsertMetaLead } from "@/lib/crm/lead-write";
import { fetchMetaLead, fetchRecentPageLeads, metaConfig, metaConfigStatus, subscribePageToLeads } from "@/lib/crm/meta";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Connection status for the leads page (no secrets are returned). */
export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  if (!canManageLeads(resolved.actor)) return failure({ error: "FORBIDDEN", status: 403 });
  const status = metaConfigStatus();
  return NextResponse.json({
    data: {
      ...status,
      businessId: undefined,
      connectedToThisBusiness: status.businessId === resolved.actor.businessId,
    },
  });
}

/**
 * Manual sync: retries leads saved without details and imports recent leads
 * from the page's lead forms (anything already saved is skipped).
 */
export async function POST(request: Request) {
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const actor = resolved.actor;
  if (!canManageLeads(actor)) return failure({ error: "FORBIDDEN", status: 403 });
  const config = metaConfig();
  if (!config.pageAccessToken || config.businessId !== actor.businessId) {
    return failure({ error: "META_NOT_CONFIGURED", status: 400 });
  }
  const days = Math.min(Math.max(Number(resolved.body.days) || 30, 1), 90);

  // Make sure the Page sends new leads to our webhook (idempotent).
  let subscribed = false;
  let subscribeError: string | null = null;
  if (config.pageId) {
    try {
      subscribed = await subscribePageToLeads(config.pageAccessToken);
    } catch (error) {
      subscribeError = error instanceof Error ? error.message : "SUBSCRIBE_FAILED";
    }
  }

  let repaired = 0;
  for (const item of await listMetaLeadsMissingDetails(actor.businessId)) {
    const lead = await fetchMetaLead(
      { leadgenId: item.leadgenId, pageId: item.pageId, formId: null, adId: null, createdTime: null },
      config.pageAccessToken,
    );
    if (!lead.fetchError && (await upsertMetaLead(actor.businessId, lead)).filled) repaired += 1;
  }

  let imported = 0;
  let scanned = 0;
  try {
    const recent = await fetchRecentPageLeads(config.pageAccessToken, days);
    scanned = recent.length;
    for (const lead of recent) {
      if ((await upsertMetaLead(actor.businessId, lead)).created) imported += 1;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "META_SYNC_FAILED";
    return NextResponse.json({ error: "META_SYNC_FAILED", message, repaired, subscribed, subscribeError }, { status: 502 });
  }

  return NextResponse.json({ ok: true, imported, repaired, scanned, subscribed, subscribeError });
}

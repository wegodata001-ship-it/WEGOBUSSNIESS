import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMetaLead } from "@/lib/crm/lead-write";
import type { LeadField } from "@/types/lead";

/**
 * Meta (Facebook / Instagram) Lead Ads integration.
 *
 * Flow: Meta calls our webhook with only the lead id (`leadgen_id`), then we
 * read the lead's answers from the Graph API with a Page access token.
 *
 * Environment (server only):
 *   META_VERIFY_TOKEN        any random string; the same value is typed in the Meta app webhook settings
 *   META_APP_SECRET          Meta app → Settings → Basic → App secret (used to verify webhook signatures)
 *   META_PAGE_ACCESS_TOKEN   token of the business "System User" (recommended, never expires) or a
 *                            long-lived Page token; needs leads_retrieval, pages_show_list,
 *                            pages_read_engagement, pages_manage_metadata, pages_manage_ads
 *   META_PAGE_ID             id of the Facebook Page that runs the lead ads
 *   META_LEADS_BUSINESS_ID   Firestore business id the leads go to (the office business)
 *   META_GRAPH_VERSION       optional, e.g. v23.0
 */

export function metaConfig() {
  const read = (name: string) => (process.env[name] ?? "").trim();
  return {
    verifyToken: read("META_VERIFY_TOKEN"),
    appSecret: read("META_APP_SECRET"),
    pageAccessToken: read("META_PAGE_ACCESS_TOKEN"),
    businessId: read("META_LEADS_BUSINESS_ID"),
    pageId: read("META_PAGE_ID"),
    graphVersion: read("META_GRAPH_VERSION") || "v23.0",
  };
}

export function metaConfigStatus() {
  const config = metaConfig();
  return {
    verifyToken: Boolean(config.verifyToken),
    appSecret: Boolean(config.appSecret),
    pageAccessToken: Boolean(config.pageAccessToken),
    businessId: config.businessId || null,
    pageId: Boolean(config.pageId),
    ready: Boolean(config.verifyToken && config.appSecret && config.pageAccessToken && config.businessId),
  };
}

/** Checks the X-Hub-Signature-256 header Meta sends with every webhook POST. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header || !appSecret) return false;
  const [scheme, signature] = header.split("=");
  if (scheme !== "sha256" || !signature) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const left = Buffer.from(signature, "hex");
  const right = Buffer.from(expected, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export type LeadgenChange = {
  leadgenId: string;
  pageId: string | null;
  formId: string | null;
  adId: string | null;
  createdTime: Date | null;
};

/** Pulls the `leadgen` changes out of a webhook payload. */
export function parseLeadgenChanges(payload: unknown): LeadgenChange[] {
  if (!payload || typeof payload !== "object") return [];
  const body = payload as { object?: unknown; entry?: unknown };
  if (body.object !== "page" || !Array.isArray(body.entry)) return [];
  const result: LeadgenChange[] = [];
  for (const entry of body.entry) {
    const changes = (entry as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const item = change as { field?: unknown; value?: Record<string, unknown> };
      if (item.field !== "leadgen" || !item.value) continue;
      const value = item.value;
      const leadgenId = idString(value.leadgen_id);
      if (!leadgenId) continue;
      const created = typeof value.created_time === "number" ? new Date(value.created_time * 1000) : null;
      result.push({
        leadgenId,
        pageId: idString(value.page_id) || idString((entry as { id?: unknown }).id) || null,
        formId: idString(value.form_id) || null,
        adId: idString(value.ad_id) || null,
        createdTime: created && !Number.isNaN(created.getTime()) ? created : null,
      });
    }
  }
  return result;
}

function idString(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

const NAME_KEYS = ["full_name", "name", "שם_מלא", "שם", "الاسم_الكامل", "الاسم"];
const FIRST_NAME_KEYS = ["first_name", "שם_פרטי"];
const LAST_NAME_KEYS = ["last_name", "שם_משפחה"];
const PHONE_KEYS = ["phone_number", "phone", "mobile", "טלפון", "מספר_טלפון", "رقم_الهاتف", "الهاتف"];
const EMAIL_KEYS = ["email", "אימייל", "מייל", "البريد_الإلكتروني"];

type GraphField = { name?: unknown; values?: unknown };

/** Maps Meta's `field_data` answers to name / phone / email + the rest as extra fields. */
export function mapFieldData(fieldData: unknown) {
  const answers: LeadField[] = [];
  if (Array.isArray(fieldData)) {
    for (const raw of fieldData as GraphField[]) {
      const name = typeof raw?.name === "string" ? raw.name : "";
      const values = Array.isArray(raw?.values) ? raw.values.filter((v): v is string => typeof v === "string") : [];
      if (name) answers.push({ name, value: values.join(", ") });
    }
  }
  const key = (field: LeadField) => field.name.trim().toLowerCase().replace(/\s+/g, "_");
  const pick = (keys: string[]) => answers.find((field) => keys.includes(key(field)))?.value ?? "";

  const first = pick(FIRST_NAME_KEYS);
  const last = pick(LAST_NAME_KEYS);
  const name = pick(NAME_KEYS) || [first, last].filter(Boolean).join(" ");
  const phone = pick(PHONE_KEYS);
  const email = pick(EMAIL_KEYS);
  const used = new Set([...NAME_KEYS, ...FIRST_NAME_KEYS, ...LAST_NAME_KEYS, ...PHONE_KEYS, ...EMAIL_KEYS]);
  const extraFields = answers.filter((field) => !used.has(key(field)) && field.value);
  return { name, phone, email, extraFields };
}

async function graphGet<T>(path: string, params: Record<string, string>, token: string): Promise<T> {
  const { graphVersion } = metaConfig();
  const url = new URL(`https://graph.facebook.com/${graphVersion}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("access_token", token);
  const response = await fetch(url, { cache: "no-store" });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
  if (!response.ok || payload.error) {
    const message = payload.error?.message || `HTTP ${response.status}`;
    throw new Error(`META_GRAPH_ERROR: ${message}`);
  }
  return payload;
}

type GraphLead = {
  id: string;
  created_time?: string;
  field_data?: unknown;
  ad_id?: string;
  ad_name?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string;
};

async function graphPost<T>(path: string, params: Record<string, string>, token: string): Promise<T> {
  const { graphVersion } = metaConfig();
  const body = new URLSearchParams({ ...params, access_token: token });
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${path}`, { method: "POST", body, cache: "no-store" });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok || payload.error) throw new Error(`META_GRAPH_ERROR: ${payload.error?.message || `HTTP ${response.status}`}`);
  return payload;
}

let cachedPageToken: { source: string; token: string; at: number } | null = null;

/**
 * The configured token may be a System User token (recommended) or a Page token.
 * Page-level calls need a Page token, so when META_PAGE_ID is set we ask Meta for
 * the Page's own token with the configured one. Falls back to the configured token.
 */
export async function resolvePageToken(configured: string) {
  const { pageId } = metaConfig();
  if (!pageId) return configured;
  if (cachedPageToken && cachedPageToken.source === configured && Date.now() - cachedPageToken.at < 30 * 60 * 1000) {
    return cachedPageToken.token;
  }
  try {
    const page = await graphGet<{ access_token?: string }>(pageId, { fields: "access_token" }, configured);
    const token = page.access_token || configured;
    cachedPageToken = { source: configured, token, at: Date.now() };
    return token;
  } catch {
    return configured;
  }
}

/** Connects the Page to our app so Meta sends `leadgen` webhooks for it. Safe to call again. */
export async function subscribePageToLeads(configured: string) {
  const { pageId } = metaConfig();
  if (!pageId) throw new Error("META_PAGE_ID_MISSING");
  const token = await resolvePageToken(configured);
  await graphPost<{ success?: boolean }>(`${pageId}/subscribed_apps`, { subscribed_fields: "leadgen" }, token);
  return true;
}

const formNameCache = new Map<string, string>();

async function formName(formId: string | null, token: string) {
  if (!formId) return "";
  if (formNameCache.has(formId)) return formNameCache.get(formId)!;
  try {
    const form = await graphGet<{ name?: string }>(formId, { fields: "name" }, token);
    const name = form.name ?? "";
    formNameCache.set(formId, name);
    return name;
  } catch {
    return "";
  }
}

function fromGraphLead(lead: GraphLead, change: Partial<LeadgenChange>, form: string): IncomingMetaLead {
  const mapped = mapFieldData(lead.field_data);
  const created = lead.created_time ? new Date(lead.created_time) : change.createdTime ?? null;
  return {
    leadgenId: lead.id,
    pageId: change.pageId ?? null,
    formId: lead.form_id ?? change.formId ?? null,
    adId: lead.ad_id ?? change.adId ?? null,
    createdTime: created && !Number.isNaN(created.getTime()) ? created : null,
    name: mapped.name,
    phone: mapped.phone,
    email: mapped.email,
    campaignName: lead.campaign_name ?? "",
    adName: lead.ad_name ?? "",
    formName: form,
    metaPlatform: normalizePlatform(lead.platform),
    extraFields: mapped.extraFields,
    fetchError: null,
  };
}

const LEAD_FIELDS = "id,created_time,field_data,ad_id,ad_name,campaign_name,form_id,platform";

/** Meta returns "fb" / "ig" (sometimes longer names); normalise for display. */
export function normalizePlatform(value: string | undefined) {
  const v = (value ?? "").toLowerCase();
  if (v === "ig" || v.includes("instagram")) return "instagram";
  if (v === "fb" || v.includes("facebook") || v === "messenger") return "facebook";
  return "";
}

/**
 * Loads a lead's answers from the Graph API. Never throws: on failure it
 * returns a placeholder (with fetchError) so the lead is still saved.
 */
export async function fetchMetaLead(change: LeadgenChange, configuredToken: string): Promise<IncomingMetaLead> {
  try {
    const token = await resolvePageToken(configuredToken);
    const lead = await graphGet<GraphLead>(change.leadgenId, { fields: LEAD_FIELDS }, token);
    return fromGraphLead(lead, change, await formName(lead.form_id ?? change.formId, token));
  } catch (error) {
    return {
      leadgenId: change.leadgenId,
      pageId: change.pageId,
      formId: change.formId,
      adId: change.adId,
      createdTime: change.createdTime,
      name: "",
      phone: "",
      email: "",
      campaignName: "",
      adName: "",
      formName: "",
      metaPlatform: "",
      extraFields: [],
      fetchError: error instanceof Error ? error.message.slice(0, 300) : "META_FETCH_FAILED",
    };
  }
}

/**
 * Back-fill: reads the page's lead forms and their recent leads (e.g. leads that
 * came in before the webhook was connected). `sinceDays` limits how far back.
 */
export async function fetchRecentPageLeads(configuredToken: string, sinceDays = 30, maxLeads = 500) {
  const since = Math.floor((Date.now() - sinceDays * 24 * 60 * 60 * 1000) / 1000);
  const token = await resolvePageToken(configuredToken);
  const configuredPageId = metaConfig().pageId;
  const page = configuredPageId ? { id: configuredPageId } : await graphGet<{ id: string }>("me", { fields: "id" }, token);
  const forms = await graphGet<{ data?: Array<{ id: string; name?: string }> }>(
    `${page.id}/leadgen_forms`,
    { fields: "id,name", limit: "100" },
    token,
  );
  const result: IncomingMetaLead[] = [];
  for (const form of forms.data ?? []) {
    let after: string | undefined;
    do {
      const params: Record<string, string> = {
        fields: LEAD_FIELDS,
        limit: "100",
        filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]),
      };
      if (after) params.after = after;
      const batch = await graphGet<{ data?: GraphLead[]; paging?: { cursors?: { after?: string }; next?: string } }>(
        `${form.id}/leads`,
        params,
        token,
      );
      for (const lead of batch.data ?? []) {
        result.push(fromGraphLead(lead, { pageId: page.id, formId: form.id }, form.name ?? ""));
        if (result.length >= maxLeads) return result;
      }
      after = batch.paging?.next ? batch.paging.cursors?.after : undefined;
    } while (after);
  }
  return result;
}

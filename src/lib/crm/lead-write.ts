import { writeActivity } from "@/lib/admin/activity";
import { notifyEmployees, notifyManagers } from "@/lib/admin/notify";
import type { ServerActor } from "@/lib/auth/server-actor";
import { DEFAULT_ACTION_TYPE_ID, findListItem, legacyActionFor } from "@/lib/crm/lead-actions";
import { cancelOpenStepsOnClose, closeDueCallActions, planLeadAction, serializeAction } from "@/lib/crm/lead-actions-server";
import { applyCallOutcome, isClosedStatus, normalizePhone, toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import {
  actorName,
  addLeadActivity,
  canManageLeads,
  canUseLeads,
  canViewAllLeads,
  canWorkLead,
  listActionsOfLead,
  readLeadLists,
  refreshLeadNextStep,
} from "@/lib/crm/lead-store";
import { getAdminDb } from "@/lib/firebase/admin";
import { leadActionsPath, leadActivityPath, leadDocPath, leadsPath, meetingDocPath } from "@/lib/firebase/paths";
import {
  CALL_OUTCOMES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  type CallOutcome,
  type Lead,
  type LeadField,
  type LeadLists,
  type LeadSource,
  type LeadStatus,
} from "@/types/lead";

export { canManageLeads, canUseLeads, canViewAllLeads };

type Failure = { ok: false; error: string; status: number };
type Result<T> = { ok: true } & T;

const fail = (error: string, status: number): Failure => ({ ok: false, error, status });

// ---------------------------------------------------------------- helpers

function text(value: unknown, max = 2000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** A category / industry id from the request: must be in the list ("" / null = none). */
function listValue(lists: LeadLists, list: "categories" | "industries" | "lostReasons", value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  return findListItem(lists, list, value.trim()) ? value.trim() : undefined;
}

/** "שווי משוער": a number ≥ 0, "" / null = none, anything else = unchanged. */
export function estimatedValue(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(/[,\s₪]/g, "")) : Number.NaN;
  if (!Number.isFinite(number) || number < 0) return undefined;
  return Math.round(Math.min(number, 1e10) * 100) / 100;
}

/** JSON-safe lead (dates as ISO strings). */
export function serializeLead(lead: Lead) {
  const iso = (date: Date | null) => (date ? date.toISOString() : null);
  return {
    ...lead,
    lastCallAt: iso(lead.lastCallAt),
    convertedAt: iso(lead.convertedAt),
    nextFollowUpAt: iso(lead.nextFollowUpAt),
    createdAt: iso(lead.createdAt),
    updatedAt: iso(lead.updatedAt),
  };
}

// ---------------------------------------------------------------- reads

export async function listLeadsForActor(actor: ServerActor): Promise<Result<{ leads: Lead[] }> | Failure> {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const collection = db.collection(leadsPath(actor.businessId));
  if (canViewAllLeads(actor)) {
    const snap = await collection.get();
    return { ok: true, leads: snap.docs.map((doc) => toLead(doc.id, doc.data())) };
  }
  if (!actor.employeeId) return { ok: true, leads: [] };
  const snap = await collection.where("assignedEmployeeId", "==", actor.employeeId).get();
  return { ok: true, leads: snap.docs.map((doc) => toLead(doc.id, doc.data())) };
}

export async function getLeadWithActivity(actor: ServerActor, leadId: string) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const snap = await db.doc(leadDocPath(actor.businessId, leadId)).get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const lead = toLead(snap.id, snap.data()!);
  if (!canWorkLead(actor, lead)) return fail("FORBIDDEN", 403);
  const [activitySnap, actions] = await Promise.all([
    db.collection(leadActivityPath(actor.businessId, leadId)).orderBy("createdAt", "desc").limit(200).get(),
    listActionsOfLead(actor.businessId, leadId),
  ]);
  const legacy = legacyActionFor(lead);
  return {
    ok: true as const,
    lead,
    activity: activitySnap.docs.map((doc) => toLeadActivity(doc.id, doc.data())),
    actions: (legacy ? [...actions, legacy] : actions).map(serializeAction),
  };
}

// ---------------------------------------------------------------- writes

export async function createLead(actor: ServerActor, body: Record<string, unknown>) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const name = text(body.name, 200);
  const phone = text(body.phone, 40);
  if (!name && !phone) return fail("NAME_OR_PHONE_REQUIRED", 400);

  const manager = canManageLeads(actor);
  const requestedAssignee = text(body.assignedEmployeeId, 200) || null;
  // Employees can add leads, but they are always assigned to themselves.
  const assignedEmployeeId = manager ? requestedAssignee : actor.employeeId;
  const source = LEAD_SOURCES.includes(body.source as LeadSource) ? (body.source as LeadSource) : "PHONE";
  const lists = await readLeadLists(actor.businessId);
  const now = new Date();
  const ref = getAdminDb().collection(leadsPath(actor.businessId)).doc();
  await ref.set({
    businessId: actor.businessId,
    name,
    phone,
    phoneNormalized: normalizePhone(phone),
    email: text(body.email, 200),
    source,
    status: "NEW",
    interest: text(body.interest, 300),
    notes: text(body.notes),
    assignedEmployeeId,
    categoryId: listValue(lists, "categories", body.categoryId) ?? null,
    industryId: listValue(lists, "industries", body.industryId) ?? null,
    estimatedValue: estimatedValue(body.estimatedValue) ?? null,
    metaLeadId: null,
    metaPageId: null,
    metaFormId: null,
    campaignName: text(body.campaignName, 200),
    adName: "",
    formName: "",
    extraFields: [],
    callCount: 0,
    unreachedCount: 0,
    lastCallAt: null,
    lastCallOutcome: null,
    nextFollowUpAt: null,
    lostReason: "",
    createdByUserId: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  await addLeadActivity(actor.businessId, ref.id, {
    type: "CREATED",
    note: "",
    byUserId: actor.uid,
    byName: await actorName(actor),
    at: now,
  });
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "createLead",
    entityType: "lead",
    entityId: ref.id,
    message: `נוסף ליד: ${name || phone}`,
  });
  if (assignedEmployeeId && assignedEmployeeId !== actor.employeeId) {
    await notifyLeadAssigned(actor.businessId, ref.id, assignedEmployeeId, name || phone).catch(() => undefined);
  }
  return { ok: true as const, id: ref.id };
}

export async function updateLead(actor: ServerActor, leadId: string, body: Record<string, unknown>) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const ref = db.doc(leadDocPath(actor.businessId, leadId));
  const snap = await ref.get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const lead = toLead(snap.id, snap.data()!);
  if (!canWorkLead(actor, lead)) return fail("FORBIDDEN", 403);

  const manager = canManageLeads(actor);
  const now = new Date();
  const patch: Record<string, unknown> = { updatedAt: now };
  const byName = await actorName(actor);

  for (const [key, max] of [["name", 200], ["email", 200], ["interest", 300], ["notes", 4000], ["lostReason", 500]] as const) {
    if (typeof body[key] === "string") patch[key] = text(body[key], max);
  }
  if (typeof body.phone === "string") {
    patch.phone = text(body.phone, 40);
    patch.phoneNormalized = normalizePhone(patch.phone as string);
  }
  if (LEAD_SOURCES.includes(body.source as LeadSource)) patch.source = body.source;

  if (body.categoryId !== undefined || body.industryId !== undefined || body.lostReasonId !== undefined) {
    const lists = await readLeadLists(actor.businessId, db);
    const category = listValue(lists, "categories", body.categoryId);
    const industry = listValue(lists, "industries", body.industryId);
    const lostReason = listValue(lists, "lostReasons", body.lostReasonId);
    if (category !== undefined) patch.categoryId = category;
    if (industry !== undefined) patch.industryId = industry;
    if (lostReason !== undefined) patch.lostReasonId = lostReason;
  }
  const value = estimatedValue(body.estimatedValue);
  if (value !== undefined) patch.estimatedValue = value;

  // The follow-up time is set through follow-up actions now; the old field is still accepted
  // for a lead that has no actions yet.
  const followUp = optionalDate(body.nextFollowUpAt);
  if (followUp !== undefined && !lead.nextActionId) patch.nextFollowUpAt = followUp;

  let statusChanged: LeadStatus | null = null;
  if (LEAD_STATUSES.includes(body.status as LeadStatus) && body.status !== lead.status) {
    statusChanged = body.status as LeadStatus;
    patch.status = statusChanged;
    if (isClosedStatus(statusChanged)) patch.nextFollowUpAt = null;
  }

  let assignedTo: string | null | undefined;
  if (body.assignedEmployeeId !== undefined && manager) {
    assignedTo = text(body.assignedEmployeeId, 200) || null;
    if (assignedTo !== lead.assignedEmployeeId) patch.assignedEmployeeId = assignedTo;
    else assignedTo = undefined;
  }

  await ref.set(patch, { merge: true });

  if (statusChanged) {
    await addLeadActivity(actor.businessId, leadId, { type: "STATUS", status: statusChanged, byUserId: actor.uid, byName, at: now });
    if (isClosedStatus(statusChanged)) {
      await cancelOpenStepsOnClose(actor, leadId, now);
      if (lead.nextActionId) await refreshLeadNextStep(actor.businessId, leadId, now);
    }
  }
  if (assignedTo !== undefined) {
    await addLeadActivity(actor.businessId, leadId, { type: "ASSIGN", note: assignedTo ?? "", byUserId: actor.uid, byName, at: now });
    if (assignedTo && assignedTo !== actor.employeeId) {
      await notifyLeadAssigned(actor.businessId, leadId, assignedTo, lead.name || lead.phone).catch(() => undefined);
    }
  }
  return { ok: true as const, id: leadId };
}

export async function logLeadCall(actor: ServerActor, leadId: string, body: Record<string, unknown>) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const outcome = CALL_OUTCOMES.includes(body.outcome as CallOutcome) ? (body.outcome as CallOutcome) : null;
  if (!outcome) return fail("INVALID_OUTCOME", 400);
  const db = getAdminDb();
  const ref = db.doc(leadDocPath(actor.businessId, leadId));
  const now = new Date();
  const byName = await actorName(actor);

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return fail("NOT_FOUND", 404);
    const lead = toLead(snap.id, snap.data()!);
    if (!canWorkLead(actor, lead)) return fail("FORBIDDEN", 403);
    const nextStatus = LEAD_STATUSES.includes(body.nextStatus as LeadStatus) ? (body.nextStatus as LeadStatus) : null;
    const followUpAt = optionalDate(body.followUpAt) ?? null;
    const change = applyCallOutcome(lead, { outcome, now, nextStatus, followUpAt });
    tx.set(ref, { ...change, updatedAt: now }, { merge: true });
    return { ok: true as const, change, lead };
  });
  if (!result.ok) return result;

  const note = text(body.note);
  await addLeadActivity(actor.businessId, leadId, {
    type: "CALL",
    outcome,
    status: result.change.status,
    note,
    byUserId: actor.uid,
    byName,
    at: now,
  });
  if (result.change.status !== result.lead.status && isClosedStatus(result.change.status)) {
    await addLeadActivity(actor.businessId, leadId, { type: "STATUS", status: result.change.status, byUserId: actor.uid, byName, at: now });
  }

  // The call closes the call step it was made for (or the call steps that were due).
  const afterCall: Lead = { ...result.lead, ...result.change, nextFollowUpAt: null, nextActionId: null };
  const actionId = typeof body.actionId === "string" && body.actionId && !body.actionId.startsWith("legacy-") ? body.actionId : null;
  await closeDueCallActions(actor, afterCall, { actionId, note, now, byName });

  // Next step: the one chosen in the form; otherwise, when the lead was not reached, the
  // automatic callback becomes a planned "call".
  let nextError: string | null = null;
  if (isClosedStatus(result.change.status)) {
    await cancelOpenStepsOnClose(actor, leadId, now);
  } else if (body.nextStep && typeof body.nextStep === "object") {
    const planned = await planLeadAction(actor, afterCall, body.nextStep, { now, byName });
    if (!planned.ok) nextError = planned.error;
  } else if (result.change.nextFollowUpAt && (body.followUpAt || !(await listActionsOfLead(actor.businessId, leadId)).some((action) => action.status === "PLANNED"))) {
    await planLeadAction(actor, afterCall, { typeId: DEFAULT_ACTION_TYPE_ID, at: result.change.nextFollowUpAt.toISOString() }, { now, byName });
  }
  const fields = await refreshLeadNextStep(actor.businessId, leadId, now);
  return {
    ok: true as const,
    id: leadId,
    status: result.change.status,
    nextFollowUpAt: fields.nextFollowUpAt?.toISOString() ?? null,
    nextError,
  };
}

export async function addLeadNote(actor: ServerActor, leadId: string, body: Record<string, unknown>) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const note = text(body.note);
  if (!note) return fail("EMPTY_NOTE", 400);
  const db = getAdminDb();
  const snap = await db.doc(leadDocPath(actor.businessId, leadId)).get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  if (!canWorkLead(actor, toLead(snap.id, snap.data()!))) return fail("FORBIDDEN", 403);
  const now = new Date();
  await addLeadActivity(actor.businessId, leadId, { type: "NOTE", note, byUserId: actor.uid, byName: await actorName(actor), at: now });
  await snap.ref.set({ updatedAt: now }, { merge: true });
  return { ok: true as const, id: leadId };
}

export async function deleteLead(actor: ServerActor, leadId: string) {
  if (!canManageLeads(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const ref = db.doc(leadDocPath(actor.businessId, leadId));
  const snap = await ref.get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const [activity, actions] = await Promise.all([
    db.collection(leadActivityPath(actor.businessId, leadId)).get(),
    db.collection(leadActionsPath(actor.businessId)).where("leadId", "==", leadId).get(),
  ]);
  const batch = db.batch();
  activity.docs.forEach((doc) => batch.delete(doc.ref));
  actions.docs.forEach((doc) => {
    batch.delete(doc.ref);
    // A planned meeting of the deleted lead is cancelled in the calendar (kept for the record).
    const meetingId = doc.data().meetingId;
    if (typeof meetingId === "string" && meetingId && doc.data().status === "PLANNED") {
      batch.set(db.doc(meetingDocPath(actor.businessId, meetingId)), { status: "CANCELLED", updatedAt: new Date() }, { merge: true });
    }
  });
  batch.delete(ref);
  await batch.commit();
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "deleteLead",
    entityType: "lead",
    entityId: leadId,
    message: `נמחק ליד: ${snap.data()?.name || snap.data()?.phone || leadId}`,
  });
  return { ok: true as const, id: leadId };
}

async function notifyLeadAssigned(businessId: string, leadId: string, employeeId: string, label: string) {
  await notifyEmployees({
    businessId,
    employeeIds: [employeeId],
    type: "lead.assigned",
    title: "ליד חדש שויך אליך",
    body: label,
    href: `/leads?leadId=${encodeURIComponent(leadId)}`,
    entityType: "lead",
    entityId: leadId,
    channels: { inApp: true },
  });
}

// ---------------------------------------------------------------- Meta Lead Ads

export type IncomingMetaLead = {
  leadgenId: string;
  pageId: string | null;
  formId: string | null;
  adId: string | null;
  createdTime: Date | null;
  name: string;
  phone: string;
  email: string;
  campaignName: string;
  adName: string;
  formName: string;
  metaPlatform?: string;
  extraFields: LeadField[];
  /** Set when the lead details could not be loaded from Meta (kept so no lead is lost). */
  fetchError?: string | null;
};

export function metaLeadDocId(leadgenId: string) {
  return `meta_${leadgenId.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

function metaDetails(incoming: IncomingMetaLead) {
  return {
    name: incoming.name || (incoming.fetchError ? "ליד מ-Meta (ממתין לפרטים)" : ""),
    phone: incoming.phone,
    phoneNormalized: normalizePhone(incoming.phone),
    email: incoming.email,
    metaPageId: incoming.pageId,
    metaFormId: incoming.formId,
    metaAdId: incoming.adId,
    campaignName: incoming.campaignName,
    adName: incoming.adName,
    formName: incoming.formName,
    metaPlatform: incoming.metaPlatform ?? "",
    extraFields: incoming.extraFields,
    metaCreatedAt: incoming.createdTime,
    metaFetchError: incoming.fetchError ?? null,
  };
}

/**
 * Idempotent: the same Meta lead id always maps to the same document.
 * A lead saved earlier without details (Meta API error) is filled in when the
 * details arrive later; anything the team already did on the lead is kept.
 */
export async function upsertMetaLead(businessId: string, incoming: IncomingMetaLead) {
  const db = getAdminDb();
  const id = metaLeadDocId(incoming.leadgenId);
  const ref = db.doc(leadDocPath(businessId, id));
  const now = new Date();

  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const hadError = Boolean(snap.data()?.metaFetchError);
      if (hadError && !incoming.fetchError) {
        tx.set(ref, { ...metaDetails(incoming), updatedAt: now }, { merge: true });
        return "filled" as const;
      }
      return "exists" as const;
    }
    tx.set(ref, {
      businessId,
      ...metaDetails(incoming),
      source: "META",
      status: "NEW",
      interest: "",
      notes: "",
      assignedEmployeeId: null,
      metaLeadId: incoming.leadgenId,
      callCount: 0,
      unreachedCount: 0,
      lastCallAt: null,
      lastCallOutcome: null,
      nextFollowUpAt: null,
      lostReason: "",
      createdByUserId: null,
      createdAt: incoming.createdTime ?? now,
      updatedAt: now,
    });
    return "created" as const;
  });

  if (outcome === "created") {
    await addLeadActivity(businessId, id, {
      type: "CREATED",
      note: [incoming.campaignName, incoming.formName].filter(Boolean).join(" · "),
      byUserId: null,
      byName: "Meta",
      at: now,
    });
    await notifyManagers({
      businessId,
      type: "lead.new",
      title: incoming.metaPlatform === "instagram" ? "ליד חדש מאינסטגרם" : incoming.metaPlatform === "facebook" ? "ליד חדש מפייסבוק" : "ליד חדש מפייסבוק / אינסטגרם",
      body: [incoming.name, incoming.phone, incoming.campaignName].filter(Boolean).join(" · ") || incoming.leadgenId,
      href: `/leads?leadId=${encodeURIComponent(id)}`,
      entityType: "lead",
      entityId: id,
      dedupeKey: `lead.new:${id}`,
    }).catch(() => undefined);
  }
  return { id, created: outcome === "created", filled: outcome === "filled" };
}

/** Meta leads saved without details, to retry loading them. */
export async function listMetaLeadsMissingDetails(businessId: string, limit = 50) {
  const snap = await getAdminDb()
    .collection(leadsPath(businessId))
    .where("metaFetchError", "!=", null)
    .limit(limit)
    .get();
  return snap.docs
    .map((doc) => ({ id: doc.id, leadgenId: String(doc.data().metaLeadId ?? ""), pageId: (doc.data().metaPageId as string | null) ?? null }))
    .filter((item) => item.leadgenId);
}

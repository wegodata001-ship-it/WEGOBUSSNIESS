/**
 * Follow-up actions of leads: create / done / cancel / change, the agenda, and the
 * business lead lists. Meeting-type actions are also meetings in the meetings module.
 */
import { randomUUID } from "node:crypto";
import { upsertMeeting } from "@/lib/admin/meeting-write";
import { dateTimeInZone } from "@/lib/admin/meeting-time";
import type { ServerActor } from "@/lib/auth/server-actor";
import {
  applyLeadListOp,
  isLegacyActionId,
  isMeetingKind,
  legacyActionFor,
  readActionInput,
  readLeadListOp,
  sanitizeLeadLists,
  toLeadAction,
  type ActionInput,
} from "@/lib/crm/lead-actions";
import { toLead } from "@/lib/crm/lead-rules";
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
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { businessDocPath, leadActionDocPath, leadActionsPath, leadDocPath, leadListsDocPath, leadsPath } from "@/lib/firebase/paths";
import { CLOSED_LEAD_STATUSES, type Lead, type LeadAction, type LeadActionKind, type LeadListName } from "@/types/lead";

export { canManageLeads, canViewAllLeads };

type Failure = { ok: false; error: string; status: number };
const fail = (error: string, status: number): Failure => ({ ok: false, error, status });

/** Statuses a planned meeting moves the lead to (it is "in handling" before the meeting). */
const BEFORE_MEETING = ["NEW", "NO_ANSWER", "FOLLOW_UP", "INTERESTED"] as const;

async function businessTimezone(businessId: string) {
  const snap = await getAdminDb().doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  return typeof zone === "string" && zone ? zone : DEFAULT_TIMEZONE;
}

export function serializeAction(action: LeadAction) {
  const iso = (date: Date | null) => (date ? date.toISOString() : null);
  return {
    ...action,
    at: iso(action.at),
    doneAt: iso(action.doneAt),
    createdAt: iso(action.createdAt),
    updatedAt: iso(action.updatedAt),
  };
}

async function loadWorkableLead(actor: ServerActor, leadId: string): Promise<{ ok: true; lead: Lead } | Failure> {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  const snap = await getAdminDb().doc(leadDocPath(actor.businessId, leadId)).get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const lead = toLead(snap.id, snap.data()!);
  if (!canWorkLead(actor, lead)) return fail("FORBIDDEN", 403);
  return { ok: true, lead };
}

// ---------------------------------------------------------------- meetings

function meetingLocation(kind: LeadActionKind, location: string) {
  if (kind === "MEETING_OFFICE") return location || "משרד";
  if (kind === "MEETING_ZOOM") return location || "Zoom";
  return location || "אצל לקוח";
}

async function writeLeadMeeting(input: {
  actor: ServerActor;
  lead: Lead;
  actionId: string;
  meetingId: string | null;
  kind: LeadActionKind;
  action: ActionInput;
  status?: "SCHEDULED" | "CANCELLED" | "COMPLETED";
  timezone: string;
}) {
  const start = dateTimeInZone(input.action.at, input.timezone) ?? { date: "", time: "" };
  const end = dateTimeInZone(new Date(input.action.at.getTime() + input.action.durationMinutes * 60_000), input.timezone) ?? start;
  const participants = [input.action.assigneeEmployeeId ?? input.actor.employeeId].filter((id): id is string => Boolean(id));
  const name = input.lead.name || input.lead.phone;
  const details = [input.lead.phone ? `טלפון: ${input.lead.phone}` : "", input.action.note].filter(Boolean).join("\n");
  return upsertMeeting({
    actor: input.actor,
    businessId: input.actor.businessId,
    meetingId: input.meetingId ?? undefined,
    fromLead: { leadId: input.lead.id, leadActionId: input.actionId },
    data: {
      title: `ליד: ${name}`,
      description: details,
      notes: details,
      date: start.date,
      startTime: start.time,
      // Same day only; a meeting that runs past midnight keeps the default length.
      endTime: end.date === start.date ? end.time : null,
      startAt: input.action.at.toISOString(),
      location: meetingLocation(input.kind, input.action.location),
      meetingType: "CLIENT",
      color: "GREEN",
      participantIds: participants,
      status: input.status ?? "SCHEDULED",
    },
  });
}

// ---------------------------------------------------------------- create

/**
 * An old lead's nextFollowUpAt (no action document) becomes a real "call" action before
 * anything else is planned, so it is not lost.
 */
async function materializeLegacy(actor: ServerActor, lead: Lead, now: Date) {
  const legacy = legacyActionFor(lead);
  if (!legacy) return null;
  const ref = getAdminDb().collection(leadActionsPath(actor.businessId)).doc();
  await ref.set({
    businessId: actor.businessId,
    leadId: lead.id,
    typeId: legacy.typeId,
    kind: legacy.kind,
    at: legacy.at,
    durationMinutes: 0,
    assigneeEmployeeId: legacy.assigneeEmployeeId,
    location: "",
    note: "",
    status: "PLANNED",
    doneAt: null,
    doneNote: "",
    meetingId: null,
    legacy: true,
    createdByUserId: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

export async function planLeadAction(
  actor: ServerActor,
  lead: Lead,
  raw: unknown,
  options: { now?: Date; byName?: string } = {},
): Promise<{ ok: true; id: string; meetingId: string | null } | Failure> {
  if (CLOSED_LEAD_STATUSES.includes(lead.status)) return fail("LEAD_CLOSED", 400);
  const db = getAdminDb();
  const lists = await readLeadLists(actor.businessId, db);
  // Only managers choose another owner; employees plan for themselves (or the lead's owner).
  const fallback = lead.assignedEmployeeId ?? actor.employeeId;
  const parsed = readActionInput(raw, lists, fallback);
  if (!parsed.ok) return fail(parsed.error === "TYPE" ? "ACTION_TYPE" : "ACTION_WHEN", 400);
  const input = parsed.input;
  if (!canManageLeads(actor) && input.assigneeEmployeeId !== fallback && input.assigneeEmployeeId !== actor.employeeId) {
    input.assigneeEmployeeId = fallback;
  }

  const now = options.now ?? new Date();
  await materializeLegacy(actor, lead, now);
  const ref = db.collection(leadActionsPath(actor.businessId)).doc();
  let meetingId: string | null = null;
  if (isMeetingKind(parsed.kind)) {
    const meeting = await writeLeadMeeting({
      actor,
      lead,
      actionId: ref.id,
      meetingId: null,
      kind: parsed.kind,
      action: input,
      timezone: await businessTimezone(actor.businessId),
    });
    if (!meeting.ok) return fail(meeting.error === "MEETING_FIELDS" ? "ACTION_ASSIGNEE" : meeting.error, meeting.status);
    meetingId = meeting.id;
  }

  await ref.set({
    businessId: actor.businessId,
    leadId: lead.id,
    typeId: input.typeId,
    kind: parsed.kind,
    at: input.at,
    durationMinutes: input.durationMinutes,
    assigneeEmployeeId: input.assigneeEmployeeId,
    location: input.location,
    note: input.note,
    status: "PLANNED",
    doneAt: null,
    doneNote: "",
    meetingId,
    legacy: false,
    createdByUserId: actor.uid,
    createdAt: now,
    updatedAt: now,
  });

  const byName = options.byName ?? (await actorName(actor));
  await addLeadActivity(actor.businessId, lead.id, {
    type: "ACTION_PLANNED",
    note: input.note,
    actionId: ref.id,
    actionTypeId: input.typeId,
    actionAt: input.at,
    byUserId: actor.uid,
    byName,
    at: now,
  });

  // A meeting that was set moves an open lead to "meeting set".
  if (isMeetingKind(parsed.kind) && (BEFORE_MEETING as readonly string[]).includes(lead.status)) {
    await db.doc(leadDocPath(actor.businessId, lead.id)).set({ status: "MEETING", updatedAt: now }, { merge: true });
    await addLeadActivity(actor.businessId, lead.id, { type: "STATUS", status: "MEETING", byUserId: actor.uid, byName, at: now });
  }
  await refreshLeadNextStep(actor.businessId, lead.id, now);
  return { ok: true, id: ref.id, meetingId };
}

export async function createLeadAction(actor: ServerActor, leadId: string, body: Record<string, unknown>) {
  const loaded = await loadWorkableLead(actor, leadId);
  if (!loaded.ok) return loaded;
  return planLeadAction(actor, loaded.lead, body);
}

// ---------------------------------------------------------------- done / cancel / change

type ActionOp = "done" | "cancel" | "update";

/**
 * - done: marks it done (optional note) and, when `next` is given, plans the next step in the same call.
 * - cancel: cancels it (and its meeting).
 * - update: changes time / owner / place / note (and its meeting).
 */
export async function changeLeadAction(actor: ServerActor, leadId: string, actionId: string, body: Record<string, unknown>) {
  const op = (["done", "cancel", "update"] as const).includes(body.op as ActionOp) ? (body.op as ActionOp) : null;
  if (!op) return fail("INVALID_OP", 400);
  const loaded = await loadWorkableLead(actor, leadId);
  if (!loaded.ok) return loaded;
  const lead = loaded.lead;
  const db = getAdminDb();
  const now = new Date();
  const byName = await actorName(actor);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";

  // An old lead's follow-up time (no document): done / cancel clear it, a change makes it a real action.
  if (isLegacyActionId(actionId)) {
    const legacy = legacyActionFor(lead);
    if (!legacy || legacy.id !== actionId) return fail("NOT_FOUND", 404);
    if (op === "update") {
      // Saving the new step recomputes the lead's next step, which replaces the old time.
      const planned = await planLeadAction(actor, { ...lead, nextFollowUpAt: null }, body.action ?? body, { now, byName });
      if (!planned.ok) return planned;
      return { ok: true as const, id: planned.id, nextId: null };
    }
    await db.doc(leadDocPath(actor.businessId, lead.id)).set({ nextFollowUpAt: null, nextActionId: null, nextActionTypeId: null, updatedAt: now }, { merge: true });
    await addLeadActivity(actor.businessId, lead.id, {
      type: op === "done" ? "ACTION_DONE" : "ACTION_CANCELLED",
      note,
      actionId,
      actionTypeId: legacy.typeId,
      actionAt: legacy.at,
      byUserId: actor.uid,
      byName,
      at: now,
    });
    const next = op === "done" && body.next ? await planLeadAction(actor, { ...lead, nextFollowUpAt: null }, body.next, { now, byName }) : null;
    if (next && !next.ok) return next;
    return { ok: true as const, id: actionId, nextId: next?.id ?? null };
  }

  const ref = db.doc(leadActionDocPath(actor.businessId, actionId));
  const snap = await ref.get();
  if (!snap.exists) return fail("NOT_FOUND", 404);
  const action = toLeadAction(snap.id, snap.data()!);
  if (action.leadId !== lead.id) return fail("NOT_FOUND", 404);
  const timezone = await businessTimezone(actor.businessId);

  if (op === "update") {
    if (action.status !== "PLANNED") return fail("NOT_PLANNED", 400);
    const lists = await readLeadLists(actor.businessId, db);
    const merged = {
      typeId: action.typeId,
      at: action.at?.toISOString(),
      durationMinutes: action.durationMinutes,
      assigneeEmployeeId: action.assigneeEmployeeId,
      location: action.location,
      note: action.note,
      ...(body.action && typeof body.action === "object" ? (body.action as Record<string, unknown>) : {}),
    };
    const parsed = readActionInput(merged, lists, action.assigneeEmployeeId);
    if (!parsed.ok) return fail(parsed.error === "TYPE" ? "ACTION_TYPE" : "ACTION_WHEN", 400);
    // Switching between a meeting and a call is a new step, not a change.
    if (isMeetingKind(parsed.kind) !== isMeetingKind(action.kind)) return fail("KIND_CHANGE", 400);
    const input = parsed.input;
    if (!canManageLeads(actor) && input.assigneeEmployeeId !== action.assigneeEmployeeId && input.assigneeEmployeeId !== actor.employeeId) {
      input.assigneeEmployeeId = action.assigneeEmployeeId;
    }
    if (action.meetingId) {
      const meeting = await writeLeadMeeting({ actor, lead, actionId, meetingId: action.meetingId, kind: parsed.kind, action: input, timezone });
      if (!meeting.ok && meeting.error !== "NOT_FOUND") return fail(meeting.error, meeting.status);
    }
    await ref.set({
      typeId: input.typeId,
      kind: parsed.kind,
      at: input.at,
      durationMinutes: input.durationMinutes,
      assigneeEmployeeId: input.assigneeEmployeeId,
      location: input.location,
      note: input.note,
      updatedAt: now,
    }, { merge: true });
    await addLeadActivity(actor.businessId, lead.id, {
      type: "ACTION_UPDATED",
      note: input.note,
      actionId,
      actionTypeId: input.typeId,
      actionAt: input.at,
      byUserId: actor.uid,
      byName,
      at: now,
    });
    await refreshLeadNextStep(actor.businessId, lead.id, now);
    return { ok: true as const, id: actionId, nextId: null };
  }

  if (action.status !== "PLANNED") return fail("NOT_PLANNED", 400);
  const status = op === "done" ? "DONE" : "CANCELLED";
  if (action.meetingId && action.at) {
    const meeting = await writeLeadMeeting({
      actor,
      lead,
      actionId,
      meetingId: action.meetingId,
      kind: action.kind,
      action: {
        typeId: action.typeId,
        at: action.at,
        durationMinutes: action.durationMinutes,
        assigneeEmployeeId: action.assigneeEmployeeId,
        location: action.location,
        note: action.note,
      },
      status: op === "done" ? "COMPLETED" : "CANCELLED",
      timezone,
    });
    if (!meeting.ok && meeting.error !== "NOT_FOUND") return fail(meeting.error, meeting.status);
  }
  await ref.set({ status, doneAt: op === "done" ? now : null, doneNote: note, updatedAt: now }, { merge: true });
  await addLeadActivity(actor.businessId, lead.id, {
    type: op === "done" ? "ACTION_DONE" : "ACTION_CANCELLED",
    note,
    actionId,
    actionTypeId: action.typeId,
    actionAt: action.at,
    byUserId: actor.uid,
    byName,
    at: now,
  });
  let nextId: string | null = null;
  if (op === "done" && body.next) {
    const next = await planLeadAction(actor, lead, body.next, { now, byName });
    if (!next.ok) {
      await refreshLeadNextStep(actor.businessId, lead.id, now);
      return next;
    }
    nextId = next.id;
  } else {
    await refreshLeadNextStep(actor.businessId, lead.id, now);
  }
  return { ok: true as const, id: actionId, nextId };
}

/**
 * Logging a call closes the call steps that were due (so the agenda does not show them as
 * missed). With an explicit action id only that one is closed.
 */
export async function closeDueCallActions(actor: ServerActor, lead: Lead, input: { actionId: string | null; note: string; now: Date; byName: string }) {
  const actions = await listActionsOfLead(actor.businessId, lead.id);
  const soon = input.now.getTime() + 60 * 60_000;
  const targets = input.actionId
    ? actions.filter((action) => action.id === input.actionId && action.status === "PLANNED" && !isMeetingKind(action.kind))
    : actions.filter((action) => action.status === "PLANNED" && action.kind === "CALL" && action.at && action.at.getTime() <= soon);
  for (const action of targets) {
    await getAdminDb().doc(leadActionDocPath(actor.businessId, action.id)).set(
      { status: "DONE", doneAt: input.now, doneNote: input.note, updatedAt: input.now },
      { merge: true },
    );
    await addLeadActivity(actor.businessId, lead.id, {
      type: "ACTION_DONE",
      note: "",
      actionId: action.id,
      actionTypeId: action.typeId,
      actionAt: action.at,
      byUserId: actor.uid,
      byName: input.byName,
      at: input.now,
    });
  }
  return targets.length;
}

/** A closed lead (won / not relevant) needs no calls: planned non-meeting steps are cancelled. */
export async function cancelOpenStepsOnClose(actor: ServerActor, leadId: string, now: Date) {
  const actions = await listActionsOfLead(actor.businessId, leadId);
  const planned = actions.filter((action) => action.status === "PLANNED" && !isMeetingKind(action.kind));
  await Promise.all(planned.map((action) =>
    getAdminDb().doc(leadActionDocPath(actor.businessId, action.id)).set({ status: "CANCELLED", updatedAt: now }, { merge: true }),
  ));
  return planned.length;
}

// ---------------------------------------------------------------- reads

export async function listLeadActions(actor: ServerActor, leadId: string) {
  const loaded = await loadWorkableLead(actor, leadId);
  if (!loaded.ok) return loaded;
  const actions = await listActionsOfLead(actor.businessId, leadId);
  const legacy = legacyActionFor(loaded.lead);
  return { ok: true as const, actions: legacy ? [...actions, legacy] : actions };
}

export type AgendaLead = Pick<Lead, "id" | "name" | "phone" | "status" | "assignedEmployeeId">;

/**
 * Actions whose time is in [from, to), for the leads the actor may see. An employee without
 * leads.viewAll sees the actions of their leads and the actions assigned to them.
 * Old leads' follow-up times are included as "call" actions.
 */
export async function listAgenda(actor: ServerActor, input: { from: Date; to: Date; mine?: boolean }) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  if (!(input.from < input.to) || input.to.getTime() - input.from.getTime() > 62 * 24 * 3_600_000) return fail("BAD_RANGE", 400);
  const db = getAdminDb();
  const viewAll = canViewAllLeads(actor) && !input.mine;
  const [actionsSnap, leadsSnap] = await Promise.all([
    db.collection(leadActionsPath(actor.businessId)).where("at", ">=", input.from).where("at", "<", input.to).get(),
    viewAll || !actor.employeeId
      ? db.collection(leadsPath(actor.businessId)).get()
      : db.collection(leadsPath(actor.businessId)).where("assignedEmployeeId", "==", actor.employeeId).get(),
  ]);
  const leads = new Map(leadsSnap.docs.map((doc) => [doc.id, toLead(doc.id, doc.data())]));
  const me = actor.employeeId;
  const visible = (action: LeadAction) => {
    if (viewAll) return leads.has(action.leadId);
    if (!me) return false;
    return action.assigneeEmployeeId === me || (leads.get(action.leadId)?.assignedEmployeeId === me && !action.assigneeEmployeeId);
  };
  const actions = actionsSnap.docs.map((doc) => toLeadAction(doc.id, doc.data())).filter(visible);
  for (const lead of leads.values()) {
    const legacy = legacyActionFor(lead);
    if (legacy?.at && legacy.at >= input.from && legacy.at < input.to && visible(legacy)) actions.push(legacy);
  }

  // Leads of actions assigned to me but owned by someone else (for names / phones).
  const missing = [...new Set(actions.map((action) => action.leadId).filter((id) => !leads.has(id)))];
  for (const id of missing) {
    const snap = await db.doc(leadDocPath(actor.businessId, id)).get();
    if (snap.exists) leads.set(id, toLead(snap.id, snap.data()!));
  }
  const used = new Set(actions.map((action) => action.leadId));
  const agendaLeads: AgendaLead[] = [...leads.values()]
    .filter((lead) => used.has(lead.id))
    .map((lead) => ({ id: lead.id, name: lead.name, phone: lead.phone, status: lead.status, assignedEmployeeId: lead.assignedEmployeeId }));
  return { ok: true as const, actions, leads: agendaLeads, viewAll };
}

// ---------------------------------------------------------------- lists

export async function getLeadListsForActor(actor: ServerActor) {
  if (!canUseLeads(actor)) return fail("FORBIDDEN", 403);
  return { ok: true as const, lists: await readLeadLists(actor.businessId), canEdit: canManageLeads(actor) };
}

async function listValueInUse(businessId: string, list: LeadListName, id: string) {
  const db = getAdminDb();
  if (list === "actionTypes") {
    const snap = await db.collection(leadActionsPath(businessId)).where("typeId", "==", id).limit(1).get();
    return !snap.empty;
  }
  const field = list === "categories" ? "categoryId" : list === "lostReasons" ? "lostReasonId" : "industryId";
  const snap = await db.collection(leadsPath(businessId)).where(field, "==", id).limit(1).get();
  return !snap.empty;
}

/**
 * Add (from the drop-down or settings), rename, turn off / on, set the kind, or delete a value
 * no lead / action uses. Only for those who may manage leads. The document is written only here.
 */
export async function changeLeadLists(actor: ServerActor, body: Record<string, unknown>, displayLabel?: (list: LeadListName, id: string) => string) {
  if (!canManageLeads(actor)) return fail("FORBIDDEN", 403);
  const op = readLeadListOp(body);
  if (!op) return fail("INVALID_OP", 400);
  const db = getAdminDb();
  const ref = db.doc(leadListsDocPath(actor.businessId));
  const inUse = op.op === "delete" ? await listValueInUse(actor.businessId, op.list, op.id) : false;
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const lists = sanitizeLeadLists(snap.exists ? snap.data() : null);
    const applied = applyLeadListOp(lists, op, {
      newId: () => randomUUID().slice(0, 12),
      inUse,
      displayLabel: displayLabel ? (list, item) => displayLabel(list, item.id) : undefined,
    });
    if (!applied.ok) return applied;
    tx.set(ref, { ...applied.lists, updatedAt: new Date(), updatedByUserId: actor.uid }, { merge: true });
    return applied;
  });
  if (!result.ok) return fail(result.error, result.error === "NOT_FOUND" ? 404 : result.error === "IN_USE" || result.error === "DUPLICATE" ? 409 : 400);
  return { ok: true as const, id: result.id, lists: result.lists };
}


/**
 * Server helpers shared by lead writes, follow-up actions and the meetings module.
 * Kept apart from lead-write / meeting-write so neither imports the other.
 */
import type { Firestore } from "firebase-admin/firestore";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { leadNextStepFields, sanitizeLeadLists, toLeadAction } from "@/lib/crm/lead-actions";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  employeeDocPath,
  leadActionDocPath,
  leadActionsPath,
  leadActivityPath,
  leadDocPath,
  leadListsDocPath,
  userDocPath,
} from "@/lib/firebase/paths";
import type { CallOutcome, LeadAction, LeadActivityType, LeadLists, LeadStatus } from "@/types/lead";

// ---------------------------------------------------------------- access (same rules as before)

export function canUseLeads(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "leads.view");
}

export function canViewAllLeads(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "leads.viewAll");
}

export function canManageLeads(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "leads.manage");
}

export function canWorkLead(actor: ServerActor, lead: { assignedEmployeeId: string | null }) {
  if (canViewAllLeads(actor)) return true;
  return Boolean(actor.employeeId) && lead.assignedEmployeeId === actor.employeeId;
}

// ---------------------------------------------------------------- activity

export async function actorName(actor: ServerActor) {
  const db = getAdminDb();
  if (actor.employeeId) {
    const snap = await db.doc(employeeDocPath(actor.businessId, actor.employeeId)).get();
    const name = snap.data()?.displayName;
    if (typeof name === "string" && name) return name;
  }
  const user = await db.doc(userDocPath(actor.uid)).get();
  const data = user.data() ?? {};
  return (typeof data.displayName === "string" && data.displayName) || (typeof data.email === "string" ? data.email : "");
}

export async function addLeadActivity(
  businessId: string,
  leadId: string,
  entry: {
    type: LeadActivityType;
    note?: string;
    outcome?: CallOutcome | null;
    status?: LeadStatus | null;
    actionId?: string | null;
    actionTypeId?: string | null;
    actionAt?: Date | null;
    byUserId: string | null;
    byName: string;
    at: Date;
  },
) {
  await getAdminDb().collection(leadActivityPath(businessId, leadId)).add({
    type: entry.type,
    note: entry.note ?? "",
    outcome: entry.outcome ?? null,
    status: entry.status ?? null,
    actionId: entry.actionId ?? null,
    actionTypeId: entry.actionTypeId ?? null,
    actionAt: entry.actionAt ?? null,
    byUserId: entry.byUserId,
    byName: entry.byName,
    createdAt: entry.at,
  });
}

// ---------------------------------------------------------------- lists

export async function readLeadLists(businessId: string, db: Firestore = getAdminDb()): Promise<LeadLists> {
  const snap = await db.doc(leadListsDocPath(businessId)).get();
  return sanitizeLeadLists(snap.exists ? snap.data() : null);
}

// ---------------------------------------------------------------- actions

export async function listActionsOfLead(businessId: string, leadId: string): Promise<LeadAction[]> {
  const snap = await getAdminDb().collection(leadActionsPath(businessId)).where("leadId", "==", leadId).get();
  return snap.docs.map((doc) => toLeadAction(doc.id, doc.data()));
}

/** Keeps the lead's nextFollowUpAt / nextActionId on its earliest planned action. */
export async function refreshLeadNextStep(businessId: string, leadId: string, now = new Date()) {
  const actions = await listActionsOfLead(businessId, leadId);
  const fields = leadNextStepFields(actions);
  await getAdminDb().doc(leadDocPath(businessId, leadId)).set({ ...fields, updatedAt: now }, { merge: true });
  return fields;
}

/**
 * A meeting created from a lead was changed / cancelled / completed / deleted in the
 * meetings module: the lead's action follows it.
 */
export async function syncLeadActionFromMeeting(input: {
  businessId: string;
  actionId: string;
  startAt?: Date | null;
  endAt?: Date | null;
  meetingStatus?: string;
  deleted?: boolean;
  location?: string | null;
  actor: ServerActor;
}) {
  const db = getAdminDb();
  const ref = db.doc(leadActionDocPath(input.businessId, input.actionId));
  const snap = await ref.get();
  if (!snap.exists) return;
  const action = toLeadAction(snap.id, snap.data()!);
  const now = new Date();
  const patch: Record<string, unknown> = { updatedAt: now };

  let status = action.status;
  if (input.deleted || input.meetingStatus === "CANCELLED") status = "CANCELLED";
  else if (input.meetingStatus === "COMPLETED" || input.meetingStatus === "DONE") status = "DONE";
  else if (input.meetingStatus === "SCHEDULED") status = "PLANNED";
  if (status !== action.status) {
    patch.status = status;
    patch.doneAt = status === "DONE" ? now : null;
  }

  const timeChanged = Boolean(input.startAt) && input.startAt!.getTime() !== action.at?.getTime();
  if (input.startAt) patch.at = input.startAt;
  if (input.startAt && input.endAt && input.endAt > input.startAt) {
    patch.durationMinutes = Math.round((input.endAt.getTime() - input.startAt.getTime()) / 60_000);
  }
  if (typeof input.location === "string" && action.kind === "MEETING_SITE") patch.location = input.location;
  if (input.deleted) patch.meetingId = null;

  await ref.set(patch, { merge: true });

  const type: LeadActivityType | null = status !== action.status
    ? status === "DONE" ? "ACTION_DONE" : status === "CANCELLED" ? "ACTION_CANCELLED" : "ACTION_UPDATED"
    : timeChanged ? "ACTION_UPDATED" : null;
  if (type) {
    await addLeadActivity(input.businessId, action.leadId, {
      type,
      actionId: action.id,
      actionTypeId: action.typeId,
      actionAt: (patch.at as Date | undefined) ?? action.at,
      byUserId: input.actor.uid,
      byName: await actorName(input.actor),
      at: now,
    });
  }
  await refreshLeadNextStep(input.businessId, action.leadId, now);
}

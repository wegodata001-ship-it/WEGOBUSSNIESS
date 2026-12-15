import { FieldValue, type DocumentData, type Firestore } from "firebase-admin/firestore";
import { writeActivity } from "@/lib/admin/activity";
import { dateTimeInZone, zonedDateTime } from "@/lib/admin/meeting-time";
import { notifyEmployees, notifyManagers } from "@/lib/admin/notify";
import {
  canRequestAttendance,
  canReviewAttendanceRequests,
  decideReview,
  findOverlap,
  newRequestRecord,
  readRequestInput,
  sessionFromRequest,
} from "@/lib/attendance/manual-request";
import type { ServerActor } from "@/lib/auth/server-actor";
import { todayInTimeZone } from "@/lib/dates/format";
import { toSafeDate } from "@/lib/dates/timestamp";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { toWorkSession } from "@/lib/firebase/converters";
import {
  attendanceRequestDocPath,
  attendanceRequestsPath,
  businessDocPath,
  employeeDocPath,
  workSessionsPath,
} from "@/lib/firebase/paths";
import {
  ATTENDANCE_REQUEST_STATUSES,
  WORKPLACES,
  type AttendanceRequest,
  type AttendanceRequestStatus,
  type Workplace,
} from "@/types/work-hours";

type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status: number): Fail => ({ ok: false, error, status });

const REQUESTS_HREF = "/attendance?tab=requests";
const LIST_LIMIT = 300;

export function toAttendanceRequest(id: string, data: DocumentData): AttendanceRequest {
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id,
    businessId: str(data.businessId),
    employeeId: str(data.employeeId),
    userId: str(data.userId),
    date: str(data.date),
    startTime: str(data.startTime),
    endTime: str(data.endTime),
    workplace: WORKPLACES.includes(data.workplace as Workplace) ? (data.workplace as Workplace) : "OFFICE",
    reason: str(data.reason),
    status: ATTENDANCE_REQUEST_STATUSES.includes(data.status as AttendanceRequestStatus) ? (data.status as AttendanceRequestStatus) : "PENDING",
    reviewedByUserId: str(data.reviewedByUserId) || null,
    reviewedAt: toSafeDate(data.reviewedAt),
    reviewNote: str(data.reviewNote),
    sessionId: str(data.sessionId) || null,
    createdAt: toSafeDate(data.createdAt),
    updatedAt: toSafeDate(data.updatedAt),
  };
}

export function serializeAttendanceRequest(request: AttendanceRequest) {
  const iso = (value: Date | null) => (value ? value.toISOString() : null);
  return { ...request, reviewedAt: iso(request.reviewedAt), createdAt: iso(request.createdAt), updatedAt: iso(request.updatedAt) };
}

async function businessClock(db: Firestore, businessId: string) {
  const snap = await db.doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  const timeZone = typeof zone === "string" && zone.trim() ? zone : DEFAULT_TIMEZONE;
  return { timeZone, today: todayInTimeZone(timeZone), nowTime: dateTimeInZone(new Date(), timeZone)?.time ?? "23:59" };
}

async function employeeName(db: Firestore, businessId: string, employeeId: string) {
  const snap = await db.doc(employeeDocPath(businessId, employeeId)).get().catch(() => null);
  const name = snap?.data()?.displayName;
  return typeof name === "string" && name.trim() ? name.trim() : "";
}

function dayShiftsQuery(db: Firestore, businessId: string, employeeId: string, date: string) {
  return db.collection(workSessionsPath(businessId)).where("employeeId", "==", employeeId).where("date", "==", date);
}

/** The employee asks; the request waits as PENDING. No work session is written here. */
export async function createAttendanceRequest(actor: ServerActor, body: Record<string, unknown>) {
  if (!actor.employeeId) return fail("NO_EMPLOYEE", 403);
  if (!canRequestAttendance(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const clock = await businessClock(db, actor.businessId);
  const read = readRequestInput(body, clock.today, clock.nowTime);
  if (!read.ok) return fail(read.error, 400);
  const { input } = read;

  const [shiftsSnap, pendingSnap] = await Promise.all([
    dayShiftsQuery(db, actor.businessId, actor.employeeId, input.date).get(),
    db.collection(attendanceRequestsPath(actor.businessId))
      .where("employeeId", "==", actor.employeeId)
      .where("date", "==", input.date)
      .get(),
  ]);
  const overlap = findOverlap({
    employeeId: actor.employeeId,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    shifts: shiftsSnap.docs.map((docSnap) => toWorkSession(docSnap.id, docSnap.data())),
    pending: pendingSnap.docs.map((docSnap) => toAttendanceRequest(docSnap.id, docSnap.data())),
    nowTime: input.date === clock.today ? clock.nowTime : undefined,
  });
  if (overlap) return fail(overlap === "SHIFT" ? "OVERLAP" : "OVERLAP_REQUEST", 409);

  const ref = db.collection(attendanceRequestsPath(actor.businessId)).doc();
  const now = new Date();
  await ref.set({ ...newRequestRecord(actor, input, actor.businessId), createdAt: now, updatedAt: now });

  const name = await employeeName(db, actor.businessId, actor.employeeId);
  await notifyManagers({
    businessId: actor.businessId,
    skipUserIds: [actor.uid],
    title: "בקשת השלמת נוכחות",
    body: `${name ? `${name} · ` : ""}${input.date} ${input.startTime}–${input.endTime}`,
    href: REQUESTS_HREF,
    type: "attendance.request",
    entityType: "attendanceRequest",
    entityId: ref.id,
  }).catch(() => undefined);
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "attendance_request",
    entityType: "attendanceRequest",
    entityId: ref.id,
    message: `בקשת השלמת נוכחות: ${input.date} ${input.startTime}–${input.endTime}`,
  }).catch(() => undefined);

  const snap = await ref.get();
  return { ok: true as const, request: toAttendanceRequest(ref.id, snap.data() ?? {}) };
}

/** Managers: every request (scope=all). Everyone else: their own. */
export async function listAttendanceRequests(actor: ServerActor, params: URLSearchParams) {
  const db = getAdminDb();
  const all = params.get("scope") === "all";
  if (all && !canReviewAttendanceRequests(actor)) return fail("FORBIDDEN", 403);
  if (!all && !actor.employeeId) return fail("NO_EMPLOYEE", 403);
  const collection = db.collection(attendanceRequestsPath(actor.businessId));
  const snap = all ? await collection.get() : await collection.where("employeeId", "==", actor.employeeId).get();
  const requests = snap.docs
    .map((docSnap) => toAttendanceRequest(docSnap.id, docSnap.data()))
    .sort((left, right) => Number(right.status === "PENDING") - Number(left.status === "PENDING")
      || (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0))
    .slice(0, LIST_LIMIT);
  return { ok: true as const, requests, pendingCount: requests.filter((item) => item.status === "PENDING").length };
}

/** Approve (creates the shift, in the same transaction) or reject (with a note). */
export async function reviewAttendanceRequest(actor: ServerActor, body: Record<string, unknown>) {
  if (!canReviewAttendanceRequests(actor)) return fail("FORBIDDEN", 403);
  const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  const action = body.action === "approve" ? "approve" : body.action === "reject" ? "reject" : null;
  if (!requestId || !action) return fail("MISSING_PARAMS", 400);
  const note = typeof body.note === "string" ? body.note : "";
  const db = getAdminDb();
  const clock = await businessClock(db, actor.businessId);
  const requestRef = db.doc(attendanceRequestDocPath(actor.businessId, requestId));

  const outcome = await db.runTransaction(async (transaction) => {
    const requestSnap = await transaction.get(requestRef);
    if (!requestSnap.exists) return fail("NOT_FOUND", 404);
    const request = toAttendanceRequest(requestSnap.id, requestSnap.data()!);
    const shiftsSnap = await transaction.get(dayShiftsQuery(db, actor.businessId, request.employeeId, request.date));
    const decision = decideReview({
      actor,
      request,
      action,
      note,
      shifts: shiftsSnap.docs.map((docSnap) => toWorkSession(docSnap.id, docSnap.data())),
    });
    if (!decision.ok) return fail(decision.error, decision.error === "FORBIDDEN" ? 403 : 409);

    const now = new Date();
    let sessionId: string | null = null;
    if (decision.createSession) {
      const startedAt = zonedDateTime(request.date, request.startTime, clock.timeZone);
      const endedAt = zonedDateTime(request.date, request.endTime, clock.timeZone);
      if (!startedAt || !endedAt) return fail("INVALID_TIME", 400);
      const sessionRef = db.collection(workSessionsPath(actor.businessId)).doc();
      sessionId = sessionRef.id;
      transaction.set(sessionRef, {
        ...sessionFromRequest(request, actor.uid, { startedAt, endedAt, approvedAt: now }),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.update(requestRef, {
      status: decision.status,
      reviewedByUserId: actor.uid,
      reviewedAt: now,
      reviewNote: decision.note,
      sessionId,
      updatedAt: now,
    });
    return {
      ok: true as const,
      request: { ...request, status: decision.status, reviewedByUserId: actor.uid, reviewedAt: now, reviewNote: decision.note, sessionId, updatedAt: now },
    };
  });
  if (!outcome.ok) return outcome;

  const approved = outcome.request.status === "APPROVED";
  await notifyEmployees({
    businessId: actor.businessId,
    employeeIds: [outcome.request.employeeId],
    skipUserIds: [actor.uid],
    title: approved ? "בקשת השלמת הנוכחות אושרה" : "בקשת השלמת הנוכחות נדחתה",
    body: `${outcome.request.date} ${outcome.request.startTime}–${outcome.request.endTime}${outcome.request.reviewNote ? ` · ${outcome.request.reviewNote}` : ""}`,
    href: "/work-hours",
    type: approved ? "attendance.request.approved" : "attendance.request.rejected",
    entityType: "attendanceRequest",
    entityId: requestId,
  }).catch(() => undefined);
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: approved ? "attendance_request_approve" : "attendance_request_reject",
    entityType: "attendanceRequest",
    entityId: requestId,
    message: `${approved ? "אושרה" : "נדחתה"} בקשת השלמת נוכחות: ${outcome.request.date} ${outcome.request.startTime}–${outcome.request.endTime}`,
    meta: { sessionId: outcome.request.sessionId, note: outcome.request.reviewNote },
  }).catch(() => undefined);
  return outcome;
}

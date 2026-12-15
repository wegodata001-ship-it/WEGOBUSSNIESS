import { hasPermission } from "@/lib/permissions/engine";
import type { Permission } from "@/types/permissions";
import {
  WORKPLACES,
  type AttendanceRequest,
  type AttendanceRequestStatus,
  type Workplace,
  type WorkSession,
} from "@/types/work-hours";

/**
 * "Request to complete attendance": an employee who worked without clocking in asks for the
 * shift to be added. The request waits for a manager; only an approval creates a work session.
 * Pure rules — the server routes only read, call these and write what they return.
 */

export const MAX_REASON_LENGTH = 500;
export const MAX_REVIEW_NOTE_LENGTH = 500;

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

type ActorLike = {
  uid: string;
  employeeId: string | null;
  permissions: readonly Permission[];
  isOwnerOrManager: boolean;
  isSuperAdmin: boolean;
};

/** Owners, managers and whoever may manage work hours approve or reject requests. */
export function canReviewAttendanceRequests(actor: ActorLike) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || hasPermission(actor.permissions, "workHours.manage");
}

/** Any employee who uses their own attendance may ask; the request never creates a shift by itself. */
export function canRequestAttendance(actor: ActorLike) {
  if (!actor.employeeId) return false;
  return actor.isSuperAdmin || actor.isOwnerOrManager || hasPermission(actor.permissions, "workHours.viewOwn");
}

function clockMinutes(value: string) {
  const match = CLOCK.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export type RequestInput = {
  date: string;
  startTime: string;
  endTime: string;
  workplace: Workplace;
  reason: string;
};

export type RequestError =
  | "INVALID_DATE"
  | "FUTURE_DATE"
  | "INVALID_TIME"
  | "END_BEFORE_START"
  | "FUTURE_TIME"
  | "INVALID_WORKPLACE"
  | "REASON_REQUIRED"
  | "OVERLAP";

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Reads and checks the form. Past days or today only; on today, the end may not be later than now. */
export function readRequestInput(
  raw: Record<string, unknown>,
  today: string,
  nowTime: string,
): { ok: true; input: RequestInput } | { ok: false; error: RequestError } {
  const date = text(raw.date, 10);
  const startTime = text(raw.startTime, 5);
  const endTime = text(raw.endTime, 5);
  const workplace = raw.workplace as Workplace;
  const reason = text(raw.reason, MAX_REASON_LENGTH);
  if (!DATE_ONLY.test(date)) return { ok: false, error: "INVALID_DATE" };
  if (date > today) return { ok: false, error: "FUTURE_DATE" };
  const start = clockMinutes(startTime);
  const end = clockMinutes(endTime);
  if (start === null || end === null) return { ok: false, error: "INVALID_TIME" };
  if (end <= start) return { ok: false, error: "END_BEFORE_START" };
  if (date === today) {
    const now = clockMinutes(nowTime);
    if (now !== null && end > now) return { ok: false, error: "FUTURE_TIME" };
  }
  if (!WORKPLACES.includes(workplace)) return { ok: false, error: "INVALID_WORKPLACE" };
  if (!reason) return { ok: false, error: "REASON_REQUIRED" };
  return { ok: true, input: { date, startTime, endTime, workplace, reason } };
}

type ShiftLike = Pick<WorkSession, "employeeId" | "date" | "startTime" | "endTime" | "status" | "kind" | "taskId">;
type PendingLike = Pick<AttendanceRequest, "id" | "employeeId" | "date" | "startTime" | "endTime" | "status">;

/**
 * Whether [start, end) on the day collides with the employee's attendance shifts
 * (an open shift runs until now) or with another pending request of theirs.
 */
export function findOverlap(input: {
  employeeId: string;
  date: string;
  startTime: string;
  endTime: string;
  shifts: ShiftLike[];
  pending?: PendingLike[];
  nowTime?: string;
  ignoreRequestId?: string;
}): "SHIFT" | "REQUEST" | null {
  const start = clockMinutes(input.startTime)!;
  const end = clockMinutes(input.endTime)!;
  const collides = (otherStart: number | null, otherEnd: number | null) =>
    otherStart !== null && otherEnd !== null && start < otherEnd && otherStart < end;

  for (const shift of input.shifts) {
    if (shift.employeeId !== input.employeeId || shift.date !== input.date) continue;
    if (shift.kind === "TASK" && shift.taskId) continue;
    const shiftStart = clockMinutes(shift.startTime);
    const shiftEnd = shift.status === "OPEN" || !shift.endTime
      ? clockMinutes(input.nowTime ?? "23:59") ?? 24 * 60
      : clockMinutes(shift.endTime);
    if (collides(shiftStart, shiftEnd)) return "SHIFT";
  }
  for (const request of input.pending ?? []) {
    if (request.status !== "PENDING" || request.id === input.ignoreRequestId) continue;
    if (request.employeeId !== input.employeeId || request.date !== input.date) continue;
    if (collides(clockMinutes(request.startTime), clockMinutes(request.endTime))) return "REQUEST";
  }
  return null;
}

/** What a new request stores. Nothing here creates a shift. */
export function newRequestRecord(actor: ActorLike, input: RequestInput, businessId: string) {
  return {
    businessId,
    employeeId: actor.employeeId!,
    userId: actor.uid,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    workplace: input.workplace,
    reason: input.reason,
    status: "PENDING" as AttendanceRequestStatus,
    reviewedByUserId: null,
    reviewedAt: null,
    reviewNote: "",
    sessionId: null,
  };
}

export type ReviewError = "FORBIDDEN" | "NOT_PENDING" | "NOTE_REQUIRED" | "OVERLAP";

/** The shift written on approval: the regular attendance fields plus where it came from. */
export function sessionFromRequest(
  request: Pick<AttendanceRequest, "id" | "businessId" | "employeeId" | "userId" | "date" | "startTime" | "endTime" | "workplace">,
  approvedBy: string,
  times: { startedAt: Date; endedAt: Date; approvedAt: Date },
) {
  const durationMinutes = Math.max(0, Math.round((times.endedAt.getTime() - times.startedAt.getTime()) / 60_000));
  return {
    businessId: request.businessId,
    employeeId: request.employeeId,
    userId: request.userId,
    taskId: null,
    kind: "ATTENDANCE" as const,
    date: request.date,
    startTime: request.startTime,
    endTime: request.endTime,
    startedAt: times.startedAt,
    endedAt: times.endedAt,
    durationMinutes,
    status: "CLOSED" as const,
    note: null,
    workplace: request.workplace,
    workplaceClientId: null,
    workplaceClientName: null,
    source: "MANUAL_REQUEST" as const,
    requestId: request.id,
    approvedBy,
    approvedAt: times.approvedAt,
  };
}

/**
 * Approve or reject. Approval re-checks the overlap against the shifts as they are now and
 * returns the shift to create; rejection needs a note and never creates anything.
 */
export function decideReview(input: {
  actor: ActorLike;
  request: Pick<AttendanceRequest, "id" | "employeeId" | "date" | "startTime" | "endTime" | "status">;
  action: "approve" | "reject";
  note: string;
  shifts: ShiftLike[];
}):
  | { ok: false; error: ReviewError }
  | { ok: true; status: "APPROVED" | "REJECTED"; createSession: boolean; note: string } {
  if (!canReviewAttendanceRequests(input.actor)) return { ok: false, error: "FORBIDDEN" };
  if (input.request.status !== "PENDING") return { ok: false, error: "NOT_PENDING" };
  const note = input.note.trim().slice(0, MAX_REVIEW_NOTE_LENGTH);
  if (input.action === "reject") {
    if (!note) return { ok: false, error: "NOTE_REQUIRED" };
    return { ok: true, status: "REJECTED", createSession: false, note };
  }
  const overlap = findOverlap({
    employeeId: input.request.employeeId,
    date: input.request.date,
    startTime: input.request.startTime,
    endTime: input.request.endTime,
    shifts: input.shifts,
  });
  if (overlap) return { ok: false, error: "OVERLAP" };
  return { ok: true, status: "APPROVED", createSession: true, note };
}

export function isManualShift(session: Pick<WorkSession, "source">) {
  return session.source === "MANUAL_REQUEST";
}

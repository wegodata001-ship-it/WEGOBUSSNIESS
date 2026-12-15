import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canRequestAttendance,
  canReviewAttendanceRequests,
  decideReview,
  findOverlap,
  newRequestRecord,
  readRequestInput,
  sessionFromRequest,
} from "@/lib/attendance/manual-request";
import type { Permission } from "@/types/permissions";
import type { WorkSession } from "@/types/work-hours";

const actor = (patch: Partial<{ uid: string; employeeId: string | null; permissions: Permission[]; isOwnerOrManager: boolean; isSuperAdmin: boolean }> = {}) => ({
  uid: "u1",
  employeeId: "e1",
  permissions: ["workHours.viewOwn"] as Permission[],
  isOwnerOrManager: false,
  isSuperAdmin: false,
  ...patch,
});
const employee = actor();
const manager = actor({ uid: "m1", employeeId: "e9", isOwnerOrManager: true });
const hoursManager = actor({ uid: "h1", employeeId: null, permissions: ["workHours.manage"] });

// ---------------------------------------------------------------- permissions
assert.equal(canReviewAttendanceRequests(employee), false, "an employee can't approve requests");
assert.equal(canReviewAttendanceRequests(manager), true);
assert.equal(canReviewAttendanceRequests(hoursManager), true, "workHours.manage may approve");
assert.equal(canReviewAttendanceRequests(actor({ isSuperAdmin: true })), true);
assert.equal(canRequestAttendance(employee), true);
assert.equal(canRequestAttendance(actor({ employeeId: null })), false, "no employee profile, no request");
assert.equal(canRequestAttendance(actor({ permissions: [] })), false);

// ---------------------------------------------------------------- form
const TODAY = "2026-12-15";
const ok = { date: "2026-12-14", startTime: "09:00", endTime: "13:30", workplace: "HOME", reason: "שכחתי להחתים" };
assert.deepEqual(readRequestInput(ok, TODAY, "12:00"), { ok: true, input: ok });
assert.deepEqual(readRequestInput({ ...ok, date: "2026-12-16" }, TODAY, "12:00"), { ok: false, error: "FUTURE_DATE" });
assert.deepEqual(readRequestInput({ ...ok, date: "15/12/2026" }, TODAY, "12:00"), { ok: false, error: "INVALID_DATE" });
assert.deepEqual(readRequestInput({ ...ok, endTime: "08:00" }, TODAY, "12:00"), { ok: false, error: "END_BEFORE_START" });
assert.deepEqual(readRequestInput({ ...ok, startTime: "9:00" }, TODAY, "12:00"), { ok: false, error: "INVALID_TIME" });
assert.deepEqual(readRequestInput({ ...ok, reason: "   " }, TODAY, "12:00"), { ok: false, error: "REASON_REQUIRED" });
assert.deepEqual(readRequestInput({ ...ok, workplace: "MOON" }, TODAY, "12:00"), { ok: false, error: "INVALID_WORKPLACE" });
assert.equal(readRequestInput({ ...ok, date: TODAY, endTime: "11:00" }, TODAY, "12:00").ok, true, "today is allowed");
assert.deepEqual(readRequestInput({ ...ok, date: TODAY, endTime: "13:00" }, TODAY, "12:00"), { ok: false, error: "FUTURE_TIME" });

// ---------------------------------------------------------------- overlap
const shift = (patch: Partial<WorkSession>) => ({
  employeeId: "e1", date: "2026-12-14", startTime: "08:00", endTime: "12:00", status: "CLOSED" as const, kind: "ATTENDANCE" as const, taskId: null, ...patch,
});
const range = { employeeId: "e1", date: "2026-12-14", startTime: "09:00", endTime: "13:30" };
assert.equal(findOverlap({ ...range, shifts: [shift({})] }), "SHIFT");
assert.equal(findOverlap({ ...range, shifts: [shift({ startTime: "13:30", endTime: "17:00" })] }), null, "touching ends do not overlap");
assert.equal(findOverlap({ ...range, shifts: [shift({ startTime: "06:00", endTime: "09:00" })] }), null);
assert.equal(findOverlap({ ...range, shifts: [shift({ employeeId: "e2" })] }), null, "other employees don't matter");
assert.equal(findOverlap({ ...range, shifts: [shift({ date: "2026-12-13" })] }), null, "other days don't matter");
assert.equal(findOverlap({ ...range, shifts: [shift({ kind: "TASK", taskId: "t1" })] }), null, "task timers are not attendance");
assert.equal(findOverlap({ ...range, shifts: [shift({ startTime: "13:00", endTime: null, status: "OPEN" })], nowTime: "15:00" }), "SHIFT", "an open shift runs until now");
assert.equal(findOverlap({ ...range, shifts: [shift({ startTime: "13:00", endTime: null, status: "OPEN" })], nowTime: "13:10" }), "SHIFT");
const pending = { id: "r1", employeeId: "e1", date: "2026-12-14", startTime: "12:00", endTime: "14:00", status: "PENDING" as const };
assert.equal(findOverlap({ ...range, shifts: [], pending: [pending] }), "REQUEST", "no two pending requests for the same hours");
assert.equal(findOverlap({ ...range, shifts: [], pending: [{ ...pending, status: "REJECTED" }] }), null);

// ---------------------------------------------------------------- create never makes a shift
const record = newRequestRecord(employee, ok as never, "b1");
assert.equal(record.status, "PENDING");
assert.equal(record.employeeId, "e1");
assert.equal(record.sessionId, null);
assert.ok(!("source" in record) && !("startedAt" in record), "a request is not a shift");

// The server route writes a work session only on approval (inside reviewAttendanceRequest).
const serverSource = readFileSync(join(process.cwd(), "src/lib/attendance/requests-server.ts"), "utf8");
const reviewAt = serverSource.indexOf("export async function reviewAttendanceRequest");
assert.ok(reviewAt > 0);
const beforeReview = serverSource.slice(0, reviewAt);
assert.ok(!/workSessionsPath\([^)]*\)\)\.doc\(/.test(beforeReview), "creating a request never writes a work session");
assert.ok(!beforeReview.includes("sessionFromRequest("), "no shift data outside approval");
assert.ok(/transaction\.set\(sessionRef/.test(serverSource.slice(reviewAt)), "approval creates the shift in the transaction");
// The browser can't write shifts or requests directly.
const rules = readFileSync(join(process.cwd(), "firestore.rules"), "utf8");
assert.ok(/match \/workSessions\/\{sessionId\} \{[\s\S]*?allow write: if false;/.test(rules), "workSessions: server writes only");
assert.ok(!rules.includes("attendanceRequests"), "attendanceRequests: no browser rule (server routes only)");

// ---------------------------------------------------------------- review
const request = { id: "r9", employeeId: "e1", date: "2026-12-14", startTime: "09:00", endTime: "13:30", status: "PENDING" as const };
assert.deepEqual(decideReview({ actor: employee, request, action: "approve", note: "", shifts: [] }), { ok: false, error: "FORBIDDEN" }, "an employee can't approve their own request");
assert.deepEqual(decideReview({ actor: employee, request, action: "reject", note: "x", shifts: [] }), { ok: false, error: "FORBIDDEN" });
assert.deepEqual(decideReview({ actor: manager, request, action: "approve", note: "", shifts: [] }), { ok: true, status: "APPROVED", createSession: true, note: "" });
assert.deepEqual(decideReview({ actor: hoursManager, request, action: "approve", note: " בסדר ", shifts: [] }), { ok: true, status: "APPROVED", createSession: true, note: "בסדר" });
assert.deepEqual(decideReview({ actor: manager, request, action: "approve", note: "", shifts: [shift({})] }), { ok: false, error: "OVERLAP" }, "approval re-checks the overlap");
assert.deepEqual(decideReview({ actor: manager, request, action: "reject", note: "  ", shifts: [] }), { ok: false, error: "NOTE_REQUIRED" });
assert.deepEqual(decideReview({ actor: manager, request, action: "reject", note: "לא תואם", shifts: [] }), { ok: true, status: "REJECTED", createSession: false, note: "לא תואם" });
assert.deepEqual(decideReview({ actor: manager, request: { ...request, status: "APPROVED" }, action: "approve", note: "", shifts: [] }), { ok: false, error: "NOT_PENDING" }, "approved once only");
assert.deepEqual(decideReview({ actor: manager, request: { ...request, status: "REJECTED" }, action: "approve", note: "", shifts: [] }), { ok: false, error: "NOT_PENDING" });

// ---------------------------------------------------------------- the approved shift
const startedAt = new Date("2026-12-14T07:00:00Z");
const endedAt = new Date("2026-12-14T11:30:00Z");
const approvedAt = new Date("2026-12-15T08:00:00Z");
const session = sessionFromRequest(
  { id: "r9", businessId: "b1", employeeId: "e1", userId: "u1", date: "2026-12-14", startTime: "09:00", endTime: "13:30", workplace: "HOME" },
  "m1",
  { startedAt, endedAt, approvedAt },
);
assert.equal(session.kind, "ATTENDANCE");
assert.equal(session.status, "CLOSED");
assert.equal(session.durationMinutes, 270);
assert.equal(session.taskId, null);
assert.equal(session.workplace, "HOME");
assert.equal(session.source, "MANUAL_REQUEST");
assert.equal(session.requestId, "r9");
assert.equal(session.approvedBy, "m1");
assert.equal(session.approvedAt, approvedAt);
// Same fields as a clock-in shift (plus the new ones): nothing existing is renamed.
for (const field of ["businessId", "employeeId", "userId", "taskId", "kind", "date", "startTime", "endTime", "startedAt", "endedAt", "durationMinutes", "status", "note", "workplace", "workplaceClientId", "workplaceClientName"]) {
  assert.ok(field in session, `shift keeps ${field}`);
}

console.log("attendance manual requests: ok");

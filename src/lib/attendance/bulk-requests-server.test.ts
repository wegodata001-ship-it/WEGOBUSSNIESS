import assert from "node:assert/strict";
import type { ServerActor } from "@/lib/auth/server-actor";
import { approveAttendanceRequests, createAttendanceRequests, MAX_BULK_DAYS } from "@/lib/attendance/requests-server";
import type { AttendanceRequest } from "@/types/work-hours";

/**
 * Bulk completion requests: permissions and input are checked before anything is read or
 * written (this runs without Firestore); "approve selected" goes through the single approval
 * for each request and keeps going when one fails.
 */
const actor = (partial: Partial<ServerActor>): ServerActor => ({
  uid: "u1", businessId: "b-test", employeeId: "e1", role: "EMPLOYEE", permissions: ["workHours.viewOwn"],
  isOwnerOrManager: false, isSuperAdmin: false, ...partial,
});
const employee = actor({});
const manager = actor({ uid: "m1", employeeId: "e9", role: "MANAGER", isOwnerOrManager: true });
const day = { date: "2026-12-10", startTime: "08:00", endTime: "12:00", workplace: "HOME" };

async function main() {
  // Creating: who may ask, and the input.
  assert.deepEqual(await createAttendanceRequests(actor({ employeeId: null }), { days: [day], reason: "x" }), { ok: false, error: "NO_EMPLOYEE", status: 403 });
  assert.deepEqual(await createAttendanceRequests(actor({ permissions: [] }), { days: [day], reason: "x" }), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.deepEqual(await createAttendanceRequests(employee, { days: [], reason: "x" }), { ok: false, error: "NO_DAYS", status: 400 });
  assert.deepEqual(await createAttendanceRequests(employee, { days: [day], reason: "  " }), { ok: false, error: "REASON_REQUIRED", status: 400 });
  assert.deepEqual(
    await createAttendanceRequests(employee, { days: Array.from({ length: MAX_BULK_DAYS + 1 }, () => day), reason: "x" }),
    { ok: false, error: "TOO_MANY_DAYS", status: 400 },
  );

  // Approving selected: managers only.
  const calls: string[] = [];
  type Review = NonNullable<Parameters<typeof approveAttendanceRequests>[2]>;
  const fakeReview: Review = async (_actor, body) => {
    const requestId = String(body.requestId);
    calls.push(`${requestId}:${String(body.action)}`);
    if (requestId === "r2") return { ok: false as const, error: "OVERLAP", status: 409 };
    return { ok: true as const, request: { id: requestId, status: "APPROVED" } as AttendanceRequest & { status: "APPROVED" } } as Awaited<ReturnType<Review>>;
  };
  assert.deepEqual(await approveAttendanceRequests(employee, { requestIds: ["r1"] }, fakeReview), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.deepEqual(calls, [], "an employee's call never reaches the approval");
  assert.deepEqual(await approveAttendanceRequests(manager, { requestIds: [] }, fakeReview), { ok: false, error: "MISSING_PARAMS", status: 400 });

  const result = await approveAttendanceRequests(manager, { requestIds: ["r1", "r2", "r3", "r1", 7] }, fakeReview);
  assert.ok(result.ok);
  assert.deepEqual(calls, ["r1:approve", "r2:approve", "r3:approve"], "each once, in order, as an approval");
  assert.deepEqual(result.ok && result.results.map((item) => [item.requestId, item.ok]), [["r1", true], ["r2", false], ["r3", true]], "one failing does not stop the rest");
  assert.equal(result.ok && !result.results[1]!.ok && result.results[1]!.error, "OVERLAP");

  // workHours.manage may approve too.
  const hoursManager = actor({ permissions: ["workHours.manage"] });
  assert.ok((await approveAttendanceRequests(hoursManager, { requestIds: ["r4"] }, fakeReview)).ok);
  console.log("BULK_REQUESTS_SERVER_TESTS_PASS");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});

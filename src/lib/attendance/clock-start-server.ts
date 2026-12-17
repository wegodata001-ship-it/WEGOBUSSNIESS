import type { Firestore } from "firebase-admin/firestore";
import {
  canSetClockStart,
  firstShiftByEmployee,
  readClockStartInput,
  sanitizeClockStart,
  type ClockStarts,
} from "@/lib/attendance/clock-start";
import type { ServerActor } from "@/lib/auth/server-actor";
import { getAdminDb } from "@/lib/firebase/admin";
import { businessDocPath, employeesPath, workSessionsPath } from "@/lib/firebase/paths";

/** A work session is attendance when it is not a task timer (same rule as isAttendanceSession). */
function isAttendance(data: FirebaseFirestore.DocumentData) {
  return data.kind === "ATTENDANCE" || !data.taskId;
}

/**
 * Read-only: the override and each employee's first attendance shift. With `employeeId`, only
 * that employee's shifts are read. Only the few fields needed are fetched.
 */
export async function readClockStarts(db: Firestore, businessId: string, employeeId?: string | null): Promise<ClockStarts> {
  const sessions = db.collection(workSessionsPath(businessId));
  const query = employeeId ? sessions.where("employeeId", "==", employeeId) : sessions;
  const [businessSnap, sessionsSnap] = await Promise.all([
    db.doc(businessDocPath(businessId)).get(),
    query.select("employeeId", "date", "kind", "taskId").get(),
  ]);
  const rows = sessionsSnap.docs
    .map((docSnap) => docSnap.data())
    .filter(isAttendance)
    .map((data) => ({ employeeId: typeof data.employeeId === "string" ? data.employeeId : "", date: typeof data.date === "string" ? data.date : "" }));
  return {
    override: sanitizeClockStart(businessSnap.data()?.attendanceClockStart),
    byEmployee: firstShiftByEmployee(rows),
  };
}

/** Settings screen: the starts plus every employee's name, for the "actual start" table. */
export async function readClockStartSettings(db: Firestore, businessId: string) {
  const [starts, employeesSnap] = await Promise.all([
    readClockStarts(db, businessId),
    db.collection(employeesPath(businessId)).select("displayName", "status").get(),
  ]);
  const employees = employeesSnap.docs
    .filter((docSnap) => docSnap.get("status") !== "INACTIVE")
    .map((docSnap) => ({ id: docSnap.id, name: String(docSnap.get("displayName") ?? "").trim() || "—" }))
    .sort((left, right) => left.name.localeCompare(right.name, "he"));
  return { ...starts, employees };
}

/** Owner/manager: set the override for everyone, or remove it (null). Writes only this one field. */
export async function setClockStart(actor: ServerActor, body: Record<string, unknown>) {
  if (!canSetClockStart(actor)) return { ok: false as const, error: "FORBIDDEN", status: 403 };
  const value = readClockStartInput(body.clockStart);
  if (value === undefined) return { ok: false as const, error: "BAD_DATE", status: 400 };
  const db = getAdminDb();
  await db.doc(businessDocPath(actor.businessId)).set({ attendanceClockStart: value }, { merge: true });
  return { ok: true as const, ...(await readClockStartSettings(db, actor.businessId)) };
}

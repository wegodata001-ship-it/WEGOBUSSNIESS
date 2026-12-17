import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { isAttendanceSession } from "@/lib/admin/attendance";
import {
  canSetClockStart,
  effectiveClockStart,
  readClockStartInput,
  sanitizeClockStart,
  type ClockStartInfo,
} from "@/lib/attendance/clock-start";
import type { ServerActor } from "@/lib/auth/server-actor";
import { getAdminDb } from "@/lib/firebase/admin";
import { toWorkSession } from "@/lib/firebase/converters";
import { businessDocPath, workSessionsPath } from "@/lib/firebase/paths";

const PAGE = 100;
const MAX_PAGES = 20;

/** Read-only: the date of the business's first attendance shift (task timers are skipped). */
export async function firstShiftDate(db: Firestore, businessId: string): Promise<string | null> {
  let last: DocumentSnapshot | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = db.collection(workSessionsPath(businessId)).orderBy("date", "asc").limit(PAGE);
    if (last) query = query.startAfter(last);
    const snap = await query.get();
    for (const docSnap of snap.docs) {
      const session = toWorkSession(docSnap.id, docSnap.data());
      const date = sanitizeClockStart(session.date);
      if (date && isAttendanceSession(session)) return date;
    }
    if (snap.size < PAGE) return null;
    last = snap.docs[snap.docs.length - 1];
  }
  return null;
}

/**
 * Read-only: the clock start in effect for the business, and where it comes from. The first shift
 * is only looked up when no date is set (or the settings screen asks for it).
 */
export async function readClockStart(db: Firestore, businessId: string, options: { withFirstShift?: boolean } = {}): Promise<ClockStartInfo> {
  const snap = await db.doc(businessDocPath(businessId)).get();
  const configured = sanitizeClockStart(snap.data()?.attendanceClockStart);
  const first = configured && !options.withFirstShift ? null : await firstShiftDate(db, businessId);
  return { clockStart: effectiveClockStart(configured, first), configured, firstShiftDate: first };
}

/** Owner/manager: set the date, or clear it (back to the first shift). Writes only this one field. */
export async function setClockStart(actor: ServerActor, body: Record<string, unknown>) {
  if (!canSetClockStart(actor)) return { ok: false as const, error: "FORBIDDEN", status: 403 };
  const value = readClockStartInput(body.clockStart);
  if (value === undefined) return { ok: false as const, error: "BAD_DATE", status: 400 };
  const db = getAdminDb();
  await db.doc(businessDocPath(actor.businessId)).set({ attendanceClockStart: value }, { merge: true });
  return { ok: true as const, ...(await readClockStart(db, actor.businessId, { withFirstShift: true })) };
}

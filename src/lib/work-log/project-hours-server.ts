import { isSafeDocId } from "@/lib/admin/project-access-rules";
import { canViewProjectSystem } from "@/lib/admin/project-system-write";
import type { ServerActor } from "@/lib/auth/server-actor";
import { todayInTimeZone } from "@/lib/dates/format";
import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getAdminDb } from "@/lib/firebase/admin";
import { businessDocPath, projectDocPath, tasksPath, workLogsPath } from "@/lib/firebase/paths";
import { canViewAllWorkLogs } from "@/lib/work-log/server";
import { sanitizeEntries } from "@/lib/work-log/rules";
import { monthMinutesByProject, monthOf, projectHours, type HoursLog } from "@/lib/work-log/project-hours";

type Fail = { ok: false; error: string; status: number };

async function businessMonth(businessId: string) {
  const snap = await getAdminDb().doc(businessDocPath(businessId)).get();
  const zone = snap.data()?.timezone;
  const today = todayInTimeZone(typeof zone === "string" && zone.trim() ? zone : DEFAULT_TIMEZONE);
  return { today, month: monthOf(today) };
}

async function taskProjectMap(businessId: string) {
  const snap = await getAdminDb().collection(tasksPath(businessId)).select("projectId").get();
  const map = new Map<string, string>();
  for (const docSnap of snap.docs) {
    const projectId = docSnap.get("projectId");
    if (typeof projectId === "string" && projectId) map.set(docSnap.id, projectId);
  }
  return map;
}

/** Work logs (read-only), optionally from a first day on. Only the fields the totals need. */
async function readLogs(businessId: string, fromDate?: string): Promise<HoursLog[]> {
  let query = getAdminDb().collection(workLogsPath(businessId)).select("employeeId", "date", "entries");
  if (fromDate) query = query.where("date", ">=", fromDate);
  const snap = await query.get();
  return snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      employeeId: typeof data.employeeId === "string" ? data.employeeId : "",
      date: typeof data.date === "string" ? data.date : "",
      entries: sanitizeEntries(data.entries),
    };
  });
}

/** Hours of one project from the work log. Per-employee split only for people who may see everyone's logs. */
export async function getProjectHours(actor: ServerActor, projectId: string) {
  if (!canViewProjectSystem(actor)) return { ok: false, error: "FORBIDDEN", status: 403 } satisfies Fail;
  if (!isSafeDocId(projectId)) return { ok: false, error: "NOT_FOUND", status: 404 } satisfies Fail;
  const project = await getAdminDb().doc(projectDocPath(actor.businessId, projectId)).get();
  if (!project.exists) return { ok: false, error: "NOT_FOUND", status: 404 } satisfies Fail;
  const [{ month }, taskProject, logs] = await Promise.all([
    businessMonth(actor.businessId),
    taskProjectMap(actor.businessId),
    readLogs(actor.businessId),
  ]);
  const hours = projectHours({ logs, projectId, taskProject, month });
  return {
    ok: true as const,
    month,
    ...hours,
    byEmployee: canViewAllWorkLogs(actor) ? hours.byEmployee : null,
  };
}

/** Minutes per project this month — for the department tiles. */
export async function getMonthHoursByProject(actor: ServerActor) {
  if (!canViewProjectSystem(actor)) return { ok: false, error: "FORBIDDEN", status: 403 } satisfies Fail;
  const { month } = await businessMonth(actor.businessId);
  const [taskProject, logs] = await Promise.all([
    taskProjectMap(actor.businessId),
    readLogs(actor.businessId, `${month}-01`),
  ]);
  return { ok: true as const, month, minutes: monthMinutesByProject({ logs, taskProject, month }) };
}

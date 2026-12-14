import { FieldValue } from "firebase-admin/firestore";
import { writeActivity } from "@/lib/admin/activity";
import { removeProjectSystemFile, storeProjectSystemFile } from "@/lib/admin/project-system-assets";
import { isAllowedProjectSystemFile } from "@/lib/admin/project-system-rules";
import { canManageProjectSystem, canViewProjectSystem } from "@/lib/admin/project-system-write";
import {
  canAddProjectUpdates,
  isReleaseDocument,
  sanitizeFix,
  sanitizeRelease,
  sortNewestFirst,
  type ProjectFix,
  type ProjectRelease,
} from "@/lib/admin/project-updates-rules";
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { isSafeDocId } from "@/lib/admin/project-access-rules";
import type { ServerActor } from "@/lib/auth/server-actor";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  projectDocPath,
  projectFixesPath,
  projectMaintenanceLogsPath,
  projectReleasesPath,
  tasksPath,
} from "@/lib/firebase/paths";

type Fail = { ok: false; error: string; status: number };

function fail(error: string, status: number): Fail {
  return { ok: false, error, status };
}

function iso(value: unknown) {
  const date = value instanceof Date ? value : typeof (value as { toDate?: () => Date })?.toDate === "function" ? (value as { toDate: () => Date }).toDate() : null;
  return date ? date.toISOString() : null;
}

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function strOrNull(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

/** The project plus who may add / delete updates on it. */
async function access(actor: ServerActor, projectId: string) {
  if (!canViewProjectSystem(actor)) return fail("FORBIDDEN", 403);
  const db = getAdminDb();
  const project = isSafeDocId(projectId) ? await db.doc(projectDocPath(actor.businessId, projectId)).get() : null;
  if (!project?.exists) return fail("NOT_FOUND", 404);
  const isManager = canManageProjectSystem(actor);
  let canAdd = isManager;
  if (!canAdd && actor.employeeId) {
    const tasks = await db.collection(tasksPath(actor.businessId)).where("projectId", "==", projectId)
      .select("assigneeId", "assigneeEmployeeId", "collaboratorIds", "assigneeEmployeeIds", "participantIds", "deletedAt").get();
    const onTask = tasks.docs.some((docSnap) => !docSnap.get("deletedAt") && isEmployeeOnTask(docSnap.data(), actor.employeeId));
    const details = project.get("systemDetails") as Record<string, unknown> | undefined;
    canAdd = canAddProjectUpdates({
      isManager,
      employeeId: actor.employeeId,
      projectManagerId: strOrNull(project.get("managerEmployeeId")),
      systemOwnerId: strOrNull(details?.ownerEmployeeId),
      taskEmployeeIds: onTask ? [actor.employeeId] : [],
    });
  }
  return { ok: true as const, project, canAdd, canDelete: isManager };
}

function toFix(id: string, data: Record<string, unknown>): ProjectFix {
  return {
    id,
    date: str(data.date),
    description: str(data.description),
    doerEmployeeId: strOrNull(data.doerEmployeeId),
    minutes: typeof data.minutes === "number" ? data.minutes : null,
    taskId: strOrNull(data.taskId),
    releaseId: strOrNull(data.releaseId),
    legacy: false,
    createdAt: iso(data.createdAt),
  };
}

function toRelease(id: string, data: Record<string, unknown>): ProjectRelease {
  return {
    id,
    date: str(data.date),
    name: str(data.name),
    notes: str(data.notes),
    link: strOrNull(data.link),
    fixIds: Array.isArray(data.fixIds) ? data.fixIds.filter((item): item is string => typeof item === "string") : [],
    fileId: strOrNull(data.fileId),
    fileName: str(data.fileName),
    createdAt: iso(data.createdAt),
  };
}

const LEGACY_PREFIX = "m_";

/** Fixes (with the older maintenance-log records), releases, and what the viewer may do. */
export async function listProjectUpdates(actor: ServerActor, projectId: string) {
  const allowed = await access(actor, projectId);
  if (!allowed.ok) return allowed;
  const db = getAdminDb();
  const [fixesSnap, releasesSnap, logsSnap] = await Promise.all([
    db.collection(projectFixesPath(actor.businessId, projectId)).get(),
    db.collection(projectReleasesPath(actor.businessId, projectId)).get(),
    db.collection(projectMaintenanceLogsPath(actor.businessId, projectId)).get(),
  ]);
  const fixes = fixesSnap.docs.map((docSnap) => toFix(docSnap.id, docSnap.data()));
  for (const docSnap of logsSnap.docs) {
    const data = docSnap.data();
    const createdAt = iso(data.createdAt);
    const title = str(data.title);
    const body = str(data.body);
    fixes.push({
      id: `${LEGACY_PREFIX}${docSnap.id}`,
      date: createdAt ? createdAt.slice(0, 10) : "",
      description: body ? `${title} — ${body}` : title,
      doerEmployeeId: strOrNull(data.createdByEmployeeId),
      minutes: null,
      taskId: null,
      releaseId: null,
      legacy: true,
      createdAt,
    });
  }
  return {
    ok: true as const,
    fixes: sortNewestFirst(fixes),
    releases: sortNewestFirst(releasesSnap.docs.map((docSnap) => toRelease(docSnap.id, docSnap.data()))),
    canAdd: allowed.canAdd,
    canDelete: allowed.canDelete,
  };
}

export async function addProjectFix(actor: ServerActor, projectId: string, raw: unknown) {
  const allowed = await access(actor, projectId);
  if (!allowed.ok) return allowed;
  if (!allowed.canAdd) return fail("FORBIDDEN", 403);
  const parsed = sanitizeFix(raw);
  if (!parsed.ok) return fail(parsed.error, 400);
  const ref = getAdminDb().collection(projectFixesPath(actor.businessId, projectId)).doc();
  await ref.set({
    businessId: actor.businessId,
    projectId,
    ...parsed.fix,
    releaseId: null,
    createdAt: new Date(),
    createdByUserId: actor.uid,
    createdByEmployeeId: actor.employeeId ?? null,
  });
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "addProjectFix",
    entityType: "project",
    entityId: projectId,
    message: `נוסף תיקון: ${parsed.fix.description.slice(0, 80)}`,
  });
  return { ok: true as const, id: ref.id };
}

/**
 * A system release: details + the chosen fixes + a required document (PDF / Word / image).
 * The document is saved with the project's documents, marked as a release document.
 */
export async function addProjectRelease(actor: ServerActor, projectId: string, raw: unknown, file: File | null) {
  const allowed = await access(actor, projectId);
  if (!allowed.ok) return allowed;
  if (!allowed.canAdd) return fail("FORBIDDEN", 403);
  const parsed = sanitizeRelease(raw);
  if (!parsed.ok) return fail(parsed.error, 400);
  if (!file || !(file.size > 0)) return fail("DOCUMENT_REQUIRED", 400);
  if (!isReleaseDocument(file.name)) return fail("DOCUMENT_TYPE", 400);
  const fileCheck = isAllowedProjectSystemFile(file);
  if (!fileCheck.ok) return fail(fileCheck.error, 400);

  const db = getAdminDb();
  const fixes = db.collection(projectFixesPath(actor.businessId, projectId));
  // Only fixes of this project that are not in another release yet.
  const fixSnaps = parsed.release.fixIds.length ? await db.getAll(...parsed.release.fixIds.map((id) => fixes.doc(id))) : [];
  const fixIds = fixSnaps.filter((snap) => snap.exists && !snap.get("releaseId")).map((snap) => snap.id);

  const ref = db.collection(projectReleasesPath(actor.businessId, projectId)).doc();
  const stored = await storeProjectSystemFile({
    businessId: actor.businessId,
    projectId,
    file,
    name: `${parsed.release.name} — ${file.name}`,
    uploadedByUserId: actor.uid,
    extra: { kind: "RELEASE", releaseId: ref.id },
  });
  if (!stored.ok) return stored;

  try {
    const batch = db.batch();
    batch.set(ref, {
      businessId: actor.businessId,
      projectId,
      ...parsed.release,
      fixIds,
      fileId: stored.id,
      fileName: stored.fileName,
      createdAt: new Date(),
      createdByUserId: actor.uid,
      createdByEmployeeId: actor.employeeId ?? null,
    });
    for (const id of fixIds) batch.update(fixes.doc(id), { releaseId: ref.id });
    await batch.commit();
  } catch {
    await removeProjectSystemFile(actor.businessId, projectId, stored.id);
    return fail("SAVE_FAILED", 500);
  }

  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "addProjectRelease",
    entityType: "project",
    entityId: projectId,
    message: `עדכון מערכת: ${parsed.release.name}`,
  });
  return { ok: true as const, id: ref.id };
}

/** Managers only. A release takes its document with it and frees its fixes. */
export async function deleteProjectUpdate(actor: ServerActor, projectId: string, kind: unknown, id: string) {
  const allowed = await access(actor, projectId);
  if (!allowed.ok) return allowed;
  if (!allowed.canDelete) return fail("FORBIDDEN", 403);
  if (!isSafeDocId(id)) return fail("NOT_FOUND", 404);
  const db = getAdminDb();

  if (kind === "fix") {
    if (id.startsWith(LEGACY_PREFIX)) {
      await db.collection(projectMaintenanceLogsPath(actor.businessId, projectId)).doc(id.slice(LEGACY_PREFIX.length)).delete();
    } else {
      const ref = db.collection(projectFixesPath(actor.businessId, projectId)).doc(id);
      const snap = await ref.get();
      if (!snap.exists) return fail("NOT_FOUND", 404);
      const releaseId = strOrNull(snap.get("releaseId"));
      const batch = db.batch();
      batch.delete(ref);
      if (releaseId) {
        const releaseRef = db.collection(projectReleasesPath(actor.businessId, projectId)).doc(releaseId);
        if ((await releaseRef.get()).exists) batch.update(releaseRef, { fixIds: FieldValue.arrayRemove(id) });
      }
      await batch.commit();
    }
  } else if (kind === "release") {
    const ref = db.collection(projectReleasesPath(actor.businessId, projectId)).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return fail("NOT_FOUND", 404);
    const release = toRelease(snap.id, snap.data() ?? {});
    const fixes = db.collection(projectFixesPath(actor.businessId, projectId));
    const fixSnaps = release.fixIds.length ? await db.getAll(...release.fixIds.map((fixId) => fixes.doc(fixId))) : [];
    const batch = db.batch();
    for (const fixSnap of fixSnaps) if (fixSnap.exists) batch.update(fixSnap.ref, { releaseId: null });
    batch.delete(ref);
    await batch.commit();
    if (release.fileId) await removeProjectSystemFile(actor.businessId, projectId, release.fileId);
  } else {
    return fail("BAD_KIND", 400);
  }

  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: kind === "release" ? "deleteProjectRelease" : "deleteProjectFix",
    entityType: "project",
    entityId: projectId,
    message: kind === "release" ? "נמחק עדכון מערכת" : "נמחק תיקון",
  });
  return { ok: true as const };
}

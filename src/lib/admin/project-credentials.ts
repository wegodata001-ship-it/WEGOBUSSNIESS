import { FieldValue } from "firebase-admin/firestore";
import { writeActivity } from "@/lib/admin/activity";
import {
  LEGACY_ACCESS_ROW_ID,
  isSafeDocId,
  MAX_ACCESS_ROWS,
  sanitizeAccessRow,
  toAccessRowView,
  type AccessRowView,
} from "@/lib/admin/project-access-rules";
import { parseOptionalHttpsUrl } from "@/lib/admin/project-system-rules";
import { actorCan, type ServerActor } from "@/lib/auth/server-actor";
import { getAdminDb } from "@/lib/firebase/admin";
import { projectAccessRowsPath, projectCredentialsDocPath, projectDocPath } from "@/lib/firebase/paths";
import {
  accessRowAad,
  decryptSecret,
  encryptSecret,
  isProjectCredentialsEncryptionConfigured,
  projectCredentialAad,
  toEncryptedRecord,
} from "@/lib/security/project-credentials-crypto";

/**
 * "פרטי גישה למערכת" of a project: rows of user type / username / password / link / note.
 * Passwords are encrypted on the server (AES-256-GCM) and leave it only one at a time,
 * on "show" or "copy", with an activity record of who and when. Firestore denies the browser.
 */

type Fail = { ok: false; error: string; status: number };

function fail(error: string, status: number): Fail {
  return { ok: false, error, status };
}

/** Owners, managers and anyone with "projects.manage". Regular employees never see the block. */
export function canManageProjectCredentials(actor: ServerActor) {
  return actor.isSuperAdmin || actor.isOwnerOrManager || actorCan(actor, "projects.manage");
}

async function loadProject(businessId: string, projectId: string) {
  if (!isSafeDocId(projectId)) return null;
  const snap = await getAdminDb().doc(projectDocPath(businessId, projectId)).get();
  return snap.exists ? snap : null;
}

function legacyRef(businessId: string, projectId: string) {
  return getAdminDb().doc(projectCredentialsDocPath(businessId, projectId));
}

function rowsRef(businessId: string, projectId: string) {
  return getAdminDb().collection(projectAccessRowsPath(businessId, projectId));
}

function systemDetailsOf(data: Record<string, unknown> | undefined) {
  const details = data?.systemDetails;
  return details && typeof details === "object" ? (details as Record<string, unknown>) : {};
}

/** Rows (without passwords), the system link and whether passwords can be saved. */
export async function listProjectAccess(actor: ServerActor, projectId: string) {
  if (!canManageProjectCredentials(actor)) return fail("FORBIDDEN", 403);
  const project = await loadProject(actor.businessId, projectId);
  if (!project) return fail("NOT_FOUND", 404);
  const details = systemDetailsOf(project.data());
  const [rowsSnap, legacySnap] = await Promise.all([
    rowsRef(actor.businessId, projectId).get(),
    legacyRef(actor.businessId, projectId).get(),
  ]);
  const rows: AccessRowView[] = rowsSnap.docs
    .map((docSnap) => ({ view: toAccessRowView(docSnap.id, docSnap.data()), order: Number(docSnap.get("order") ?? 0) }))
    .sort((left, right) => left.order - right.order)
    .map((item) => item.view);
  // The project's old single password (before rows) is shown as a first row until it is edited or deleted.
  const legacyData = legacySnap.exists ? legacySnap.data() ?? {} : null;
  if (legacyData && typeof legacyData.ciphertext === "string" && legacyData.ciphertext) {
    rows.unshift({
      id: LEGACY_ACCESS_ROW_ID,
      userType: "",
      username: typeof details.username === "string" ? details.username : "",
      link: typeof details.adminUrl === "string" && details.adminUrl ? details.adminUrl : null,
      note: "",
      hasPassword: true,
      legacy: true,
      updatedAt: null,
    });
  }
  return {
    ok: true as const,
    encryptionReady: isProjectCredentialsEncryptionConfigured(),
    systemUrl: typeof details.systemUrl === "string" && details.systemUrl ? details.systemUrl : null,
    rows,
  };
}

async function legacyPassword(businessId: string, projectId: string) {
  const snap = await legacyRef(businessId, projectId).get();
  if (!snap.exists) return { ok: false as const, error: "NOT_FOUND" };
  const data = snap.data() ?? {};
  if (data.businessId !== businessId || data.projectId !== projectId) return { ok: false as const, error: "FORBIDDEN" };
  return decryptSecret({ record: toEncryptedRecord(data), aad: projectCredentialAad(businessId, projectId) });
}

async function clearLegacy(actor: ServerActor, projectId: string) {
  await legacyRef(actor.businessId, projectId).delete().catch(() => undefined);
  await getAdminDb().doc(projectDocPath(actor.businessId, projectId)).set({
    systemDetails: { passwordConfigured: false, passwordSecretRef: null, updatedAt: new Date(), updatedByUserId: actor.uid },
    updatedAt: new Date(),
  }, { merge: true });
}

/**
 * Adds or edits a row. An empty password on edit keeps the stored one.
 * Without the encryption key a row with a password is refused (nothing is saved).
 * Editing the old single password turns it into a regular row.
 */
export async function saveProjectAccessRow(actor: ServerActor, projectId: string, rowId: string | null, raw: unknown) {
  if (!canManageProjectCredentials(actor)) return fail("FORBIDDEN", 403);
  const parsed = sanitizeAccessRow(raw);
  if (!parsed.ok) return fail(parsed.error, 400);
  const input = parsed.row;
  const project = await loadProject(actor.businessId, projectId);
  if (!project) return fail("NOT_FOUND", 404);

  if (rowId && !isSafeDocId(rowId)) return fail("NOT_FOUND", 404);
  const legacy = rowId === LEGACY_ACCESS_ROW_ID;
  const collection = rowsRef(actor.businessId, projectId);
  const existingSnap = rowId && !legacy ? await collection.doc(rowId).get() : null;
  if (existingSnap && !existingSnap.exists) return fail("NOT_FOUND", 404);

  // The password to store: the new one, the old single password (when converting it), or none.
  let plaintext = input.password;
  if (!plaintext && legacy && !input.clearPassword) {
    const old = await legacyPassword(actor.businessId, projectId);
    if (!old.ok) return fail(old.error === "ENCRYPTION_NOT_CONFIGURED" ? old.error : "DECRYPT_FAILED", old.error === "ENCRYPTION_NOT_CONFIGURED" ? 503 : 500);
    plaintext = old.password;
  }
  if (plaintext && !isProjectCredentialsEncryptionConfigured()) return fail("ENCRYPTION_NOT_CONFIGURED", 503);

  if (!existingSnap) {
    const count = (await collection.count().get()).data().count;
    if (count >= MAX_ACCESS_ROWS) return fail("TOO_MANY_ROWS", 400);
  }
  const ref = existingSnap ? existingSnap.ref : collection.doc();
  const now = new Date();
  const fields: Record<string, unknown> = {
    businessId: actor.businessId,
    projectId,
    userType: input.userType,
    username: input.username,
    link: input.link,
    note: input.note,
    updatedAt: now,
    updatedByUserId: actor.uid,
  };
  if (plaintext) {
    const encrypted = encryptSecret({ plaintext, aad: accessRowAad(actor.businessId, projectId, ref.id) });
    if ("error" in encrypted) return fail(encrypted.error, encrypted.error === "ENCRYPTION_NOT_CONFIGURED" ? 503 : 400);
    Object.assign(fields, encrypted);
  } else if (input.clearPassword) {
    Object.assign(fields, {
      ciphertext: FieldValue.delete(),
      iv: FieldValue.delete(),
      authTag: FieldValue.delete(),
      keyVersion: FieldValue.delete(),
      algorithm: FieldValue.delete(),
    });
  }
  if (!existingSnap) {
    fields.createdAt = now;
    fields.createdByUserId = actor.uid;
    fields.order = legacy ? -1 : now.getTime();
  }
  await ref.set(fields, { merge: true });
  if (legacy) await clearLegacy(actor, projectId);

  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: existingSnap ? "updateProjectAccessRow" : "addProjectAccessRow",
    entityType: "project",
    entityId: projectId,
    message: `${existingSnap ? "עודכנו" : "נוספו"} פרטי גישה למערכת${input.userType ? `: ${input.userType}` : ""}`,
  });
  return { ok: true as const, id: ref.id };
}

export async function deleteProjectAccessRow(actor: ServerActor, projectId: string, rowId: string) {
  if (!canManageProjectCredentials(actor)) return fail("FORBIDDEN", 403);
  if (!isSafeDocId(rowId)) return fail("NOT_FOUND", 404);
  if (!(await loadProject(actor.businessId, projectId))) return fail("NOT_FOUND", 404);
  if (rowId === LEGACY_ACCESS_ROW_ID) {
    await clearLegacy(actor, projectId);
  } else {
    const ref = rowsRef(actor.businessId, projectId).doc(rowId);
    if (!(await ref.get()).exists) return fail("NOT_FOUND", 404);
    await ref.delete();
  }
  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: "deleteProjectAccessRow",
    entityType: "project",
    entityId: projectId,
    message: "נמחקה שורת פרטי גישה למערכת",
  });
  return { ok: true as const };
}

/** One password, on "show" or "copy". Every call is recorded (who, when, which row). */
export async function revealProjectAccessPassword(actor: ServerActor, projectId: string, rowId: string, purpose: "view" | "copy") {
  if (!canManageProjectCredentials(actor)) return fail("FORBIDDEN", 403);
  if (!isProjectCredentialsEncryptionConfigured()) return fail("ENCRYPTION_NOT_CONFIGURED", 503);
  if (!isSafeDocId(rowId)) return fail("NOT_FOUND", 404);
  if (!(await loadProject(actor.businessId, projectId))) return fail("NOT_FOUND", 404);

  let label = "";
  let result: Awaited<ReturnType<typeof legacyPassword>>;
  if (rowId === LEGACY_ACCESS_ROW_ID) {
    result = await legacyPassword(actor.businessId, projectId);
  } else {
    const snap = await rowsRef(actor.businessId, projectId).doc(rowId).get();
    if (!snap.exists) return fail("NOT_FOUND", 404);
    const data = snap.data() ?? {};
    if (data.businessId !== actor.businessId || data.projectId !== projectId) return fail("FORBIDDEN", 403);
    if (typeof data.ciphertext !== "string" || !data.ciphertext) return fail("NO_PASSWORD", 404);
    label = typeof data.userType === "string" ? data.userType : "";
    result = decryptSecret({ record: toEncryptedRecord(data), aad: accessRowAad(actor.businessId, projectId, rowId) });
  }
  if (!result.ok) return fail(result.error, result.error === "ENCRYPTION_NOT_CONFIGURED" ? 503 : result.error === "NOT_FOUND" ? 404 : 500);

  await writeActivity({
    businessId: actor.businessId,
    actorUserId: actor.uid,
    action: purpose === "copy" ? "copyProjectAccessPassword" : "viewProjectAccessPassword",
    entityType: "project",
    entityId: projectId,
    message: `${purpose === "copy" ? "הועתקה" : "נצפתה"} סיסמת גישה למערכת${label ? `: ${label}` : ""}`,
    meta: { rowId },
  });
  return { ok: true as const, password: result.password };
}

/** The system link at the top of the block (same field as in the "system" tab). */
export async function setProjectSystemUrl(actor: ServerActor, projectId: string, url: unknown) {
  if (!canManageProjectCredentials(actor)) return fail("FORBIDDEN", 403);
  const raw = typeof url === "string" ? url.trim() : "";
  const parsed = raw ? parseOptionalHttpsUrl(raw) : null;
  if (raw && !parsed) return fail("BAD_LINK", 400);
  if (!isSafeDocId(projectId)) return fail("NOT_FOUND", 404);
  const ref = getAdminDb().doc(projectDocPath(actor.businessId, projectId));
  if (!(await ref.get()).exists) return fail("NOT_FOUND", 404);
  const now = new Date();
  await ref.set({ systemDetails: { systemUrl: parsed, updatedAt: now, updatedByUserId: actor.uid }, updatedAt: now }, { merge: true });
  return { ok: true as const, systemUrl: parsed };
}

import { parseOptionalHttpsUrl } from "@/lib/admin/project-system-rules";
import { isDateOnly } from "@/lib/dates/format";

/**
 * "עדכונים ותיקונים" of a project: fixes (date, what, who, time, task) and
 * system releases (date, name/version, included fixes, link, required document).
 */

export const RELEASE_DOC_EXT = new Set(["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp", "gif"]);
export const RELEASE_DOC_ACCEPT = [...RELEASE_DOC_EXT].map((ext) => `.${ext}`).join(",");
export const MAX_FIX_MINUTES = 24 * 60;

export type ProjectFix = {
  id: string;
  date: string;
  description: string;
  doerEmployeeId: string | null;
  minutes: number | null;
  taskId: string | null;
  releaseId: string | null;
  /** Older "maintenance log" record of the system tab, shown with the fixes. */
  legacy: boolean;
  createdAt: string | null;
};

export type ProjectRelease = {
  id: string;
  date: string;
  name: string;
  notes: string;
  link: string | null;
  fixIds: string[];
  fileId: string | null;
  fileName: string;
  createdAt: string | null;
};

export type FixInput = Pick<ProjectFix, "date" | "description" | "doerEmployeeId" | "minutes" | "taskId">;
export type ReleaseInput = Pick<ProjectRelease, "date" | "name" | "notes" | "link" | "fixIds">;

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalId(value: unknown) {
  const id = text(value, 128);
  return /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}

export function sanitizeFix(raw: unknown): { ok: true; fix: FixInput } | { ok: false; error: "BAD_DATE" | "DESCRIPTION_REQUIRED" | "BAD_MINUTES" } {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const date = text(data.date, 10);
  if (!isDateOnly(date)) return { ok: false, error: "BAD_DATE" };
  const description = text(data.description, 2000);
  if (!description) return { ok: false, error: "DESCRIPTION_REQUIRED" };
  let minutes: number | null = null;
  if (data.minutes !== null && data.minutes !== undefined && data.minutes !== "") {
    const value = Number(data.minutes);
    if (!Number.isFinite(value) || value <= 0 || value > MAX_FIX_MINUTES) return { ok: false, error: "BAD_MINUTES" };
    minutes = Math.round(value);
  }
  return {
    ok: true,
    fix: { date, description, doerEmployeeId: optionalId(data.doerEmployeeId), minutes, taskId: optionalId(data.taskId) },
  };
}

export function sanitizeRelease(raw: unknown): { ok: true; release: ReleaseInput } | { ok: false; error: "BAD_DATE" | "NAME_REQUIRED" | "BAD_LINK" } {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const date = text(data.date, 10);
  if (!isDateOnly(date)) return { ok: false, error: "BAD_DATE" };
  const name = text(data.name, 120);
  if (!name) return { ok: false, error: "NAME_REQUIRED" };
  const linkText = text(data.link, 500);
  const link = linkText ? parseOptionalHttpsUrl(linkText) : null;
  if (linkText && !link) return { ok: false, error: "BAD_LINK" };
  const fixIds = Array.isArray(data.fixIds)
    ? [...new Set(data.fixIds.map(optionalId).filter((id): id is string => Boolean(id)))].slice(0, 200)
    : [];
  return { ok: true, release: { date, name, notes: text(data.notes, 4000), link, fixIds } };
}

/** The release document: PDF / Word / image only. */
export function isReleaseDocument(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return RELEASE_DOC_EXT.has(ext);
}

/**
 * Who may add fixes / releases: managers, or an employee assigned to the project
 * (project manager, system owner, or on one of its tasks). Deleting is for managers only.
 */
export function canAddProjectUpdates(input: {
  isManager: boolean;
  employeeId: string | null;
  projectManagerId: string | null;
  systemOwnerId: string | null;
  taskEmployeeIds: Iterable<string>;
}) {
  if (input.isManager) return true;
  if (!input.employeeId) return false;
  if (input.employeeId === input.projectManagerId || input.employeeId === input.systemOwnerId) return true;
  for (const id of input.taskEmployeeIds) if (id === input.employeeId) return true;
  return false;
}

/** Newest first: by date, then by creation time. */
export function sortNewestFirst<T extends { date: string; createdAt: string | null }>(items: T[]) {
  return [...items].sort((left, right) => right.date.localeCompare(left.date) || (right.createdAt ?? "").localeCompare(left.createdAt ?? ""));
}

/** Fixes that can still be picked for a new release. */
export function unassignedFixes(fixes: ProjectFix[]) {
  return fixes.filter((fix) => !fix.releaseId && !fix.legacy);
}

export function normalizeProjectProgress(value: unknown): number {
  if (value == null || value === "") return 0;
  const parsed = typeof value === "number" ? value : Number(String(value).trim().replace("%", ""));
  if (!Number.isFinite(parsed)) return 0;
  // Guard against accidental 0–1 fractions being treated as whole percents.
  // Only map (0,1] → percent when the value is a pure fraction (e.g. 1 or 0.5),
  // never remap integers 2–100.
  const asPercent = parsed > 0 && parsed <= 1 && String(value).trim().includes(".")
    ? parsed * 100
    : parsed;
  return Math.min(100, Math.max(0, Math.round(asPercent)));
}

/** Card/UI display: always the stored project field, never task-derived %. */
export function displayProjectProgress(project: { progress?: unknown } | null | undefined) {
  return normalizeProjectProgress(project?.progress);
}

export function isCompletedTaskStatus(status: string | null | undefined) {
  return status === "COMPLETED" || status === "DONE";
}

/** Task-derived progress for analytics only — must not overwrite manual project.progress. */
export function computeProjectProgress(tasks: Array<{ status?: string | null }>) {
  if (!tasks.length) return 0;
  const done = tasks.filter((task) => isCompletedTaskStatus(task.status)).length;
  return normalizeProjectProgress((done / tasks.length) * 100);
}

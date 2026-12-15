/**
 * "סוג משימה" — the business's own list of task types, stored on the task as `taskType` (an id).
 *
 * The starting list lives here, in code: nothing is written to the database until a manager adds,
 * renames, turns off or removes a type. Then the whole list is saved in one settings document.
 * Older tasks keep their old ids (GENERAL, CALL, SYSTEMS…): "GENERAL" means "no type", the others
 * still show their old name.
 */

export type TaskTypeDef = {
  id: string;
  /** Name set by a manager. Empty on a starting type that was never renamed: the app's own name is shown. */
  name: string;
  active: boolean;
  sortOrder: number;
};

/** The empty choice ("ללא סוג"). Older tasks were saved with it. */
export const NO_TASK_TYPE = "GENERAL";

export const DEFAULT_TASK_TYPE_IDS = [
  "DAILY_ROUTINE",
  "BOOKKEEPING",
  "SYSTEM_DEV",
  "SYSTEM_UPDATES",
  "CLIENT_CONTACT",
  "SUPPORT",
  "MARKETING",
  "OTHER",
] as const;

/** Ids from before the list could be edited; they keep their names on old tasks. */
export const LEGACY_TASK_TYPE_IDS = ["WORK", "CALL", "MEETING", "PHOTO", "SYSTEMS", "MANAGEMENT"] as const;

/** A starting or older id: its name comes from the language files (taskType.<id>). */
export function isBuiltInTaskType(id: string) {
  return (DEFAULT_TASK_TYPE_IDS as readonly string[]).includes(id) || (LEGACY_TASK_TYPE_IDS as readonly string[]).includes(id);
}

export const DEFAULT_TASK_TYPES: TaskTypeDef[] = DEFAULT_TASK_TYPE_IDS.map((id, index) => ({
  id,
  name: "",
  active: true,
  sortOrder: (index + 1) * 10,
}));

export const MAX_TASK_TYPES = 60;
export const MAX_TASK_TYPE_NAME = 40;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Any stored value → a type id; empty or broken → "GENERAL" (no type). */
export function sanitizeTaskTypeId(value: unknown): string {
  if (typeof value !== "string") return NO_TASK_TYPE;
  const id = value.trim();
  return ID.test(id) ? id : NO_TASK_TYPE;
}

export function hasTaskType(id: string | null | undefined) {
  return Boolean(id) && id !== NO_TASK_TYPE;
}

function cleanName(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, MAX_TASK_TYPE_NAME) : "";
}

/** The stored list (or nothing yet) → the list to show. Never empty: no stored list = the starting list. */
export function resolveTaskTypes(stored: unknown): TaskTypeDef[] {
  if (!Array.isArray(stored) || !stored.length) return DEFAULT_TASK_TYPES.map((item) => ({ ...item }));
  const seen = new Set<string>();
  const out: TaskTypeDef[] = [];
  for (const raw of stored.slice(0, MAX_TASK_TYPES)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = sanitizeTaskTypeId(item.id);
    if (id === NO_TASK_TYPE || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: cleanName(item.name),
      active: item.active !== false,
      sortOrder: typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder) ? item.sortOrder : (out.length + 1) * 10,
    });
  }
  if (!out.length) return DEFAULT_TASK_TYPES.map((item) => ({ ...item }));
  return out.sort((left, right) => left.sortOrder - right.sortOrder);
}

/**
 * The name of a type. `builtInName` gives the app's own name for a starting/older id
 * (from the language files); a name set by a manager always wins.
 */
export function taskTypeName(
  id: string | null | undefined,
  types: ReadonlyArray<TaskTypeDef>,
  builtInName: (id: string) => string,
): string {
  if (!hasTaskType(id)) return "";
  const def = types.find((item) => item.id === id);
  if (def?.name) return def.name;
  return builtInName(id!) || id!;
}

/** Choices for the task window: active types, plus the task's own type when it is off or an older one. */
export function taskTypeOptions(types: ReadonlyArray<TaskTypeDef>, current: string | null | undefined) {
  const active = types.filter((item) => item.active);
  if (!hasTaskType(current) || active.some((item) => item.id === current)) return active;
  const own = types.find((item) => item.id === current) ?? { id: current!, name: "", active: false, sortOrder: Number.MAX_SAFE_INTEGER };
  return [...active, own];
}

export type TaskTypeChange =
  | { action: "add"; name: string; id: string }
  | { action: "rename"; id: string; name: string }
  | { action: "setActive"; id: string; active: boolean }
  | { action: "remove"; id: string };

export type TaskTypeChangeError = "NAME_REQUIRED" | "DUPLICATE_NAME" | "NOT_FOUND" | "IN_USE" | "TOO_MANY" | "LAST_ACTIVE";

/**
 * One change by a manager on the current list. `nameOf` gives a type's shown name (to stop two
 * types with the same name); `inUse` says whether a task already has the type (such a type can only
 * be turned off, not removed).
 */
export function applyTaskTypeChange(
  types: ReadonlyArray<TaskTypeDef>,
  change: TaskTypeChange,
  nameOf: (def: TaskTypeDef) => string,
  inUse = false,
): { ok: true; types: TaskTypeDef[]; id: string } | { ok: false; error: TaskTypeChangeError } {
  const list = types.map((item) => ({ ...item }));
  const sameName = (name: string, skipId?: string) => list.some(
    (item) => item.id !== skipId && nameOf(item).trim().toLowerCase() === name.toLowerCase(),
  );
  if (change.action === "add") {
    const name = cleanName(change.name);
    if (!name) return { ok: false, error: "NAME_REQUIRED" };
    if (sameName(name)) return { ok: false, error: "DUPLICATE_NAME" };
    if (list.length >= MAX_TASK_TYPES) return { ok: false, error: "TOO_MANY" };
    const id = sanitizeTaskTypeId(change.id);
    if (id === NO_TASK_TYPE || list.some((item) => item.id === id)) return { ok: false, error: "NOT_FOUND" };
    const sortOrder = Math.max(0, ...list.map((item) => item.sortOrder)) + 10;
    list.push({ id, name, active: true, sortOrder });
    return { ok: true, types: list, id };
  }
  const index = list.findIndex((item) => item.id === change.id);
  if (index < 0) return { ok: false, error: "NOT_FOUND" };
  if (change.action === "rename") {
    const name = cleanName(change.name);
    if (!name) return { ok: false, error: "NAME_REQUIRED" };
    if (sameName(name, change.id)) return { ok: false, error: "DUPLICATE_NAME" };
    list[index] = { ...list[index], name };
    return { ok: true, types: list, id: change.id };
  }
  if (change.action === "setActive") {
    if (!change.active && list.filter((item) => item.active).length <= 1 && list[index].active) {
      return { ok: false, error: "LAST_ACTIVE" };
    }
    list[index] = { ...list[index], active: change.active };
    return { ok: true, types: list, id: change.id };
  }
  if (inUse) return { ok: false, error: "IN_USE" };
  if (list.length <= 1) return { ok: false, error: "LAST_ACTIVE" };
  list.splice(index, 1);
  if (!list.some((item) => item.active)) return { ok: false, error: "LAST_ACTIVE" };
  return { ok: true, types: list, id: change.id };
}

/** Reads a change from a request body. */
export function readTaskTypeChange(body: Record<string, unknown>, newId: () => string): TaskTypeChange | null {
  const id = typeof body.id === "string" ? body.id : "";
  const name = typeof body.name === "string" ? body.name : "";
  if (body.action === "add") return { action: "add", name, id: newId() };
  if (body.action === "rename") return { action: "rename", id, name };
  if (body.action === "setActive") return { action: "setActive", id, active: body.active !== false };
  if (body.action === "remove") return { action: "remove", id };
  return null;
}

/** Owner or manager (and the platform admin). */
export function canManageTaskTypes(actor: { isOwnerOrManager: boolean; isSuperAdmin?: boolean }) {
  return Boolean(actor.isSuperAdmin || actor.isOwnerOrManager);
}

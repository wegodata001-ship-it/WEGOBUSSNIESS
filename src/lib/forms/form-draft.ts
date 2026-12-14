/**
 * Unsaved form drafts kept in the browser (localStorage) — pure helpers.
 *
 * A draft is scoped to user + business + form + record, so two people on one computer,
 * or two projects, never see each other's text. Secrets are never written: any field whose
 * name looks like a password / secret / token / key is dropped before storage, at any depth.
 */

export const DRAFT_PREFIX = "wego:draft:v1";
/** Drafts older than this are ignored and removed. */
export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const SECRET_FIELD = /pass(word|wd)?|secret|token|api[-_]?key|private[-_]?key|credential/i;

export function isSecretField(name: string) {
  return SECRET_FIELD.test(name);
}

function safePart(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
}

/** null when there is no signed-in user or no form scope: then nothing is stored. */
export function draftStorageKey(input: {
  userId: string | null | undefined;
  businessId: string | null | undefined;
  form: string;
  recordId?: string | null;
}): string | null {
  if (!input.userId || !input.businessId || !input.form) return null;
  return [
    DRAFT_PREFIX,
    safePart(input.userId),
    safePart(input.businessId),
    safePart(input.form),
    safePart(input.recordId || "new"),
  ].join(":");
}

/** Deep copy without secret-looking fields. Functions / undefined are dropped as JSON would. */
export function stripSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripSecrets(item)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretField(key) || item === undefined || typeof item === "function") continue;
      out[key] = stripSecrets(item);
    }
    return out as T;
  }
  return value;
}

/** Stable JSON (sorted keys) of the storable part — for "did anything change?". */
export function draftFingerprint(value: unknown): string {
  const clean = stripSecrets(value);
  return JSON.stringify(clean, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    }
    return item;
  });
}

export function sameDraft(a: unknown, b: unknown) {
  return draftFingerprint(a) === draftFingerprint(b);
}

export function serializeDraft(value: unknown, now = Date.now()): string {
  return JSON.stringify({ v: 1, savedAt: now, data: stripSecrets(value) });
}

/** The stored data, or null when missing, broken or expired. */
export function parseDraft(raw: string | null | undefined, now = Date.now()): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; savedAt?: unknown; data?: unknown };
    if (parsed?.v !== 1 || typeof parsed.savedAt !== "number") return null;
    if (now - parsed.savedAt > DRAFT_TTL_MS || parsed.savedAt > now + 60_000) return null;
    if (!parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) return null;
    return parsed.data as Record<string, unknown>;
  } catch {
    return null;
  }
}

function sameKind(a: unknown, b: unknown) {
  if (a === null || b === null) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b);
  return typeof a === typeof b;
}

/**
 * Lays stored values over the current form. Only fields the form has, of a compatible type;
 * the record id and secret fields always come from the form itself.
 */
export function mergeDraft<T extends object>(base: T, data: Record<string, unknown>): T {
  const next: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, item] of Object.entries(data)) {
    if (key === "id" || isSecretField(key) || !(key in next)) continue;
    if (!sameKind(next[key], item)) continue;
    next[key] = item;
  }
  return next as T;
}

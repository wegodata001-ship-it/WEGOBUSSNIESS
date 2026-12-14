import { parseOptionalHttpsUrl } from "@/lib/admin/project-system-rules";

/** A plain Firestore document id (no "/" or dots), as every id taken from a URL or body must be. */
export function isSafeDocId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/** The id the old single project password (one per project) is shown under. */
export const LEGACY_ACCESS_ROW_ID = "legacy";
export const MAX_ACCESS_ROWS = 40;
export const MAX_ACCESS_PASSWORD = 256;

/** Suggested user types; any short text is accepted. */
export const ACCESS_USER_TYPE_SUGGESTIONS = ["MANAGER", "OFFICE", "FIELD", "CLIENT"] as const;

/** One access row as the browser sees it: never the password itself. */
export type AccessRowView = {
  id: string;
  userType: string;
  username: string;
  link: string | null;
  note: string;
  hasPassword: boolean;
  /** The old single password of the project (before access rows). */
  legacy: boolean;
  updatedAt: string | null;
};

export type AccessRowInput = {
  userType: string;
  username: string;
  link: string | null;
  note: string;
  /** Empty = keep the stored password (edit) / no password (new row). */
  password: string;
  /** Explicitly remove the stored password. */
  clearPassword: boolean;
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Validates a row sent by the browser. The password is kept exactly as typed (no trimming). */
export function sanitizeAccessRow(raw: unknown):
  | { ok: true; row: AccessRowInput }
  | { ok: false; error: "ROW_EMPTY" | "BAD_LINK" | "PASSWORD_TOO_LONG" } {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const linkText = text(data.link, 500);
  const link = linkText ? parseOptionalHttpsUrl(linkText) : null;
  if (linkText && !link) return { ok: false, error: "BAD_LINK" };
  const password = typeof data.password === "string" ? data.password : "";
  if (password.length > MAX_ACCESS_PASSWORD) return { ok: false, error: "PASSWORD_TOO_LONG" };
  const row: AccessRowInput = {
    userType: text(data.userType, 60),
    username: text(data.username, 200),
    link,
    note: text(data.note, 500),
    password,
    clearPassword: data.clearPassword === true && !password,
  };
  if (!row.userType && !row.username && !row.password && !row.link) return { ok: false, error: "ROW_EMPTY" };
  return { ok: true, row };
}

/** Only the safe fields of a stored row. */
export function toAccessRowView(id: string, data: Record<string, unknown>): AccessRowView {
  const updatedAt = data.updatedAt as { toDate?: () => Date } | Date | null | undefined;
  const date = updatedAt instanceof Date ? updatedAt : typeof updatedAt?.toDate === "function" ? updatedAt.toDate() : null;
  return {
    id,
    userType: typeof data.userType === "string" ? data.userType : "",
    username: typeof data.username === "string" ? data.username : "",
    link: typeof data.link === "string" && data.link ? data.link : null,
    note: typeof data.note === "string" ? data.note : "",
    hasPassword: typeof data.ciphertext === "string" && Boolean(data.ciphertext),
    legacy: false,
    updatedAt: date ? date.toISOString() : null,
  };
}

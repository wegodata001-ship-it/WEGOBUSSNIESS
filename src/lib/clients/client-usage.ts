/**
 * Is a client still referenced anywhere? — pure rules for fixing a client that was added by
 * mistake. A client may be renamed only while nothing points at it (clients are never deleted).
 *
 * A record points at the client by `clientId`; a record without a clientId points at it when
 * its client name is the same (spaces and letter case ignored). A record whose clientId belongs
 * to another client never counts, even with the same name.
 */

export const CLIENT_USE_KINDS = ["tasks", "projects", "workLogs", "documents", "movements"] as const;
export type ClientUseKind = (typeof CLIENT_USE_KINDS)[number];
export type ClientUsage = Record<ClientUseKind, number>;

export type ClientRef = { id: string; name: string };
export type ClientLinked = { clientId?: unknown; clientName?: unknown };

export function normalizeClientName(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

export function refersToClient(record: ClientLinked | null | undefined, client: ClientRef) {
  if (!record) return false;
  const linkedId = typeof record.clientId === "string" ? record.clientId.trim() : "";
  if (linkedId) return linkedId === client.id;
  const name = normalizeClientName(client.name);
  return Boolean(name) && normalizeClientName(record.clientName) === name;
}

export type ClientUsageSources = {
  /** Every task — open, done, archived and soft-deleted alike. */
  tasks: ClientLinked[];
  projects: ClientLinked[];
  /** Work-log documents; each row (entry) is checked. */
  workLogs: Array<{ entries?: unknown }>;
  /** Business documents (quotes, invoices…) and the document archive. */
  documents: ClientLinked[];
  /** Money movements and received payments. */
  movements: ClientLinked[];
};

export function emptyUsage(): ClientUsage {
  return { tasks: 0, projects: 0, workLogs: 0, documents: 0, movements: 0 };
}

export function countClientUsage(client: ClientRef, sources: ClientUsageSources): ClientUsage {
  const count = (items: ClientLinked[]) => items.reduce((sum, item) => sum + (refersToClient(item, client) ? 1 : 0), 0);
  let workLogs = 0;
  for (const log of sources.workLogs) {
    if (!Array.isArray(log.entries)) continue;
    for (const entry of log.entries) {
      if (entry && typeof entry === "object" && refersToClient(entry as ClientLinked, client)) workLogs += 1;
    }
  }
  return {
    tasks: count(sources.tasks),
    projects: count(sources.projects),
    workLogs,
    documents: count(sources.documents),
    movements: count(sources.movements),
  };
}

/** The kinds that still use the client, in a fixed order (empty = free to change). */
export function usedBy(usage: ClientUsage): ClientUseKind[] {
  return CLIENT_USE_KINDS.filter((kind) => usage[kind] > 0);
}

export function isClientInUse(usage: ClientUsage) {
  return usedBy(usage).length > 0;
}

/** Whoever added the client, or a manager / owner. */
export function canEditClient(input: { isManager: boolean; actorUid: string; createdByUserId: unknown }) {
  if (input.isManager) return true;
  return typeof input.createdByUserId === "string" && Boolean(input.actorUid) && input.createdByUserId === input.actorUid;
}

/** Another client already has this name (spaces / case ignored). */
export function isDuplicateClientName(name: string, clientId: string, clients: Array<{ id: string; name: unknown }>) {
  const wanted = normalizeClientName(name);
  return Boolean(wanted) && clients.some((item) => item.id !== clientId && normalizeClientName(item.name) === wanted);
}

/** Renaming counts only when the name really changes; fixing spaces or letter case is free. */
export function isRename(currentName: unknown, nextName: unknown) {
  return normalizeClientName(currentName) !== normalizeClientName(nextName);
}

// ── Renaming a client everywhere (manager / owner) ──────────────────────────

/** The only fields a rename writes on a record: the name, and the id when it was linked by name only. */
export type ClientRenamePatch = { clientName: string; clientId?: string };

/**
 * What a rename changes on one record — null when the record is not this client's, or already
 * carries the new name and the id. Every other field is left exactly as it is.
 */
export function clientRenamePatch(record: ClientLinked | null | undefined, client: ClientRef, newName: string): ClientRenamePatch | null {
  if (!record || !refersToClient(record, client)) return null;
  const linkedId = typeof record.clientId === "string" ? record.clientId.trim() : "";
  if (linkedId && record.clientName === newName) return null;
  return linkedId ? { clientName: newName } : { clientName: newName, clientId: client.id };
}

/**
 * Work-log rows: the same patch applied to each row of the client; all other rows and fields stay.
 * Null when no row changes. `linked` = rows that were linked by name only and now get the id.
 */
export function renameClientInEntries(entries: unknown, client: ClientRef, newName: string): { entries: unknown[]; changed: number; linked: number } | null {
  if (!Array.isArray(entries)) return null;
  let changed = 0;
  let linked = 0;
  const next = entries.map((entry) => {
    if (!entry || typeof entry !== "object") return entry;
    const patch = clientRenamePatch(entry as ClientLinked, client, newName);
    if (!patch) return entry;
    changed += 1;
    if (patch.clientId) linked += 1;
    return { ...(entry as Record<string, unknown>), ...patch };
  });
  return changed ? { entries: next, changed, linked } : null;
}

/** How many records a rename will touch, per kind (work logs = rows). */
export function countRenameChanges(client: ClientRef, newName: string, sources: ClientUsageSources): ClientUsage {
  const count = (items: ClientLinked[]) => items.reduce((sum, item) => sum + (clientRenamePatch(item, client, newName) ? 1 : 0), 0);
  return {
    tasks: count(sources.tasks),
    projects: count(sources.projects),
    workLogs: sources.workLogs.reduce((sum, log) => sum + (renameClientInEntries(log.entries, client, newName)?.changed ?? 0), 0),
    documents: count(sources.documents),
    movements: count(sources.movements),
  };
}

export function totalUsage(usage: ClientUsage) {
  return CLIENT_USE_KINDS.reduce((sum, kind) => sum + usage[kind], 0);
}

/** Only an owner / manager may rename a client that is in use (everywhere at once). */
export function canRenameEverywhere(actor: { isOwnerOrManager: boolean; isSuperAdmin?: boolean }) {
  return actor.isOwnerOrManager || Boolean(actor.isSuperAdmin);
}

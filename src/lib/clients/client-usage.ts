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

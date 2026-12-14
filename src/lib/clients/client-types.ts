/** Kinds of client ("סוג לקוח"); a client may be more than one. Stored on the client as `clientTypes`. */
export const CLIENT_TYPES = ["SYSTEMS", "BOOKKEEPING"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

/** The types of a task's / project's client: by client id, else by exact name. */
export function clientTypesOf(
  clients: ReadonlyArray<{ id: string; name: string; clientTypes?: ClientType[] }>,
  ref: { clientId?: string | null; clientName?: string | null },
): ClientType[] {
  const byId = ref.clientId ? clients.find((client) => client.id === ref.clientId) : undefined;
  const name = ref.clientName?.trim();
  const match = byId ?? (name ? clients.find((client) => client.name.trim() === name) : undefined);
  return match?.clientTypes ?? [];
}

export function sanitizeClientTypes(value: unknown): ClientType[] {
  if (!Array.isArray(value)) return [];
  return CLIENT_TYPES.filter((type) => value.includes(type));
}

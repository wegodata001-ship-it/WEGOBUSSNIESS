/** Kinds of client ("סוג לקוח"); a client may be more than one. Stored on the client as `clientTypes`. */
export const CLIENT_TYPES = ["SYSTEMS", "BOOKKEEPING"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export function sanitizeClientTypes(value: unknown): ClientType[] {
  if (!Array.isArray(value)) return [];
  return CLIENT_TYPES.filter((type) => value.includes(type));
}

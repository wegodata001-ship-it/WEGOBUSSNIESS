import {
  GEO_STATUSES,
  WORKPLACES,
  type GeoStatus,
  type Workplace,
  type WorkSession,
  type WorkSessionGeo,
} from "@/types/work-hours";

/** How long the clock-in window waits for the browser location before moving on. */
export const GEO_TIMEOUT_MS = 8000;

const CLIENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_CLIENT_NAME = 120;

export type ClockInExtras = {
  workplace: Workplace | null;
  workplaceClientId: string | null;
  workplaceClientName: string | null;
  geo: WorkSessionGeo | null;
  geoStatus: GeoStatus | null;
};

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function sanitizeGeo(value: unknown, now = new Date()): WorkSessionGeo | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const lat = finite(raw.lat);
  const lng = finite(raw.lng);
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const accuracy = finite(raw.accuracy);
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    accuracy: accuracy == null || accuracy < 0 ? null : Math.round(accuracy),
    // The server clock is the source of truth for when the location was saved.
    capturedAt: now.toISOString(),
  };
}

/**
 * Reads the optional clock-in fields. Every field may be missing (older open pages),
 * and anything malformed is dropped rather than rejected so clock-in never fails on it.
 */
export function sanitizeClockInExtras(body: unknown, now = new Date()): ClockInExtras {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const workplace = oneOf(raw.workplace, WORKPLACES);
  const geo = sanitizeGeo(raw.geo, now);
  let geoStatus = oneOf(raw.geoStatus, GEO_STATUSES);
  if (geo) geoStatus = "GRANTED";
  else if (geoStatus === "GRANTED") geoStatus = "UNAVAILABLE";

  let workplaceClientId: string | null = null;
  let workplaceClientName: string | null = null;
  if (workplace === "CLIENT") {
    workplaceClientId = typeof raw.workplaceClientId === "string" && CLIENT_ID.test(raw.workplaceClientId)
      ? raw.workplaceClientId
      : null;
    const name = typeof raw.workplaceClientName === "string" ? raw.workplaceClientName.trim().slice(0, MAX_CLIENT_NAME) : "";
    workplaceClientName = name || null;
  }
  return { workplace, workplaceClientId, workplaceClientName, geo, geoStatus };
}

export function mapLink(geo: WorkSessionGeo | null | undefined) {
  if (!geo) return null;
  return `https://www.google.com/maps?q=${geo.lat},${geo.lng}`;
}

/** Attendance shifts of one employee on one day, earliest first. */
export function dayShifts(sessions: WorkSession[], employeeId: string, date: string) {
  return sessions
    .filter((item) => item.kind === "ATTENDANCE" && item.employeeId === employeeId && item.date === date)
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
}

/** Distinct workplaces of a day (in shift order) and the first saved location. */
export function dayWorkplaces(shifts: WorkSession[]) {
  const seen = new Set<string>();
  const places: Array<{ workplace: Workplace; clientName: string | null }> = [];
  for (const shift of shifts) {
    if (!shift.workplace) continue;
    const key = `${shift.workplace}:${shift.workplaceClientName ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ workplace: shift.workplace, clientName: shift.workplaceClientName });
  }
  const geo = shifts.find((shift) => shift.geo)?.geo ?? null;
  return { places, geo };
}

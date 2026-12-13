export const WORK_SESSION_STATUSES = ["OPEN", "CLOSED"] as const;
export type WorkSessionStatus = (typeof WORK_SESSION_STATUSES)[number];

export const WORK_SESSION_KINDS = ["ATTENDANCE", "TASK"] as const;
export type WorkSessionKind = (typeof WORK_SESSION_KINDS)[number];

/** Where an attendance shift was worked — chosen on clock-in (optional, added Dec 2026). */
export const WORKPLACES = ["OFFICE", "HOME", "CLIENT"] as const;
export type Workplace = (typeof WORKPLACES)[number];

/** Outcome of the one-time browser location request on clock-in. */
export const GEO_STATUSES = ["GRANTED", "DENIED", "UNAVAILABLE", "TIMEOUT", "SKIPPED"] as const;
export type GeoStatus = (typeof GEO_STATUSES)[number];

export type WorkSessionGeo = {
  lat: number;
  lng: number;
  accuracy: number | null;
  capturedAt: string;
};

export type WorkSession = {
  id: string;
  businessId: string;
  employeeId: string;
  userId: string;
  taskId: string | null;
  kind: WorkSessionKind;
  date: string;
  startTime: string;
  endTime: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMinutes: number | null;
  status: WorkSessionStatus;
  note: string | null;
  /** Optional clock-in extras; missing on older shifts. */
  workplace: Workplace | null;
  workplaceClientId: string | null;
  workplaceClientName: string | null;
  geo: WorkSessionGeo | null;
  geoStatus: GeoStatus | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

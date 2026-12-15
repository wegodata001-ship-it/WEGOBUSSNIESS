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

/** How a shift came to exist. Missing on clock-in shifts (the default). */
export const WORK_SESSION_SOURCES = ["MANUAL_REQUEST"] as const;
export type WorkSessionSource = (typeof WORK_SESSION_SOURCES)[number];

export const ATTENDANCE_REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type AttendanceRequestStatus = (typeof ATTENDANCE_REQUEST_STATUSES)[number];

/** businesses/{bid}/attendanceRequests/{id} — an employee asks to add a shift they did not clock. */
export type AttendanceRequest = {
  id: string;
  businessId: string;
  employeeId: string;
  userId: string;
  date: string;
  startTime: string;
  endTime: string;
  workplace: Workplace;
  reason: string;
  status: AttendanceRequestStatus;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  reviewNote: string;
  /** The shift created on approval. */
  sessionId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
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
  /** Added on approval of an attendance request ("completed manually"); missing on clock-in shifts. */
  source: WorkSessionSource | null;
  requestId: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

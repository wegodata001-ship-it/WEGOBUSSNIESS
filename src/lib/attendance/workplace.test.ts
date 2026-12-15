import assert from "node:assert/strict";
import { buildGapRows, clockMinutes } from "./gap-report";
import { dayShifts, dayWorkplaces, mapLink, sanitizeClockInExtras, sanitizeGeo } from "./workplace";
import type { WorkSession } from "@/types/work-hours";

const now = new Date("2026-12-13T07:00:00.000Z");

// Older pages send nothing at all.
assert.deepEqual(sanitizeClockInExtras({ businessId: "b1" }, now), {
  workplace: null, workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
});
assert.deepEqual(sanitizeClockInExtras(null, now).workplace, null);

// Office without location.
const office = sanitizeClockInExtras({ workplace: "OFFICE", geoStatus: "DENIED", workplaceClientId: "c1" }, now);
assert.equal(office.workplace, "OFFICE");
assert.equal(office.geoStatus, "DENIED");
assert.equal(office.workplaceClientId, null, "client only kept for CLIENT");

// Client with location.
const client = sanitizeClockInExtras({
  workplace: "CLIENT", workplaceClientId: "abc_1", workplaceClientName: "  לקוח א  ",
  geo: { lat: 32.0853219999, lng: 34.781768, accuracy: 18.6 }, geoStatus: "TIMEOUT",
}, now);
assert.equal(client.workplaceClientId, "abc_1");
assert.equal(client.workplaceClientName, "לקוח א");
assert.deepEqual(client.geo, { lat: 32.085322, lng: 34.781768, accuracy: 19, capturedAt: now.toISOString() });
assert.equal(client.geoStatus, "GRANTED", "a saved location means granted");

// Bad input is dropped, never thrown.
assert.equal(sanitizeClockInExtras({ workplace: "MOON" }, now).workplace, null);
assert.equal(sanitizeClockInExtras({ workplace: "CLIENT", workplaceClientId: "../x" }, now).workplaceClientId, null);
assert.equal(sanitizeGeo({ lat: 95, lng: 10 }), null);
assert.equal(sanitizeGeo({ lat: "32", lng: 34 }), null);
assert.equal(sanitizeGeo({ lat: Number.NaN, lng: 34 }), null);
assert.equal(sanitizeClockInExtras({ geoStatus: "GRANTED" }, now).geoStatus, "UNAVAILABLE");
assert.equal(sanitizeGeo({ lat: 1, lng: 2, accuracy: -3 })?.accuracy, null);

assert.equal(mapLink(null), null);
assert.equal(mapLink({ lat: 32.1, lng: 34.8, accuracy: null, capturedAt: "" }), "https://www.google.com/maps?q=32.1,34.8");

const base: WorkSession = {
  id: "s", businessId: "b", employeeId: "e1", userId: "u", taskId: null, kind: "ATTENDANCE", date: "2026-12-13",
  startTime: "08:00", endTime: null, startedAt: null, endedAt: null, durationMinutes: null, status: "OPEN", note: null,
  workplace: null, workplaceClientId: null, workplaceClientName: null, geo: null, geoStatus: null,
  source: null, requestId: null, approvedBy: null, approvedAt: null, createdAt: null, updatedAt: null,
};
const sessions: WorkSession[] = [
  { ...base, id: "2", startTime: "13:00", workplace: "CLIENT", workplaceClientName: "א", geo: { lat: 1, lng: 2, accuracy: null, capturedAt: "" } },
  { ...base, id: "1", startTime: "08:00", workplace: "OFFICE" },
  { ...base, id: "3", startTime: "15:00", workplace: "OFFICE" },
  { ...base, id: "4", kind: "TASK", taskId: "t", workplace: "HOME" },
  { ...base, id: "5", employeeId: "e2" },
];
const shifts = dayShifts(sessions, "e1", "2026-12-13");
assert.deepEqual(shifts.map((item) => item.id), ["1", "2", "3"]);
const day = dayWorkplaces(shifts);
assert.deepEqual(day.places, [{ workplace: "OFFICE", clientName: null }, { workplace: "CLIENT", clientName: "א" }]);
assert.deepEqual(day.geo, { lat: 1, lng: 2, accuracy: null, capturedAt: "" });
assert.deepEqual(dayWorkplaces([base]), { places: [], geo: null });

console.log("attendance workplace: ok");

// ---- gap report rows

const rows = buildGapRows({
  logs: [
    { employeeId: "e1", date: "2026-12-13", totalMinutes: 400 },
    { employeeId: "emp_2", date: "2026-12-12", totalMinutes: 60 },
  ],
  attendance: {
    "e1_2026-12-13": { minutes: 420, open: false },
    "e1_2026-12-12": { minutes: 300, open: false },
  },
  sessions,
});
assert.deepEqual(rows.map((row) => row.key), ["e1_2026-12-13", "e1_2026-12-12", "emp_2_2026-12-12"]);
assert.equal(rows[0].gap, 20);
assert.equal(rows[0].flagged, false);
assert.equal(rows[0].places.length, 2);
assert.equal(rows[1].hasLog, false);
assert.equal(rows[1].flagged, true);
assert.equal(rows[2].employeeId, "emp_2", "ids with underscores split on the date");
assert.equal(rows[2].gap, -60);
assert.equal(buildGapRows({ logs: [], attendance: { "e1_2026-12-13": { minutes: 5, open: true } }, sessions, employeeId: "e9" }).length, 0);
assert.equal(clockMinutes(425), "7:05");
assert.equal(clockMinutes(-3), "0:00");

console.log("attendance gap report: ok");

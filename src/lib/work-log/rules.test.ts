import assert from "node:assert/strict";
import { weekStartOf, workTeamRows } from "./team";
import {
  attendanceGap,
  emptyEntry,
  entryMinutes,
  canEditDate,
  canFoldHistory,
  diffEntries,
  entriesEqual,
  gapLabel,
  needsHistory,
  mergeDeletedIds,
  mergeEntries,
  pendingReminder,
  rangeMinutes,
  sanitizeEntries,
  sanitizeEntry,
  shouldAutoClose,
  summarizeEntries,
  toCsv,
  toWorkLog,
  totalsByTarget,
  unusedTimerSessions,
  validateForSave,
  parseDurationInput,
  entryProblem,
  workLogDocId,
} from "@/lib/work-log/rules";
import { monthGrid, shiftMonth } from "@/lib/dates/calendar";
import type { WorkLogEntry } from "@/types/work-log";

function entry(id: string, patch: Partial<WorkLogEntry> = {}): WorkLogEntry {
  return { ...emptyEntry(id), ...patch };
}

// ---------------------------------------------------------------- ids & time
assert.equal(workLogDocId("emp1", "2026-12-13"), "emp1_2026-12-13");
assert.equal(rangeMinutes("09:00", "12:30"), 210);
assert.equal(rangeMinutes("12:30", "09:00"), null, "end before start is not a range");
assert.equal(rangeMinutes("09:00", "09:00"), null);
assert.equal(rangeMinutes("9:00", "10:00"), null, "HH:MM only");
assert.equal(entryMinutes(entry("aaaa1", { timeMode: "RANGE", startTime: "08:15", endTime: "10:00" })), 105);
assert.equal(entryMinutes(entry("aaaa2", { minutes: 90 })), 90);

// ---------------------------------------------------------------- sanitize
const cleaned = sanitizeEntry({
  id: "row_01",
  clientName: "  אחים ד  ",
  description: "שיחת זום עם הלקוח",
  activityType: "ZOOM",
  timeMode: "RANGE",
  startTime: "10:00",
  endTime: "11:30",
  minutes: 999,
});
assert.ok(cleaned);
assert.equal(cleaned.clientName, "אחים ד");
assert.equal(cleaned.minutes, 90, "RANGE minutes come from the clock times, not the client");
assert.equal(sanitizeEntry({ id: "x" }), null, "too-short id is rejected");
assert.equal(sanitizeEntry({ id: "row_02", activityType: "HACK" })?.activityType, null);
assert.equal(sanitizeEntry({ id: "row_03", minutes: 5000 })?.minutes, 24 * 60, "minutes are capped at a day");
assert.equal(sanitizeEntries([{ id: "dup01" }, { id: "dup01" }, null, { id: "ok001" }]).length, 2, "duplicates and junk dropped");

// ---------------------------------------------------------------- validation
const blank = entry("blank1");
const ok = entry("ok0001", { clientName: "אחים ד", description: "עדכונים במערכת", minutes: 210 });
const noTime = entry("bad001", { projectName: "מערכת משרד מדידות", description: "רישום בקשות לקוח" });
assert.equal(validateForSave([blank]).ok, false);
assert.equal(validateForSave([blank]).error, "EMPTY_LOG");
const partial = validateForSave([ok, noTime, blank]);
assert.equal(partial.ok, false);
assert.deepEqual(partial.problems, [{ id: "bad001", problem: "TIME" }]);
const good = validateForSave([ok, blank]);
assert.equal(good.ok, true);
assert.deepEqual(good.entries.map((item) => item.id), ["ok0001"], "blank rows are dropped on save");

// ---------------------------------------------------------------- summaries
const day = [
  entry("s00001", { clientId: "c1", clientName: "אחים ד", description: "א", minutes: 120 }),
  entry("s00002", { clientId: "c1", clientName: "אחים ד", description: "ב", minutes: 90 }),
  entry("s00003", { projectId: "p9", projectName: "מערכת משרד מדידות", clientName: "משרד מדידות", description: "ג", minutes: 180 }),
];
const summary = summarizeEntries(day);
assert.equal(summary.totalMinutes, 390);
assert.deepEqual(summary.projectIds, ["p9"]);
assert.deepEqual(summary.clientIds, ["c1"]);
const byTarget = totalsByTarget(day);
assert.equal(byTarget[0].minutes, 210, "two rows of the same client add up (3.5h)");
assert.equal(byTarget[1].minutes, 180);

assert.deepEqual(attendanceGap(390, 480), { gap: 90, flagged: true });
assert.deepEqual(attendanceGap(470, 480), { gap: 10, flagged: false });
assert.deepEqual(attendanceGap(480, 445), { gap: -35, flagged: true });

// ---------------------------------------------------------------- merge (two devices)
// Both devices start from version 1 with row A.
const rowA = entry("rowA01", { clientName: "אחים ד", description: "בוקר", minutes: 60 });
// Phone adds row P and saves first → server now has A + P (version 2).
const rowP = entry("rowP01", { clientName: "אחים ד", description: "שיחה טלפונית", minutes: 15 });
const serverAfterPhone = [rowA, rowP];
// Laptop (still on version 1) edited A and added row L.
const rowAEdited = { ...rowA, description: "בוקר – עדכונים במערכת" };
const rowL = entry("rowL01", { projectName: "מערכת משרד מדידות", description: "פגישה", minutes: 45 });
const merged = mergeEntries({ server: serverAfterPhone, client: [rowAEdited, rowL], deletedIds: [] });
assert.deepEqual(merged.map((item) => item.id), ["rowA01", "rowP01", "rowL01"], "new rows from both devices are kept");
assert.equal(merged[0].description, "בוקר – עדכונים במערכת", "the saving device wins for a row it sent");

// A row deleted on the phone must not come back from the stale laptop.
const tombstones = mergeDeletedIds([], ["rowP01"]);
const afterDelete = mergeEntries({ server: [rowA], client: [rowA, rowP, rowL], deletedIds: tombstones });
assert.deepEqual(afterDelete.map((item) => item.id), ["rowA01", "rowL01"]);
assert.deepEqual(mergeDeletedIds(["a1"], ["a1", "b2"]), ["a1", "b2"]);

// ---------------------------------------------------------------- status rules
const today = "2026-12-13";
// Cron / lazy close: only drafts dated before today (Asia/Jerusalem date passed in), marker only.
assert.equal(shouldAutoClose({ status: "DRAFT", date: "2026-12-12" }, today), true);
assert.equal(shouldAutoClose({ status: "DRAFT", date: today }, today), false);
assert.equal(shouldAutoClose({ status: "SAVED", date: "2026-12-01" }, today), false);
assert.equal(shouldAutoClose({ status: "AUTO_SAVED", date: "2026-12-01" }, today), false);

// No locking: any day up to today is editable, also after "end of day".
assert.equal(canEditDate(today, today), true);
assert.equal(canEditDate("2026-12-01", today), true);
assert.equal(canEditDate("2026-12-14", today), false, "future days are not");

// History: finished days and past days only.
assert.equal(needsHistory(null, today, today), false, "a new log for today is not history");
assert.equal(needsHistory({ status: "DRAFT" }, today, today), false, "today's draft is not history");
assert.equal(needsHistory({ status: "SAVED" }, today, today), true, "editing after end of day is");
assert.equal(needsHistory({ status: "AUTO_SAVED" }, "2026-12-12", today), true);
assert.equal(needsHistory(null, "2026-12-10", today), true, "filling in a past day is");

const editAt = new Date("2026-12-13T10:00:00Z");
assert.equal(canFoldHistory({ byUserId: "u1", at: new Date("2026-12-13T09:55:00Z") }, "u1", editAt), true);
assert.equal(canFoldHistory({ byUserId: "u1", at: new Date("2026-12-13T09:40:00Z") }, "u1", editAt), false, "old record: new session");
assert.equal(canFoldHistory({ byUserId: "u2", at: new Date("2026-12-13T09:59:00Z") }, "u1", editAt), false, "other person: new record");
assert.equal(canFoldHistory(null, "u1", editAt), false);

const beforeRows = [rowA, rowP];
const afterRows = [{ ...rowA, minutes: 90 }, rowL, entry("blank9")];
const diff = diffEntries(beforeRows, afterRows);
assert.deepEqual(diff.map((item) => item.type), ["changed", "added", "removed"]);
assert.deepEqual(diff[0].type === "changed" ? diff[0].fields : [], ["time"]);
assert.equal(entriesEqual(beforeRows, [...beforeRows]), true);
assert.equal(entriesEqual(beforeRows, afterRows), false);

// Gap label: "+" when more was reported than attended; shown inside dir="ltr".
assert.equal(gapLabel(12), "0:12", "reported 12 minutes less than attendance");
assert.equal(gapLabel(-12), "+0:12", "reported 12 minutes more than attendance");
assert.equal(gapLabel(0), "0:00");
assert.equal(gapLabel(95), "1:35");

const reminder = pendingReminder([
  { date: "2026-12-10", status: "AUTO_SAVED", reminderDismissedAt: null },
  { date: "2026-12-12", status: "AUTO_SAVED", reminderDismissedAt: null },
  { date: "2026-12-11", status: "AUTO_SAVED", reminderDismissedAt: new Date() },
  { date: today, status: "AUTO_SAVED", reminderDismissedAt: null },
], today);
assert.equal(reminder?.date, "2026-12-12");
assert.equal(pendingReminder([{ date: "2026-12-12", status: "SAVED", reminderDismissedAt: null }], today), null);

// ---------------------------------------------------------------- task timers (no double counting)
const timers = [
  { id: "t1", taskId: "task1", kind: "TASK" as const, status: "CLOSED" as const, startTime: "09:00", endTime: "10:00", minutes: 60 },
  { id: "t2", taskId: "task2", kind: "TASK" as const, status: "CLOSED" as const, startTime: "08:00", endTime: "08:30", minutes: 30 },
  { id: "t3", taskId: "task3", kind: "TASK" as const, status: "OPEN" as const, startTime: "11:00", endTime: null, minutes: 20 },
  { id: "a1", taskId: null, kind: "ATTENDANCE" as const, status: "CLOSED" as const, startTime: "08:00", endTime: "17:00", minutes: 540 },
];
assert.deepEqual(unusedTimerSessions(timers, []).map((item) => item.id), ["t2", "t1"], "finished task timers only, by time");
assert.deepEqual(unusedTimerSessions(timers, [entry("used01", { sourceSessionId: "t1" })]).map((item) => item.id), ["t2"], "a timer already in a row is not offered again");
const twice = sanitizeEntries([
  { id: "rowT01", sourceSessionId: "t1", minutes: 60 },
  { id: "rowT02", sourceSessionId: "t1", minutes: 60 },
]);
assert.equal(twice[0].sourceSessionId, "t1");
assert.equal(twice[1].sourceSessionId, null, "the same timer cannot feed two rows");

// ---------------------------------------------------------------- conversion & CSV
const log = toWorkLog("emp1_2026-12-13", {
  employeeId: "emp1",
  date: today,
  status: "WEIRD",
  entries: [{ id: "row_01", minutes: 30 }],
  version: 4,
  savedAt: "2026-12-13T15:00:00.000Z",
});
assert.equal(log.status, "DRAFT", "unknown status falls back to draft");
assert.equal(log.version, 4);
assert.equal(log.totalMinutes, 30);
assert.equal(log.savedAt?.toISOString(), "2026-12-13T15:00:00.000Z");

const csv = toCsv([["שם", "תיאור"], ["סיהאם", 'אמר "שלום", והלך']]);
assert.ok(csv.startsWith("﻿"));
assert.ok(csv.includes('"אמר ""שלום"", והלך"'));

// ---------------------------------------------------------------- calendar (Sunday-first)
const december = monthGrid("2026-12");
assert.equal(december.filter(Boolean).length, 31);
assert.equal(december.indexOf("2026-12-01"), 2, "1 Dec 2026 is a Tuesday → two leading blanks");
assert.equal(monthGrid("2026-11")[0], "2026-11-01", "1 Nov 2026 is a Sunday → no blanks");
assert.equal(monthGrid("2026-02").filter(Boolean).length, 28);
assert.equal(shiftMonth("2026-12", 1), "2027-01");
assert.equal(shiftMonth("2026-01", -1), "2025-12");

// Typed durations
assert.equal(parseDurationInput("1:30"), 90);
assert.equal(parseDurationInput("1.5"), 90);
assert.equal(parseDurationInput("2"), 120);
assert.equal(parseDurationInput("45"), 45);
assert.equal(parseDurationInput("0:15"), 15);
assert.equal(parseDurationInput("1:75"), null);
assert.equal(parseDurationInput("abc"), null);
assert.equal(parseDurationInput("0"), null);

// A task alone answers "what did you work on"
const taskOnly = { ...emptyEntry("task01"), taskId: "t1", taskTitle: "דוח חודשי", minutes: 30 };
assert.equal(entryProblem(taskOnly), null);
assert.equal(entryProblem({ ...taskOnly, taskId: null, taskTitle: "" }), "TARGET");
assert.equal(entryProblem({ ...taskOnly, clientName: "לקוח", taskId: null, taskTitle: "" }), "DESCRIPTION");

// Team table
assert.equal(weekStartOf("2026-12-13"), "2026-12-13"); // Sunday
assert.equal(weekStartOf("2026-12-17"), "2026-12-13");
assert.equal(weekStartOf("2027-01-01"), "2026-12-27");
const teamDay = (minutes: number, workplace: "OFFICE" | "HOME" | "CLIENT" | null = null) => ({ minutes, open: false, workplace, workplaceClientName: null });
const teamRows = workTeamRows({
  logs: [{ log: { employeeId: "e1", date: "2026-12-13" }, entries: [{ ...taskOnly, minutes: 240 }, { ...taskOnly, id: "x2", taskTitle: "", taskId: null, clientName: "לקוח א", minutes: 60 }] }],
  attendance: { "e1_2026-12-13": teamDay(360, "OFFICE"), "e2_2026-12-13": teamDay(120, "HOME"), "e3_2026-12-01": teamDay(60) },
  from: "2026-12-13",
  to: "2026-12-13",
});
assert.equal(teamRows.length, 2);
const e1 = teamRows.find((row) => row.employeeId === "e1")!;
assert.equal(e1.reported, 300);
assert.equal(e1.attendance, 360);
assert.equal(e1.gap?.gap, 60);
assert.deepEqual(e1.places.map((item) => item.workplace), ["OFFICE"]);
assert.equal(e1.topWork[0].label, "דוח חודשי");
const e2 = teamRows.find((row) => row.employeeId === "e2")!;
assert.equal(e2.reported, 0);
assert.equal(e2.gap?.flagged, true);

console.log("work-log rules: ok");

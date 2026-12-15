import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canEditTaskTimes,
  compactWeekdays,
  readTimesEdit,
  sanitizeOccurrenceTimes,
  timesEditPatch,
  timesOnDate,
} from "@/lib/tasks/task-schedule";
import { taskForDate } from "@/lib/admin/work-date";
import type { Task } from "@/types/task";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const DELETE = Symbol("delete");
const meta = { byUserId: "u-emp", at: "2026-12-15T08:00:00.000Z", remove: DELETE };

// ---------------------------------------------------------------- who may change the hours
const task = {
  createdByUserId: "u-creator",
  assigneeId: "e-main",
  assigneeEmployeeId: "e-main",
  collaboratorIds: ["e-helper"],
  assigneeEmployeeIds: ["e-main", "e-helper"],
};
const person = (uid: string, employeeId: string | null, canManage = false) => ({ uid, employeeId, canManage });
assert.equal(canEditTaskTimes(person("u-boss", null, true), task), true, "manager / owner");
assert.equal(canEditTaskTimes(person("u-creator", "e-other"), task), true, "who created it");
assert.equal(canEditTaskTimes(person("u-main", "e-main"), task), true, "the main doer");
assert.equal(canEditTaskTimes(person("u-helper", "e-helper"), task), true, "a participant");
assert.equal(canEditTaskTimes(person("u-x", "e-stranger"), task), false, "someone not on the task");
assert.equal(canEditTaskTimes(person("u-x", null), task), false, "no employee, not creator, not manager");

// ---------------------------------------------------------------- checking the hours
const daily = { repeat: { kind: "DAILY", weekdays: [], dates: [], until: null }, scheduledDate: "2026-12-01" };
const sunThu = { repeat: { kind: "WEEKDAYS", weekdays: [0, 1, 2, 3, 4], dates: [], until: null }, scheduledDate: "2026-12-01" };
const once = { repeat: { kind: "ONCE" }, scheduledDate: "2026-12-15" };
assert.deepEqual(readTimesEdit({ startTime: "9:00", endTime: "10:00", scope: "day", date: "2026-12-15" }, daily), { ok: false, error: "INVALID_TIME" });
assert.deepEqual(readTimesEdit({ startTime: "10:00", endTime: "10:00", scope: "day", date: "2026-12-15" }, daily), { ok: false, error: "END_BEFORE_START" });
assert.deepEqual(readTimesEdit({ startTime: "11:00", endTime: "10:00", scope: "series" }, once), { ok: false, error: "END_BEFORE_START" });
assert.deepEqual(readTimesEdit({ startTime: "09:00", endTime: "10:00", scope: "day", date: "x" }, daily), { ok: false, error: "INVALID_DATE" });
// 2026-12-18 is a Friday: not a day of a Sun–Thu task.
assert.deepEqual(readTimesEdit({ startTime: "09:00", endTime: "10:00", scope: "day", date: "2026-12-18" }, sunThu), { ok: false, error: "NOT_ON_DAY" });
// A one-time task has one day: "day" is treated as a plain change.
assert.deepEqual(
  readTimesEdit({ startTime: "09:00", endTime: "10:00", scope: "day", date: "2026-12-15" }, once),
  { ok: true, edit: { scope: "series", date: null, startTime: "09:00", endTime: "10:00" } },
);

// ---------------------------------------------------------------- "רק להיום"
const todayOnly = readTimesEdit({ startTime: "14:00", endTime: "15:30", scope: "day", date: "2026-12-15" }, daily);
assert.ok(todayOnly.ok);
if (todayOnly.ok) {
  const patch = timesEditPatch(todayOnly.edit, { occurrenceTimes: { "2026-12-10": { startTime: "08:00", endTime: "09:00" } } }, meta);
  // Only that day's exception is written — the series' own hours stay untouched.
  assert.deepEqual(patch, {
    occurrenceTimes: { "2026-12-15": { startTime: "14:00", endTime: "15:30", at: meta.at, byUserId: "u-emp" } },
  });
  assert.equal("startTime" in patch, false);
  assert.equal("endTime" in patch, false);
}

// The exception shows on its day only.
const base = {
  id: "t1", repeat: daily.repeat, scheduledDate: "2026-12-01", startTime: "09:00", endTime: "10:00",
  status: "TODO", occurrenceDone: {},
  occurrenceTimes: sanitizeOccurrenceTimes({
    "2026-12-15": { startTime: "14:00", endTime: "15:30", at: "", byUserId: "u" },
    "bad-date": { startTime: "14:00", endTime: "15:30" },
    "2026-12-16": { startTime: "nope", endTime: "15:30" },
  }),
} as unknown as Task;
assert.deepEqual(Object.keys(base.occurrenceTimes ?? {}), ["2026-12-15"], "broken stored days are dropped");
assert.deepEqual(timesOnDate(base, "2026-12-15"), { startTime: "14:00", endTime: "15:30", exception: true });
assert.deepEqual(timesOnDate(base, "2026-12-16"), { startTime: "09:00", endTime: "10:00", exception: false });
assert.equal(taskForDate(base, "2026-12-15").startTime, "14:00");
assert.equal(taskForDate(base, "2026-12-16").startTime, "09:00");
assert.equal(taskForDate(base, "2026-12-14").endTime, "10:00");

// ---------------------------------------------------------------- "לכל הימים הבאים"
const fromToday = readTimesEdit({ startTime: "11:00", endTime: "12:00", scope: "series", date: "2026-12-15" }, daily);
assert.ok(fromToday.ok);
if (fromToday.ok) {
  const patch = timesEditPatch(fromToday.edit, {
    occurrenceTimes: {
      "2026-12-10": { startTime: "08:00", endTime: "09:00" },
      "2026-12-15": { startTime: "14:00", endTime: "15:30" },
      "2026-12-20": { startTime: "07:00", endTime: "08:00" },
    },
  }, meta);
  // New hours for the series; one-day changes from today on would hide them, so they go. Past ones stay.
  assert.deepEqual(patch, {
    startTime: "11:00",
    endTime: "12:00",
    occurrenceTimes: { "2026-12-15": DELETE, "2026-12-20": DELETE },
  });
}

// ---------------------------------------------------------------- "חוזרת: א–ה"
const letters = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];
assert.equal(compactWeekdays([0, 1, 2, 3, 4], letters), "א–ה");
assert.equal(compactWeekdays([4, 0, 2], letters), "א, ג, ה");
assert.equal(compactWeekdays([0, 1, 3, 4, 5], letters), "א, ב, ד–ו");

// ---------------------------------------------------------------- server path
const write = read("src/lib/admin/task-write.ts");
const work = write.slice(write.indexOf("export async function updateTaskWork"));
assert.ok(work.includes("canEditTaskTimes("), "hours/notes: managers, creator and participants");
assert.ok(/hoursAndNotesOnly\s*\n?\s*\?\s*canEditTaskTimes/.test(work), "the wider rule is used only for hours and notes");
assert.ok(work.includes(": canChangeWorkStatus(input.actor"), "status / moving the day keep the stricter rule");
assert.ok(work.includes("readTimesEdit(") && work.includes("timesEditPatch("), "hours from the details are checked");
// This path writes only work fields — never title, client, team, type or price.
for (const field of ["title", "clientId", "assigneeId", "collaboratorIds", "taskType", "priceBeforeVat", "projectId", "repeat"]) {
  assert.ok(!new RegExp(`patch\\.${field}\\s*=`).test(work), `updateTaskWork never sets ${field}`);
}
const route = read("src/app/api/business/tasks/[taskId]/work/route.ts");
assert.ok(!route.includes("title:") && !route.includes("taskType"), "the route passes only work fields");

const drawer = read("src/components/tasks/task-detail-drawer.tsx");
assert.ok(drawer.includes("canEditTaskTimes({ uid: currentUserId, employeeId: currentEmployeeId, canManage }, task)"));
assert.ok(drawer.includes("{canViewFinance ? ("), "the money block is behind canViewFinance");
const manage = read("src/components/admin/tasks-manage-view.tsx");
assert.ok(manage.includes('canViewFinance={permissions.includes("finance.view")}'), "the drawer's money block needs finance.view");

console.log("TASK_SCHEDULE_PASS");

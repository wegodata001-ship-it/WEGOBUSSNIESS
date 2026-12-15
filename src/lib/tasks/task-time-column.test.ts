/**
 * "זמן" in the task table and cards: one label for every task, hours per day for repeating tasks,
 * editing from the table/cards with the same rule of who may, the "ימים" list, and LTR clocks.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canEditTaskTimes,
  clockSpan,
  ddmmyyyy,
  readTimesEdit,
  sanitizeOccurrenceTimes,
  taskDayHistory,
  taskTableDateLabel,
  taskTimeLabel,
  taskTimesForDay,
  timesEditPatch,
  timesOnDate,
} from "@/lib/tasks/task-schedule";
import { taskForDate } from "@/lib/admin/work-date";
import { taskTimesOn } from "@/lib/work-log/entry-time";
import type { TaskRepeat } from "@/lib/tasks/recurrence";
import type { Task } from "@/types/task";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const DELETE = Symbol("delete");

// ---------------------------------------------------------------- one label everywhere
assert.equal(taskTimeLabel("08:00", "15:30"), "08:00–15:30 · 7:30");
assert.equal(taskTimeLabel("09:15", "10:00"), "09:15–10:00 · 0:45");
assert.equal(taskTimeLabel("08:00", null), "08:00", "start only");
assert.equal(taskTimeLabel(null, null), "—", "no hours");
assert.equal(taskTimeLabel(null, "10:00"), "—", "an end without a start is not shown");
assert.equal(taskTimeLabel("8:00", "9:00"), "—", "broken clocks are not shown");
assert.equal(clockSpan("10:00", "09:00"), null);
assert.equal(ddmmyyyy("2026-12-15"), "15/12/2026");
assert.equal(ddmmyyyy(null), "—");
for (const label of [taskTimeLabel("08:00", "15:30"), taskTimeLabel("08:00", null)]) {
  assert.ok(!/[֐-׿؀-ۿ]/.test(label), "no Hebrew/Arabic letters in the clocks (no ס' / י')");
}

// ---------------------------------------------------------------- "סידור יומי": hours per day
const TODAY = "2026-12-15";
const daily: TaskRepeat = { kind: "DAILY", weekdays: [], dates: [], until: null };
const sidur = {
  id: "t-sidur",
  title: "סידור יומי",
  repeat: daily,
  scheduledDate: "2026-12-01",
  startDate: null,
  dueDate: null,
  startTime: "08:00",
  endTime: "15:30",
  occurrenceDone: { "2026-12-14": { at: "x", byUserId: "u-emp" } } as Record<string, { at: string; byUserId: string }>,
  occurrenceTimes: {} as ReturnType<typeof sanitizeOccurrenceTimes>,
};

// The doer changes today's hours "רק להיום".
const todayOnly = readTimesEdit({ startTime: "09:00", endTime: "13:00", scope: "day", date: TODAY }, sidur);
assert.ok(todayOnly.ok);
if (!todayOnly.ok) throw new Error("unreachable");
const dayPatch = timesEditPatch(todayOnly.edit, sidur, { byUserId: "u-emp", at: "2026-12-15T07:00:00.000Z", remove: DELETE });
assert.deepEqual(Object.keys(dayPatch), ["occurrenceTimes"], "only that day is written — never the series' hours");
assert.deepEqual(Object.keys(dayPatch.occurrenceTimes as object), [TODAY], "only that one day");
const saved = { ...sidur, occurrenceTimes: sanitizeOccurrenceTimes(dayPatch.occurrenceTimes) };

// Today: the new hours with "שונה להיום". Tomorrow: the series again. Yesterday: the series.
assert.deepEqual(taskTimesForDay(saved, TODAY), { startTime: "09:00", endTime: "13:00", exception: true, day: TODAY });
assert.deepEqual(taskTimesForDay(saved, "2026-12-16"), { startTime: "08:00", endTime: "15:30", exception: false, day: "2026-12-16" });
assert.deepEqual(taskTimesForDay(saved, "2026-12-14"), { startTime: "08:00", endTime: "15:30", exception: false, day: "2026-12-14" });
assert.equal(taskTimeLabel(taskTimesForDay(saved, TODAY).startTime, taskTimesForDay(saved, TODAY).endTime), "09:00–13:00 · 4:00");
assert.equal(taskTableDateLabel(saved, TODAY), "15/12/2026", "the date column shows the day whose hours are shown");

// "ימים": both days, each with its own hours and done / not done.
const history = taskDayHistory(saved, TODAY);
assert.equal(history.length, 14, "two weeks of a daily task");
assert.deepEqual(history[0], { date: TODAY, startTime: "09:00", endTime: "13:00", exception: true, done: false });
assert.deepEqual(history[1], { date: "2026-12-14", startTime: "08:00", endTime: "15:30", exception: false, done: true });
// The next day, the same task: today's change stays on its day, the new day is back to the series.
const nextDay = taskDayHistory(saved, "2026-12-16");
assert.deepEqual(nextDay[0], { date: "2026-12-16", startTime: "08:00", endTime: "15:30", exception: false, done: false });
assert.deepEqual(nextDay[1], { date: TODAY, startTime: "09:00", endTime: "13:00", exception: true, done: false });

// The history does not reach before the task's first day, and skips days it does not come up.
const sunThu: TaskRepeat = { kind: "WEEKDAYS", weekdays: [0, 1, 2, 3, 4], dates: [], until: null };
const weekdays = taskDayHistory({ ...sidur, repeat: sunThu, scheduledDate: "2026-12-10" }, TODAY);
assert.deepEqual(weekdays.map((row) => row.date), ["2026-12-15", "2026-12-14", "2026-12-13", "2026-12-10"], "Fri/Sat and days before the start are left out");
assert.deepEqual(taskDayHistory({ ...sidur, repeat: undefined }, TODAY), [], "a one-time task has no day list");

// Calendar ("העבודה שלי") uses the same per-day hours.
const asTask = saved as unknown as Task;
assert.equal(taskForDate(asTask, TODAY).startTime, "09:00");
assert.equal(taskForDate(asTask, "2026-12-16").startTime, "08:00");

// ---------------------------------------------------------------- "לכל הימים הבאים" keeps past days
const fromToday = readTimesEdit({ startTime: "10:00", endTime: "12:00", scope: "series", date: TODAY }, sidur);
assert.ok(fromToday.ok);
if (!fromToday.ok) throw new Error("unreachable");
const seriesPatch = timesEditPatch(fromToday.edit, {
  ...sidur,
  occurrenceTimes: { "2026-12-10": { startTime: "07:00", endTime: "08:00", at: "", byUserId: "" }, "2026-12-20": { startTime: "07:00", endTime: "08:00", at: "", byUserId: "" } },
}, { byUserId: "u-boss", at: "now", remove: DELETE });
assert.equal(seriesPatch.startTime, "10:00");
assert.equal(seriesPatch.endTime, "12:00");
const changes = seriesPatch.occurrenceTimes as Record<string, unknown>;
assert.equal(changes["2026-12-20"], DELETE, "a later one-day change would hide the new hours");
assert.equal(changes["2026-12-10"], undefined, "an earlier one-day change stays as it was");
assert.deepEqual(changes["2026-12-14"], { startTime: "08:00", endTime: "15:30", at: "now", byUserId: "u-boss", kept: true }, "yesterday keeps the hours it had");
assert.equal(changes[TODAY], undefined, "from today on the new series hours apply");
assert.equal(changes["2026-11-30"], undefined, "nothing before the task's first day");
const afterSeries = {
  ...sidur,
  startTime: "10:00",
  endTime: "12:00",
  occurrenceTimes: sanitizeOccurrenceTimes({ "2026-12-14": changes["2026-12-14"] }),
};
assert.deepEqual(timesOnDate(afterSeries, "2026-12-14"), { startTime: "08:00", endTime: "15:30", exception: false }, "kept hours are not \"שונה להיום\"");
assert.deepEqual(timesOnDate(afterSeries, TODAY), { startTime: "10:00", endTime: "12:00", exception: false });
assert.equal(taskForDate(afterSeries as unknown as Task, "2026-12-14").startTime, "08:00", "the calendar keeps the past day's hours too");
// Same hours again, or a task without hours before: nothing to keep.
const same = readTimesEdit({ startTime: "08:00", endTime: "15:30", scope: "series", date: TODAY }, sidur);
if (same.ok) assert.equal(timesEditPatch(same.edit, sidur, { byUserId: "u", at: "", remove: DELETE }).occurrenceTimes, undefined);
const noHours = { ...sidur, startTime: null, endTime: null };
if (fromToday.ok) assert.equal(timesEditPatch(fromToday.edit, noHours, { byUserId: "u", at: "", remove: DELETE }).occurrenceTimes, undefined);

// ---------------------------------------------------------------- one-time tasks
const once = { repeat: undefined, scheduledDate: "2026-12-20", startDate: null, dueDate: "2026-12-22", startTime: "11:00", endTime: "12:30" };
assert.deepEqual(taskTimesForDay(once, TODAY), { startTime: "11:00", endTime: "12:30", exception: false, day: null });
assert.equal(taskTableDateLabel(once, TODAY), "20/12/2026", "a one-time task shows its own day");

// ---------------------------------------------------------------- work log: a row gets that day's hours
const picker = {
  scheduledDate: "2026-12-01",
  repeating: true,
  today: true,
  startTime: "09:00",
  endTime: "13:00",
  dayTimes: { [TODAY]: { startTime: "09:00", endTime: "13:00" }, "2026-12-14": { startTime: "08:00", endTime: "15:30" } },
};
assert.deepEqual(taskTimesOn(picker, TODAY, TODAY), { startTime: "09:00", endTime: "13:00" }, "today: the hours changed for today");
assert.deepEqual(taskTimesOn(picker, "2026-12-14", TODAY), { startTime: "08:00", endTime: "15:30" }, "a past day's log: that day's hours");
assert.equal(taskTimesOn(picker, "2026-12-01", TODAY), null, "a day outside the list gets no hours");
const server = read("src/lib/work-log/server.ts");
assert.ok(/"occurrenceTimes",\s*\n\s*"createdAt"/.test(server), "the picker reads the per-day hours from the task");
assert.ok(server.includes("dayTimes: pickerDayTimes("), "repeating tasks send their per-day hours");

// ---------------------------------------------------------------- who may edit from the table/cards
const taskPeople = { createdByUserId: "u-creator", assigneeId: "e-main", assigneeEmployeeId: "e-main", collaboratorIds: ["e-helper"] };
assert.equal(canEditTaskTimes({ uid: "u-boss", employeeId: null, canManage: true }, taskPeople), true);
assert.equal(canEditTaskTimes({ uid: "u-creator", employeeId: null, canManage: false }, taskPeople), true);
assert.equal(canEditTaskTimes({ uid: "u-main", employeeId: "e-main", canManage: false }, taskPeople), true);
assert.equal(canEditTaskTimes({ uid: "u-helper", employeeId: "e-helper", canManage: false }, taskPeople), true);
assert.equal(canEditTaskTimes({ uid: "u-x", employeeId: "e-x", canManage: false }, taskPeople), false);

const manage = read("src/components/admin/tasks-manage-view.tsx");
assert.ok(manage.includes("<TaskTimeCell"), "the table's \"זמן\" is the shared cell");
assert.ok(/canEdit=\{tab !== "deleted" && canUndoDone\(task\)\}/.test(manage), "table: same people as the details (canEditTaskTimes)");
assert.ok(manage.includes("canEditTimes={tab !== \"deleted\" && canUndoDone(task)}"), "phone cards: same rule");
assert.ok(!manage.includes("work.daysShort"), "no \"· 3י\" next to the hours");
assert.ok(manage.includes("taskTableDateLabel(task, today)"), "the date has its own column");
assert.ok(/canEditTaskTimes\(\{ uid: user\.id, employeeId: membershipEmployeeId, canManage \}, task\)/.test(manage));
const workspace = read("src/components/employee/employee-workspace.tsx");
assert.ok(workspace.includes("canEditTaskTimes({ uid: user.id, employeeId, canManage: canEditTeam }, task)"), "\"העבודה שלי\": same rule");
assert.ok(workspace.includes("<TaskTimeCell"), "\"העבודה שלי\" cards edit hours too");
const sheet = read("src/components/employee/employee-task-sheet.tsx");
assert.ok(!sheet.includes("onSaveWork({ startTime"), "the sheet no longer changes the series' start time without asking");
const card = read("src/components/tasks/task-work-card.tsx");
assert.ok(card.includes("<TaskTimeCell"), "phone cards in the tasks page");
const project = read("src/components/projects/project-tasks-panel.tsx");
assert.ok(project.includes("taskTimesForDay(task, today)") && project.includes("<TaskTimeText"), "project card: the day's hours");

// ---------------------------------------------------------------- LTR clocks
const cell = read("src/components/tasks/task-time.tsx");
assert.ok(cell.includes('<bdi dir="ltr" className="whitespace-nowrap tabular-nums" data-testid="task-time-text">{taskTimeLabel(startTime, endTime)}</bdi>'), "clocks are an isolated LTR island");
assert.ok(cell.includes("taskWhen.todayOnlyTag"), "\"שונה להיום\" tag");
assert.ok(cell.includes("taskWhen.scopeDay") && cell.includes("taskWhen.scopeSeries"), "\"רק להיום\" / \"לכל הימים הבאים\"");
const when = read("src/components/tasks/task-when-section.tsx");
assert.ok(when.includes("taskDayHistory(task, today)") && when.includes('data-testid="task-days"'), "\"ימים\" in the details");
assert.ok(when.includes("{canEditTimes ? ("), "a day is editable only for whoever may edit hours");

// ---------------------------------------------------------------- i18n
const types = read("src/lib/i18n/types.ts");
const he = read("src/lib/i18n/he.ts");
const ar = read("src/lib/i18n/ar.ts");
for (const key of ["taskWhen.scopeThisDay", "taskWhen.days", "taskWhen.daysHint", "taskWhen.dayDone", "taskWhen.dayNotDone", "taskWhen.noDays", "pc.tasks.hours"]) {
  assert.ok(types.includes(`"${key}"`) && he.includes(`"${key}":`) && ar.includes(`"${key}":`), `${key} in types/he/ar`);
}

console.log("TASK_TIME_COLUMN_PASS");

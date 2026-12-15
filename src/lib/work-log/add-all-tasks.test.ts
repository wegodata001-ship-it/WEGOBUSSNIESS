import assert from "node:assert/strict";
import { buildAllTaskRows, tasksNotInLog } from "@/lib/work-log/add-all-tasks";
import { emptyEntry, entryMinutes, isBlankEntry, validateForSave } from "@/lib/work-log/rules";
import type { WorkLogEntry } from "@/types/work-log";

const TODAY = "2026-12-15";
type Task = { id: string; title: string; today: boolean; createdAt: string | null; startTime: string | null; endTime: string | null; scheduledDate: string | null; repeating: boolean; doneToday: boolean };
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: `משימה ${id}`, today: true, createdAt: null, startTime: null, endTime: null, scheduledDate: TODAY, repeating: false, doneToday: false, ...patch,
});
const toEntry = (item: Task): WorkLogEntry => ({ ...emptyEntry(`row_${item.id}`), taskId: item.id, taskTitle: item.title, description: item.title, clientName: "לקוח", projectName: "פרויקט" });

const tasks = [
  task("c", { createdAt: "2026-12-10T09:00:00Z" }),
  task("a", { createdAt: "2026-12-01T09:00:00Z", startTime: "09:00", endTime: "10:30" }),
  task("r", { createdAt: "2026-11-01T09:00:00Z", repeating: true, scheduledDate: "2026-01-01" }),
  task("n", { createdAt: null }),
  task("f", { today: false, createdAt: "2026-01-01T00:00:00Z" }),
  task("c", { createdAt: "2026-12-10T09:00:00Z" }),
];

// Order and filtering.
assert.deepEqual(tasksNotInLog(tasks, []).map((item) => item.id), ["r", "a", "c", "n"], "today's tasks by createdAt (repeating included), others and duplicates out");

// Rows: hours from the task, else start = end of the row above, duration left empty.
const rows = buildAllTaskRows({ tasks, entries: [], date: TODAY, today: TODAY, attendanceStart: "08:00", toEntry });
assert.deepEqual(rows.map((item) => item.taskId), ["r", "a", "c", "n"]);
assert.deepEqual([rows[0].startTime, rows[0].endTime, entryMinutes(rows[0])], ["08:00", null, 0], "first row starts at clock-in, duration empty");
assert.deepEqual([rows[1].startTime, rows[1].endTime, entryMinutes(rows[1]), rows[1].timeMode], ["09:00", "10:30", 90, "RANGE"], "task hours and duration");
assert.deepEqual([rows[2].startTime, entryMinutes(rows[2])], ["10:30", 0], "starts where the row above ended");
assert.deepEqual([rows[3].startTime, entryMinutes(rows[3])], [null, 0], "row above has no end: no start is guessed");
assert.ok(rows.every((item) => item.clientName === "לקוח" && item.projectName === "פרויקט" && item.taskTitle));
assert.ok(rows.every((item) => !isBlankEntry(item)), "rows are real draft rows (saved like any row)");
assert.equal(new Set(rows.map((item) => item.id)).size, rows.length);

// No duplicates: tasks already in the log are skipped; a second click adds nothing.
const existing: WorkLogEntry[] = [{ ...toEntry(task("a")), id: "mine1", timeMode: "RANGE", startTime: "09:00", endTime: "11:00", minutes: 120 }];
const second = buildAllTaskRows({ tasks, entries: existing, date: TODAY, today: TODAY, attendanceStart: "08:00", toEntry });
assert.deepEqual(second.map((item) => item.taskId), ["r", "c", "n"]);
assert.equal(second[0].startTime, "11:00", "chains from the last row already in the log");
const all = [...existing, ...second];
assert.equal(buildAllTaskRows({ tasks, entries: all, date: TODAY, today: TODAY, attendanceStart: "08:00", toEntry }).length, 0, "clicking again adds nothing");
assert.equal(tasksNotInLog(tasks, all).length, 0, "the button hides when nothing is left");

// Blank rows (an auto-filled start) don't count as "the row above" and don't block a task.
const withBlank = buildAllTaskRows({ tasks: [task("z")], entries: [{ ...emptyEntry("blank1"), startTime: "08:00" }], date: TODAY, today: TODAY, attendanceStart: "08:00", toEntry });
assert.equal(withBlank[0].startTime, "08:00");

// A done task is only added to the log, nothing about the task changes; rows without a time still need one to finish the day.
const done = task("d", { doneToday: true });
const doneRows = buildAllTaskRows({ tasks: [done], entries: [], date: TODAY, today: TODAY, attendanceStart: null, toEntry });
assert.equal(doneRows.length, 1);
assert.equal(done.doneToday, true);
assert.equal(validateForSave(doneRows).ok, false, "a row with no time can't be finished as is (fix or delete)");

console.log("work-log add all tasks: ok");

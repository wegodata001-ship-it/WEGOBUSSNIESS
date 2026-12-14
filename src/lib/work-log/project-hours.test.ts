import assert from "node:assert/strict";
import { emptyEntry } from "@/lib/work-log/rules";
import { entryProjectId, monthMinutesByProject, projectHours, sumMinutes, type HoursLog } from "@/lib/work-log/project-hours";

function row(patch: Partial<ReturnType<typeof emptyEntry>>) {
  return { ...emptyEntry(), ...patch };
}

const taskProject = new Map([
  ["t1", "p1"],
  ["t2", "p1"],
  ["t9", "p2"],
]);

// A row counts by its own project, else by its task's project.
assert.equal(entryProjectId({ projectId: "p1", taskId: null }, taskProject), "p1");
assert.equal(entryProjectId({ projectId: null, taskId: "t9" }, taskProject), "p2");
assert.equal(entryProjectId({ projectId: null, taskId: "unknown" }, taskProject), null);
assert.equal(entryProjectId({ projectId: "p3", taskId: "t1" }, taskProject), "p3");

const logs: HoursLog[] = [
  {
    employeeId: "e1",
    date: "2026-11-30",
    entries: [row({ projectId: "p1", minutes: 60 })],
  },
  {
    employeeId: "e1",
    date: "2026-12-14",
    entries: [
      row({ projectId: "p1", taskId: "t1", minutes: 90 }),
      // Task-only row (no project picked) still counts for the task's project.
      row({ taskId: "t2", minutes: 30 }),
      // Range rows are counted by their clock times.
      row({ projectId: "p1", timeMode: "RANGE", startTime: "09:00", endTime: "09:45", minutes: 0 }),
      row({ projectId: "p2", minutes: 120 }),
      // Empty time is ignored.
      row({ projectId: "p1", minutes: 0 }),
    ],
  },
  {
    employeeId: "e2",
    date: "2026-12-02",
    entries: [row({ taskId: "t1", minutes: 15 })],
  },
];

const p1 = projectHours({ logs, projectId: "p1", taskProject, month: "2026-12" });
assert.equal(p1.totalMinutes, 60 + 90 + 30 + 45 + 15);
assert.equal(p1.monthMinutes, 90 + 30 + 45 + 15);
assert.equal(p1.firstDate, "2026-11-30");
assert.deepEqual(p1.byTask, { t1: 105, t2: 30 });
assert.deepEqual(p1.byEmployee, [
  { employeeId: "e1", minutes: 225, monthMinutes: 165 },
  { employeeId: "e2", minutes: 15, monthMinutes: 15 },
]);

// A project with no rows: zero totals, no first date, no tasks (UI shows "—" per task).
const empty = projectHours({ logs, projectId: "p-none", taskProject, month: "2026-12" });
assert.equal(empty.totalMinutes, 0);
assert.equal(empty.firstDate, null);
assert.deepEqual(empty.byTask, {});
assert.deepEqual(empty.byEmployee, []);

// Month totals per project (department tiles): only the given month.
const month = monthMinutesByProject({ logs, taskProject, month: "2026-12" });
assert.deepEqual(month, { p1: 180, p2: 120 });
assert.equal(sumMinutes(month, ["p1", "p2", "p3"]), 300);
assert.equal(sumMinutes(month, []), 0);

console.log("project-hours tests passed");

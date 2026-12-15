import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeDoneFields, statusAfterUndo, undoDonePlan } from "@/lib/tasks/undo-done";
import { canEditTaskTimes } from "@/lib/tasks/task-schedule";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const DELETE = Symbol("delete");
const mark = { at: "2026-12-15T08:00:00.000Z", byUserId: "u1" };
const DAILY = { kind: "DAILY", weekdays: [], dates: [], until: null };

/** Applies a merge patch the way the database does (the delete marker removes a key). */
function applyMerge(doc: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...doc };
  for (const [key, value] of Object.entries(patch)) {
    if (value === DELETE) delete out[key];
    else if (value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object") {
      out[key] = applyMerge(out[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else out[key] = value;
  }
  return out;
}

// ---------------------------------------------------------------- repeating: one day only
const repeating = {
  repeat: DAILY,
  status: "IN_PROGRESS",
  statusId: "IN_PROGRESS",
  occurrenceDone: { "2026-12-13": mark, "2026-12-14": mark, "2026-12-15": mark },
};
const day = undoDonePlan(repeating, { date: "2026-12-14", remove: DELETE });
assert.deepEqual(day, { ok: true, kind: "day", date: "2026-12-14", patch: { occurrenceDone: { "2026-12-14": DELETE } } });
if (day.ok) {
  const after = applyMerge(repeating, day.patch);
  // Only that day is gone; the other days and the task's own status are untouched.
  assert.deepEqual(Object.keys(after.occurrenceDone as object).sort(), ["2026-12-13", "2026-12-15"]);
  assert.equal(after.status, "IN_PROGRESS");
  assert.equal(after.statusId, "IN_PROGRESS");
}
assert.deepEqual(undoDonePlan(repeating, { date: "2026-12-12", remove: DELETE }), { ok: false, error: "NOT_DONE" });
assert.deepEqual(undoDonePlan(repeating, { date: "bad", remove: DELETE }), { ok: false, error: "INVALID_DATE" });
// Marking a repeating task done never saves a "before" status (its status does not change).
assert.deepEqual(beforeDoneFields(repeating, "COMPLETED"), {});

// ---------------------------------------------------------------- one-time: back to the earlier status
const open = { repeat: { kind: "ONCE" }, status: "IN_PROGRESS", statusId: "custom-working" };
const saved = beforeDoneFields(open, "COMPLETED");
assert.deepEqual(saved, { statusBeforeDone: "IN_PROGRESS", statusIdBeforeDone: "custom-working" });
assert.deepEqual(beforeDoneFields(open, "DONE"), saved, "DONE counts as done");
assert.deepEqual(beforeDoneFields(open, "WAITING"), {}, "not a done mark");
assert.deepEqual(beforeDoneFields({ ...open, status: "COMPLETED" }, "COMPLETED"), {}, "already done: keep the first saved status");

const done = { ...open, status: "COMPLETED", statusId: "COMPLETED", completedAt: new Date(), completedByUserId: "u1", completedDate: "2026-12-15", ...saved };
const back = undoDonePlan(done, { date: "2026-12-15", remove: DELETE });
assert.ok(back.ok && back.kind === "task");
if (back.ok && back.kind === "task") {
  assert.equal(back.restored, "IN_PROGRESS");
  const after = applyMerge(done, back.patch);
  assert.equal(after.status, "IN_PROGRESS");
  assert.equal(after.statusId, "custom-working");
  assert.equal(after.completedAt, null);
  assert.equal(after.completedByUserId, null);
  assert.equal(after.completedDate, null);
  assert.equal("statusBeforeDone" in after, false);
}
// Unknown earlier status (marked before this change) → "לביצוע".
const legacy = undoDonePlan({ repeat: null, status: "DONE", statusId: "DONE" }, { date: "2026-12-15", remove: DELETE });
assert.ok(legacy.ok && legacy.kind === "task" && legacy.restored === "TODO" && legacy.patch.statusId === "TODO");
assert.deepEqual(undoDonePlan({ status: "TODO" }, { date: "2026-12-15", remove: DELETE }), { ok: false, error: "NOT_DONE" });
assert.equal(statusAfterUndo("REJECTED"), "TODO");
assert.equal(statusAfterUndo("WAITING"), "WAITING");

// ---------------------------------------------------------------- who may undo = who may mark
const task = { createdByUserId: "u-creator", assigneeId: "e-main", collaboratorIds: ["e-helper"] };
assert.equal(canEditTaskTimes({ uid: "u-boss", employeeId: null, canManage: true }, task), true);
assert.equal(canEditTaskTimes({ uid: "u-creator", employeeId: null, canManage: false }, task), true);
assert.equal(canEditTaskTimes({ uid: "u-main", employeeId: "e-main", canManage: false }, task), true);
assert.equal(canEditTaskTimes({ uid: "u-helper", employeeId: "e-helper", canManage: false }, task), true);
assert.equal(canEditTaskTimes({ uid: "u-x", employeeId: "e-x", canManage: false }, task), false);

// ---------------------------------------------------------------- server and screens
const write = read("src/lib/admin/task-write.ts");
const undo = write.slice(write.indexOf("export async function undoTaskDone"));
assert.ok(undo.includes("canEditTaskTimes("), "undo checks the same people who may mark");
assert.ok(undo.includes('return { ok: false, error: "FORBIDDEN", status: 403 }'));
assert.ok(undo.includes("writeTaskActivity(") && undo.includes('סימון "בוצע" בוטל'), "the activity log records who undid it (actor + time)");
const status = write.slice(write.indexOf("export async function changeTaskWorkStatus"), write.indexOf("export async function updateTaskWork"));
assert.ok(status.includes("beforeDoneFields(existing, next)"), "status path keeps the earlier status");
assert.ok(write.slice(write.indexOf("export async function updateTaskWork")).includes("beforeDoneFields(existing, next)"));
assert.ok(read("src/app/api/tasks/[taskId]/finish/route.ts").includes('beforeDoneFields(task, "COMPLETED")'), "finish keeps it too");
const toast = read("src/components/tasks/undo-done.tsx");
assert.ok(toast.includes("export const UNDO_SECONDS = 10;"));
for (const file of ["src/components/admin/tasks-manage-view.tsx", "src/components/employee/employee-workspace.tsx", "src/components/tasks/task-detail-drawer.tsx"]) {
  const source = read(file);
  assert.ok(source.includes("useUndoDone(") && source.includes("undoDone.show(") && source.includes("{undoDone.toast}"), `${file} offers "ביטול"`);
}
assert.ok(read("src/components/tasks/repeat-tag.tsx").includes("<UndoQuestion"), "'בוצע היום' asks before undoing");

console.log("UNDO_DONE_PASS");

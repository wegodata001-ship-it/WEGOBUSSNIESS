import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyTaskTypeChange,
  canManageTaskTypes,
  DEFAULT_TASK_TYPES,
  hasTaskType,
  NO_TASK_TYPE,
  readTaskTypeChange,
  resolveTaskTypes,
  sanitizeTaskTypeId,
  taskTypeName,
  taskTypeOptions,
  type TaskTypeDef,
} from "@/lib/tasks/task-types";
import { he } from "@/lib/i18n/he";
import { ar } from "@/lib/i18n/ar";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const heName = (id: string) => (he as Record<string, string>)[`taskType.${id}`] ?? "";

// ---- The starting list lives in code, in the order asked for.
assert.deepEqual(
  DEFAULT_TASK_TYPES.map((item) => heName(item.id)),
  ["סידור יומי", "הנהלת חשבונות", "פיתוח מערכת", "עדכונים במערכת", "שיחה / פגישה עם לקוח", "תמיכה", "שיווק", "אחר"],
);
for (const item of DEFAULT_TASK_TYPES) {
  assert.ok((ar as Record<string, string>)[`taskType.${item.id}`], `Arabic name for ${item.id}`);
}
// Nothing saved yet → the starting list (and a broken saved list too).
assert.equal(resolveTaskTypes(null).length, 8);
assert.equal(resolveTaskTypes([]).length, 8);
assert.equal(resolveTaskTypes([{ id: "bad id!" }]).length, 8);

// ---- Ids: any clean id is kept (the business's own types), empty/broken = no type.
assert.equal(sanitizeTaskTypeId("T_ab12"), "T_ab12");
assert.equal(sanitizeTaskTypeId("SYSTEMS"), "SYSTEMS"); // an older id stays as it is
assert.equal(sanitizeTaskTypeId(""), NO_TASK_TYPE);
assert.equal(sanitizeTaskTypeId("a b"), NO_TASK_TYPE);
assert.equal(sanitizeTaskTypeId(undefined), NO_TASK_TYPE);
assert.equal(hasTaskType("GENERAL"), false);
assert.equal(hasTaskType("SUPPORT"), true);

// ---- Names: a manager's name wins; else the app's own; no type = "".
const stored = resolveTaskTypes([
  { id: "SUPPORT", name: "", active: true, sortOrder: 10 },
  { id: "BOOKKEEPING", name: "חשבונות", active: true, sortOrder: 20 },
  { id: "T_x1", name: "צילומים", active: false, sortOrder: 30 },
]);
assert.equal(taskTypeName("SUPPORT", stored, heName), "תמיכה");
assert.equal(taskTypeName("BOOKKEEPING", stored, heName), "חשבונות");
assert.equal(taskTypeName("T_x1", stored, heName), "צילומים");
assert.equal(taskTypeName("CALL", stored, heName), "שיחה"); // older id on an old task
assert.equal(taskTypeName("GENERAL", stored, heName), "");

// ---- The drop-down: active types; a turned-off (or older) type stays only on the task that has it.
assert.deepEqual(taskTypeOptions(stored, "").map((item) => item.id), ["SUPPORT", "BOOKKEEPING"]);
assert.deepEqual(taskTypeOptions(stored, "T_x1").map((item) => item.id), ["SUPPORT", "BOOKKEEPING", "T_x1"]);
assert.deepEqual(taskTypeOptions(stored, "CALL").map((item) => item.id), ["SUPPORT", "BOOKKEEPING", "CALL"]);

// ---- Manager changes.
const nameOf = (def: TaskTypeDef) => def.name || heName(def.id) || def.id;
const added = applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "add", name: "  צילום  מוצר ", id: "T_new" }, nameOf);
assert.ok(added.ok);
if (added.ok) {
  assert.equal(added.types.length, 9);
  assert.deepEqual(added.types.at(-1), { id: "T_new", name: "צילום מוצר", active: true, sortOrder: 90 });
}
assert.deepEqual(applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "add", name: " ", id: "T_a" }, nameOf), { ok: false, error: "NAME_REQUIRED" });
assert.deepEqual(applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "add", name: "תמיכה", id: "T_a" }, nameOf), { ok: false, error: "DUPLICATE_NAME" });
const renamed = applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "rename", id: "SUPPORT", name: "תמיכה טכנית" }, nameOf);
assert.ok(renamed.ok && renamed.types.find((item) => item.id === "SUPPORT")?.name === "תמיכה טכנית");
assert.deepEqual(applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "rename", id: "SUPPORT", name: "שיווק" }, nameOf), { ok: false, error: "DUPLICATE_NAME" });
assert.deepEqual(applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "rename", id: "NOPE", name: "x" }, nameOf), { ok: false, error: "NOT_FOUND" });
const off = applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "setActive", id: "MARKETING", active: false }, nameOf);
assert.ok(off.ok && off.types.find((item) => item.id === "MARKETING")?.active === false);
// A type in use is never removed — only turned off.
assert.deepEqual(applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "remove", id: "SUPPORT" }, nameOf, true), { ok: false, error: "IN_USE" });
const removed = applyTaskTypeChange(DEFAULT_TASK_TYPES, { action: "remove", id: "SUPPORT" }, nameOf, false);
assert.ok(removed.ok && removed.types.length === 7);
// The last active type stays.
const one = [{ id: "OTHER", name: "", active: true, sortOrder: 10 }, { id: "T_b", name: "ב", active: false, sortOrder: 20 }];
assert.deepEqual(applyTaskTypeChange(one, { action: "setActive", id: "OTHER", active: false }, nameOf), { ok: false, error: "LAST_ACTIVE" });
assert.deepEqual(applyTaskTypeChange(one, { action: "remove", id: "OTHER" }, nameOf), { ok: false, error: "LAST_ACTIVE" });

assert.deepEqual(readTaskTypeChange({ action: "add", name: "x", id: "ignored" }, () => "T_gen"), { action: "add", name: "x", id: "T_gen" });
assert.equal(readTaskTypeChange({ action: "drop" }, () => "T"), null);

// ---- Who may change the list: owner / manager only.
assert.equal(canManageTaskTypes({ isOwnerOrManager: true }), true);
assert.equal(canManageTaskTypes({ isOwnerOrManager: false, isSuperAdmin: true }), true);
assert.equal(canManageTaskTypes({ isOwnerOrManager: false }), false);

// ---- Regressions in the code.
const server = read("src/lib/tasks/task-types-server.ts");
const listFn = server.slice(server.indexOf("export async function listTaskTypes"), server.indexOf("async function typeInUse"));
assert.ok(!/\.set\(|\.update\(|\.add\(|\.create\(/.test(listFn), "reading the list never writes (no seeding of live data)");
assert.ok(server.includes("canManageTaskTypes(actor)"), "changes are checked on the server");
assert.ok(server.includes('where("taskType", "==", id)'), "removal checks whether a task uses the type");

const form = read("src/components/admin/task-form-modal.tsx");
const what = form.indexOf("{/* 2 · מה צריך לעשות? */}");
const when = form.indexOf("{/* 3 · מתי? */}");
const more = form.indexOf("{/* פרטים נוספים");
const select = form.indexOf("<TaskTypeSelect");
assert.ok(what > 0 && select > what && select < when, "the type is in 'מה צריך לעשות?'");
assert.equal(form.indexOf("<TaskTypeSelect", more), -1, "not hidden in 'פרטים נוספים'");
const clientChange = form.slice(form.indexOf("<ClientPicker"), form.indexOf("{/* 2 · מה צריך לעשות? */}"));
assert.ok(!clientChange.includes("taskType"), "picking a client never picks the task type");

const converters = read("src/lib/firebase/converters.ts");
assert.ok(converters.includes("taskType: sanitizeTaskTypeId(data.taskType ?? data.type)"), "one taskType field, extended (not a second one)");

console.log("TASK_TYPES_PASS");

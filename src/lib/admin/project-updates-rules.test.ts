import assert from "node:assert/strict";
import {
  canAddProjectUpdates,
  isReleaseDocument,
  sanitizeFix,
  sanitizeRelease,
  sortNewestFirst,
  unassignedFixes,
  type ProjectFix,
} from "@/lib/admin/project-updates-rules";

// Fix: date + description required; time and task optional.
const fix = sanitizeFix({ date: "2026-12-14", description: "  תיקון כפתור שמירה ", minutes: "45", taskId: "task_1", doerEmployeeId: "emp-1" });
assert.deepEqual(fix, {
  ok: true,
  fix: { date: "2026-12-14", description: "תיקון כפתור שמירה", doerEmployeeId: "emp-1", minutes: 45, taskId: "task_1" },
});
assert.deepEqual(sanitizeFix({ date: "2026-12-14", description: "x", minutes: "" }), {
  ok: true,
  fix: { date: "2026-12-14", description: "x", doerEmployeeId: null, minutes: null, taskId: null },
});
assert.deepEqual(sanitizeFix({ date: "14/12/2026", description: "x" }), { ok: false, error: "BAD_DATE" });
assert.deepEqual(sanitizeFix({ date: "2026-12-14", description: "   " }), { ok: false, error: "DESCRIPTION_REQUIRED" });
assert.deepEqual(sanitizeFix({ date: "2026-12-14", description: "x", minutes: -5 }), { ok: false, error: "BAD_MINUTES" });
// Ids with odd characters are dropped, not stored.
const odd = sanitizeFix({ date: "2026-12-14", description: "x", taskId: "../../etc" });
assert.ok(odd.ok && odd.fix.taskId === null);

// Release: name + date required, link must be http(s), fix ids de-duplicated.
const release = sanitizeRelease({ date: "2026-12-14", name: "v1.4", notes: "שיפורים", link: "https://site.co.il", fixIds: ["a", "a", "b", 7] });
assert.deepEqual(release, {
  ok: true,
  release: { date: "2026-12-14", name: "v1.4", notes: "שיפורים", link: "https://site.co.il/", fixIds: ["a", "b"] },
});
assert.deepEqual(sanitizeRelease({ date: "2026-12-14", name: "" }), { ok: false, error: "NAME_REQUIRED" });
assert.deepEqual(sanitizeRelease({ date: "2026-12-14", name: "v1", link: "ftp://x" }), { ok: false, error: "BAD_LINK" });

// Release document: PDF / Word / image only.
for (const name of ["changes.pdf", "release.DOCX", "notes.doc", "screen.png", "a.jpeg"]) assert.equal(isReleaseDocument(name), true, name);
for (const name of ["data.zip", "script.js", "notes.txt", "noext"]) assert.equal(isReleaseDocument(name), false, name);

// Who may add: managers, or employees assigned to the project.
const base = { isManager: false, employeeId: "e1", projectManagerId: null, systemOwnerId: null, taskEmployeeIds: [] as string[] };
assert.equal(canAddProjectUpdates({ ...base, isManager: true, employeeId: null }), true);
assert.equal(canAddProjectUpdates(base), false);
assert.equal(canAddProjectUpdates({ ...base, projectManagerId: "e1" }), true);
assert.equal(canAddProjectUpdates({ ...base, systemOwnerId: "e1" }), true);
assert.equal(canAddProjectUpdates({ ...base, taskEmployeeIds: ["e2", "e1"] }), true);
assert.equal(canAddProjectUpdates({ ...base, employeeId: null, projectManagerId: null }), false);

// Newest first; only free, non-legacy fixes can join a release.
function makeFix(id: string, date: string, patch: Partial<ProjectFix> = {}): ProjectFix {
  return { id, date, description: id, doerEmployeeId: null, minutes: null, taskId: null, releaseId: null, legacy: false, createdAt: `${date}T10:00:00.000Z`, ...patch };
}
const fixes = [makeFix("old", "2026-12-01"), makeFix("new", "2026-12-14"), makeFix("mid", "2026-12-10", { releaseId: "r1" }), makeFix("log", "2026-12-12", { legacy: true })];
assert.deepEqual(sortNewestFirst(fixes).map((item) => item.id), ["new", "log", "mid", "old"]);
assert.deepEqual(unassignedFixes(fixes).map((item) => item.id), ["old", "new"]);

console.log("project-updates-rules.test.ts: OK");

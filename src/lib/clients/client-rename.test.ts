import assert from "node:assert/strict";
import {
  canRenameEverywhere,
  clientRenamePatch,
  countRenameChanges,
  isDuplicateClientName,
  renameClientInEntries,
  totalUsage,
} from "./client-usage";

const acme = { id: "c1", name: "אקמה" };
const NEW = "אקמה בע\"מ";

// ── Only the name changes (plus the id when linked by name only) ──
assert.deepEqual(clientRenamePatch({ clientId: "c1", clientName: "אקמה" }, acme, NEW), { clientName: NEW });
assert.deepEqual(clientRenamePatch({ clientId: null, clientName: " אקמה " }, acme, NEW), { clientName: NEW, clientId: "c1" }, "name-only record gets linked");
assert.deepEqual(clientRenamePatch({ clientId: "", clientName: "אקמה" }, acme, NEW), { clientName: NEW, clientId: "c1" });
assert.equal(clientRenamePatch({ clientId: "c2", clientName: "אקמה" }, acme, NEW), null, "another client with the same name is never touched");
assert.equal(clientRenamePatch({ clientId: null, clientName: "בטא" }, acme, NEW), null);
assert.equal(clientRenamePatch({ clientId: "c1", clientName: NEW }, acme, NEW), null, "already renamed: nothing to write");
assert.equal(clientRenamePatch(null, acme, NEW), null);

// A full record keeps every other field exactly — the patch has only the two linking keys.
const task = { clientId: null, clientName: "אקמה", title: "דוח", status: "OPEN", priceIncludingVat: 1170, assigneeIds: ["e1"], updatedAt: "2026-12-01" };
const patch = clientRenamePatch(task, acme, NEW)!;
assert.deepEqual(Object.keys(patch).sort(), ["clientId", "clientName"]);
const after = { ...task, ...patch };
for (const key of Object.keys(task) as Array<keyof typeof task>) {
  if (key === "clientId" || key === "clientName") continue;
  assert.deepEqual(after[key], task[key], `field ${key} unchanged`);
}

// ── Work-log rows: only this client's rows change, every other field and row stays ──
const entries = [
  { id: "r1", clientId: "c1", clientName: "אקמה", projectId: "p1", projectName: "אתר", minutes: 60, description: "a", timeEdited: true },
  { id: "r2", clientId: null, clientName: "אקמה", projectId: null, projectName: "", minutes: 30, description: "b" },
  { id: "r3", clientId: "c2", clientName: "אקמה", projectId: null, projectName: "", minutes: 15, description: "c" },
  { id: "r4", clientId: null, clientName: "בטא", projectId: null, projectName: "", minutes: 45, description: "d" },
];
const renamed = renameClientInEntries(entries, acme, NEW)!;
assert.equal(renamed.changed, 2);
assert.equal(renamed.linked, 1);
assert.deepEqual(renamed.entries[0], { ...entries[0], clientName: NEW });
assert.deepEqual(renamed.entries[1], { ...entries[1], clientName: NEW, clientId: "c1" });
assert.equal(renamed.entries[2], entries[2], "other client's row is the same object");
assert.equal(renamed.entries[3], entries[3]);
assert.equal(entries[0].clientName, "אקמה", "input is not mutated");
assert.equal(renameClientInEntries([entries[3]], acme, NEW), null, "no rows of the client: nothing to write");
assert.equal(renameClientInEntries(undefined, acme, NEW), null);
assert.equal(renameClientInEntries([null, "x", entries[0]], acme, NEW)?.changed, 1, "odd rows are kept as they are");

// ── Preview counts per kind ──
const counts = countRenameChanges(acme, NEW, {
  tasks: [{ clientId: "c1", clientName: "אקמה" }, { clientId: null, clientName: "אקמה" }, { clientId: "c2", clientName: "אקמה" }],
  projects: [{ clientId: null, clientName: "אקמה" }],
  workLogs: [{ entries }, { entries: [] }],
  documents: [{ clientId: "c1", clientName: NEW }],
  movements: [{ clientId: "c1", clientName: "אקמה" }],
});
assert.deepEqual(counts, { tasks: 2, projects: 1, workLogs: 2, documents: 0, movements: 1 });
assert.equal(totalUsage(counts), 6);

// ── Duplicate name: blocked when another client already has it ──
const clients = [{ id: "c1", name: "אקמה" }, { id: "c2", name: "אקמה בע\"מ" }];
assert.equal(isDuplicateClientName("  אקמה   בע\"מ ", "c1", clients), true);
assert.equal(isDuplicateClientName("אקמה", "c1", clients), false, "its own current name is not a duplicate");

// ── Owner / manager only ──
assert.equal(canRenameEverywhere({ isOwnerOrManager: true }), true);
assert.equal(canRenameEverywhere({ isOwnerOrManager: false, isSuperAdmin: true }), true);
assert.equal(canRenameEverywhere({ isOwnerOrManager: false, isSuperAdmin: false }), false);

console.log("CLIENT_RENAME_TESTS_PASS");

import assert from "node:assert/strict";
import {
  canEditClient,
  countClientUsage,
  emptyUsage,
  isClientInUse,
  isDuplicateClientName,
  isRename,
  refersToClient,
  usedBy,
} from "./client-usage";

const acme = { id: "c1", name: "אקמה בע\"מ" };

// By id; by the same name only when the record has no clientId.
assert.equal(refersToClient({ clientId: "c1", clientName: "שם אחר" }, acme), true);
assert.equal(refersToClient({ clientId: null, clientName: "  אקמה   בע\"מ " }, acme), true);
assert.equal(refersToClient({ clientId: "", clientName: "אקמה בע\"מ" }, acme), true);
assert.equal(refersToClient({ clientId: "c2", clientName: "אקמה בע\"מ" }, acme), false, "another client with the same name");
assert.equal(refersToClient({ clientName: "" }, acme), false);
assert.equal(refersToClient(null, acme), false);
assert.equal(refersToClient({ clientName: "" }, { id: "c9", name: "" }), false, "an empty name never matches");

// A client nothing points at is free.
const none = countClientUsage(acme, { tasks: [{ clientId: "c2" }], projects: [], workLogs: [{ entries: [] }], documents: [], movements: [] });
assert.deepEqual(none, emptyUsage());
assert.equal(isClientInUse(none), false);
assert.deepEqual(usedBy(none), []);

// Every kind of use blocks: tasks of any state (done / archived / soft-deleted are in the same list),
// projects, work-log rows, documents, money movements.
const usage = countClientUsage(acme, {
  tasks: [
    { clientId: "c1" },
    { clientId: null, clientName: "אקמה בע\"מ", status: "COMPLETED" } as never,
    { clientId: "c1", deletedAt: new Date() } as never,
    { clientId: "c3" },
  ],
  projects: [{ clientName: "אקמה בע\"מ" }],
  workLogs: [
    { entries: [{ clientId: "c1" }, { clientId: null, clientName: "אקמה בע\"מ" }, { clientId: "c4" }] },
    { entries: "broken" },
    {},
  ],
  documents: [{ clientId: "c1" }],
  movements: [{ clientId: null, clientName: "אקמה בע\"מ" }],
});
assert.deepEqual(usage, { tasks: 3, projects: 1, workLogs: 2, documents: 1, movements: 1 });
assert.equal(isClientInUse(usage), true);
assert.deepEqual(usedBy(usage), ["tasks", "projects", "workLogs", "documents", "movements"]);

// Only one soft-deleted task is enough to block.
const onlyDeleted = countClientUsage(acme, { tasks: [{ clientId: "c1", deletedAt: new Date() } as never], projects: [], workLogs: [], documents: [], movements: [] });
assert.deepEqual(usedBy(onlyDeleted), ["tasks"]);

// Only a work-log row is enough to block.
const onlyLog = countClientUsage(acme, { tasks: [], projects: [], workLogs: [{ entries: [{ clientId: "c1" }] }], documents: [], movements: [] });
assert.deepEqual(usedBy(onlyLog), ["workLogs"]);

// Who may change it.
assert.equal(canEditClient({ isManager: true, actorUid: "u1", createdByUserId: "u2" }), true);
assert.equal(canEditClient({ isManager: false, actorUid: "u1", createdByUserId: "u1" }), true);
assert.equal(canEditClient({ isManager: false, actorUid: "u1", createdByUserId: "u2" }), false);
assert.equal(canEditClient({ isManager: false, actorUid: "u1", createdByUserId: undefined }), false);
assert.equal(canEditClient({ isManager: false, actorUid: "", createdByUserId: "" }), false);

// Duplicate names (another client), and what counts as a rename.
const all = [{ id: "c1", name: "אקמה" }, { id: "c2", name: "Beta Ltd" }];
assert.equal(isDuplicateClientName(" beta  ltd ", "c1", all), true);
assert.equal(isDuplicateClientName("אקמה", "c1", all), false, "its own name is fine");
assert.equal(isDuplicateClientName("חדש", "c1", all), false);
assert.equal(isRename("Beta Ltd", "beta  ltd"), false);
assert.equal(isRename("Beta Ltd", "Beta Limited"), true);

console.log("CLIENT_USAGE_TESTS_PASS");

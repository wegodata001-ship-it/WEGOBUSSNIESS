/**
 * Leads → clients → business intelligence: day / week planning, analysis KPIs with the
 * previous period, "reason not converted" list, the convert-to-client flow (duplicates,
 * lead ↔ client ↔ project links, permissions), project / client analysis and task files in
 * the documents archive. Server flows run on an in-memory database — nothing touches Firebase.
 */
import assert from "node:assert/strict";
import type { ServerActor } from "@/lib/auth/server-actor";
import { DEFAULT_LEAD_LISTS, listLabelPrefix, sanitizeLeadLists, toLeadAction } from "@/lib/crm/lead-actions";
import { findSimilarClients, comparablePhone, readConvertInput, fillEmptyClientFields, mergeAssigned } from "@/lib/crm/lead-convert";
import { buildDayPlan, buildWeekPlan, overlappingPairs } from "@/lib/crm/lead-plan";
import { buildLeadAnalytics, buildLeadKpis, changePercent, previousRange, trendBuckets } from "@/lib/crm/lead-report";
import { toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import { documentSource, filterArchive, previewKind, systemFileSource, type ArchiveRow } from "@/lib/docs/archive-sources";
import { setFakeAdminDbForTests } from "@/lib/firebase/admin";
import { buildClientAnalysis, buildProjectAnalysis, snippet, taskCounts, type AnalysisTask } from "@/lib/projects/project-analysis";
import { FakeFirestore } from "@/lib/testing/fake-firestore";
import type { LeadAction, LeadActivity } from "@/types/lead";

process.env.WEGO_TEST_FAKE_DB = "1";
const db = new FakeFirestore();
setFakeAdminDbForTests(db);

const BIZ = "b-test";
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const actor = (partial: Partial<ServerActor>): ServerActor => ({
  uid: "u-emp1", businessId: BIZ, employeeId: "e1", role: "EMPLOYEE", permissions: ["leads.view", "tasks.view"],
  isOwnerOrManager: false, isSuperAdmin: false, ...partial,
});
const employee1 = actor({});
const manager = actor({ uid: "u-mgr", employeeId: "e9", role: "MANAGER", isOwnerOrManager: true, permissions: [] });
const leadsManager = actor({ uid: "u-lm", employeeId: "e3", permissions: ["leads.view", "leads.manage"] });

function action(partial: Partial<LeadAction> & { at: Date }): LeadAction {
  return toLeadAction(partial.id ?? "a", { leadId: "L", typeId: "CALL", kind: "CALL", status: "PLANNED", assigneeEmployeeId: "e1", ...partial });
}

function task(partial: Partial<AnalysisTask> & { id: string }): AnalysisTask {
  return {
    title: partial.id, description: "", taskType: "", status: "TODO", dueDate: null, completedDate: null, completedAt: null,
    estimatedHours: null, actualHours: null, assigneeId: null, projectId: "P1", clientId: null, createdAt: null, ...partial,
  };
}

// ---------------------------------------------------------------- planning (future days)

function planningTests() {
  const base = new Date("2026-12-20T07:00:00Z"); // 09:00 Jerusalem
  const at = (hours: number) => new Date(base.getTime() + hours * HOUR);
  const actions = [
    action({ id: "m1", at: at(0), kind: "MEETING_OFFICE", typeId: "MEETING_OFFICE", durationMinutes: 60 }),
    action({ id: "c1", at: at(0.5) }), // overlaps the meeting
    action({ id: "c2", at: at(3) }), // free time 10:00–12:00 before it
    action({ id: "x", at: at(4), status: "CANCELLED" }),
    action({ id: "u1", at: at(1), assigneeEmployeeId: null }),
    action({ id: "e2m", at: at(2), assigneeEmployeeId: "e2", kind: "MEETING_ZOOM", typeId: "MEETING_ZOOM", durationMinutes: 30 }),
  ];
  const plan = buildDayPlan(actions);
  assert.equal(plan.total, 5, "a cancelled action is not planned");
  assert.equal(plan.meetings, 2);
  assert.equal(plan.calls, 3);
  assert.equal(plan.overlaps, 1);
  assert.deepEqual(plan.employees.map((row) => row.employeeId), ["e1", "e2", ""], "by employee, unassigned last");
  const e1 = plan.employees[0]!;
  assert.deepEqual(e1.items.map((item) => [item.action.id, item.overlap]), [["m1", true], ["c1", true], ["c2", false]]);
  assert.deepEqual(e1.gaps.map((gap) => gap.minutes), [120], "free time between the meeting's end and the next call");
  assert.equal(e1.meetingMinutes, 60);
  assert.deepEqual(overlappingPairs([{ start: at(0), end: at(1) }, { start: at(1), end: at(2) }]), [], "back to back is not an overlap");

  const week = buildWeekPlan(actions, ["2026-12-20", "2026-12-21"], "Asia/Jerusalem");
  assert.deepEqual(week.map((day) => [day.date, day.total, day.meetings, day.overlaps, day.first, day.last]), [
    ["2026-12-20", 5, 2, 1, "09:00", "12:00"],
    ["2026-12-21", 0, 0, 0, "", ""],
  ]);
  console.log("PLAN_PASS");
}

// ---------------------------------------------------------------- analysis KPIs

function analyticsTests() {
  const range = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-15T00:00:00Z") };
  const previous = previousRange(range);
  assert.equal(previous.from.toISOString(), "2026-11-17T00:00:00.000Z", "the previous period has the same length");
  assert.equal(previous.to.getTime(), range.from.getTime());
  assert.equal(changePercent(15, 10), 50);
  assert.equal(changePercent(5, 10), -50);
  assert.equal(changePercent(3, 0), null, "no base → no percent");
  assert.equal(changePercent(0, 0), 0);
  assert.equal(changePercent(null, 3), null);
  assert.ok(trendBuckets(range, "week").length >= 2);
  assert.deepEqual(trendBuckets({ from: new Date("2026-01-01T00:00:00Z"), to: new Date("2026-12-31T00:00:00Z") }, "month").length, 12);

  const lead = (id: string, data: Record<string, unknown>) => toLead(id, { name: id, phone: "050", callCount: 0, unreachedCount: 0, status: "NEW", ...data });
  const leads = [
    lead("A", { createdAt: new Date("2026-12-02T08:00:00Z"), status: "WON", estimatedValue: 5000 }),
    lead("B", { createdAt: new Date("2026-12-03T08:00:00Z"), status: "LOST", lostReasonId: "PRICE" }),
    lead("C", { createdAt: new Date("2026-12-04T08:00:00Z"), status: "LOST", lostReasonId: "PRICE" }),
    lead("D", { createdAt: new Date("2026-12-05T08:00:00Z"), status: "INTERESTED", estimatedValue: 1200 }),
    lead("P", { createdAt: new Date("2026-11-20T08:00:00Z"), status: "NEW", estimatedValue: 300 }), // previous period
  ];
  const activity = new Map<string, LeadActivity[]>([
    ["A", [
      toLeadActivity("a1", { type: "CALL", outcome: "ANSWERED", createdAt: new Date("2026-12-02T10:00:00Z") }),
      toLeadActivity("a2", { type: "STATUS", status: "WON", createdAt: new Date("2026-12-04T08:00:00Z") }),
    ]],
  ]);
  const actions = [toLeadAction("m", { leadId: "A", typeId: "MEETING_OFFICE", kind: "MEETING_OFFICE", status: "DONE", at: new Date("2026-12-03T09:00:00Z") })];
  const kpis = buildLeadKpis({ leads, activity, actions, range });
  assert.equal(kpis.newLeads, 4);
  assert.equal(kpis.won, 1);
  assert.equal(kpis.conversionRate, 25);
  assert.equal(kpis.avgFirstCallHours, 2);
  assert.equal(kpis.avgCloseHours, 48);
  assert.equal(kpis.meetingsHeld, 1);

  const analytics = buildLeadAnalytics({ leads, activity, actions, range, now: new Date("2026-12-15T00:00:00Z"), timeZone: "Asia/Jerusalem", withPrevious: true });
  assert.equal(analytics.previous?.newLeads, 1, "the previous period is computed for the comparison");
  assert.equal(changePercent(analytics.kpis.newLeads, analytics.previous!.newLeads), 300);
  assert.equal(analytics.trendUnit, "week");
  assert.equal(analytics.trend.reduce((sum, point) => sum + point.leads, 0), 4);
  assert.deepEqual(analytics.byLostReason.map((row) => [row.key, row.leads]), [["PRICE", 2]], "reason not converted");
  assert.equal(analytics.openValue, 1500, "open value = estimated value of open leads (D + P)");
  assert.deepEqual(analytics.pipeline.map((row) => [row.status, row.count]).sort(), [["INTERESTED", 1], ["NEW", 1]]);
  assert.ok(analytics.transitions.length >= 3);

  // "Reason not converted" list: defaults, editable like the other lists.
  assert.deepEqual(DEFAULT_LEAD_LISTS.lostReasons.map((item) => item.id), ["PRICE", "NO_ANSWER", "NOT_FIT", "COMPETITOR", "OTHER"]);
  assert.equal(listLabelPrefix("lostReasons"), "leadList.lostReason");
  const lists = sanitizeLeadLists({ lostReasons: [{ id: "SLOW", label: "זמן תגובה", active: true }] });
  assert.ok(lists.lostReasons.some((item) => item.id === "SLOW"));
  assert.ok(lists.lostReasons.some((item) => item.id === "PRICE"), "built-in reasons stay");
  console.log("ANALYTICS_PASS");
}

// ---------------------------------------------------------------- convert (pure)

function convertPureTests() {
  assert.equal(comparablePhone("+972-50-123-4567"), comparablePhone("050 1234567"));
  const clients = [
    { id: "c1", name: "שיפוצים כהן בע\"מ", phone: "+972501234567", taxId: "51-234567-8" },
    { id: "c2", name: "אחר", phone: "0529999999", taxId: "" },
    { id: "c3", name: "כהן שיפוצים", phone: "", taxId: "512345678" },
  ];
  const matches = findSimilarClients(clients, { name: "שיפוצים כהן", phone: "050-1234567", taxId: "512345678" });
  assert.deepEqual(matches.map((match) => match.client.id), ["c1", "c3"], "phone / tax id / name, strongest first");
  assert.ok(matches[0]!.reasons.includes("PHONE"));
  assert.ok(matches[1]!.reasons.includes("TAX_ID"));
  assert.deepEqual(findSimilarClients(clients, { name: "אב" }), [], "a very short name does not match by containment");

  assert.deepEqual(readConvertInput({ client: { name: "" } }), { ok: false, error: "CLIENT_NAME_REQUIRED" });
  assert.deepEqual(readConvertInput({ client: { name: "x" }, project: { name: "" } }), { ok: false, error: "PROJECT_NAME_REQUIRED" });
  assert.deepEqual(readConvertInput({ client: { name: "x" }, tasks: [{ title: "", taskType: "DEV" }] }), { ok: false, error: "TASK_TITLE_REQUIRED" });
  assert.deepEqual(readConvertInput({ client: { name: "x" }, tasks: [{ title: "t", startTime: "10:00", endTime: "09:00" }] }), { ok: false, error: "TASK_TIME" });
  const parsed = readConvertInput({ client: { name: " לקוח ", clientTypes: ["SYSTEMS", "NOPE"] }, tasks: [{}, { title: "אפיון", estimatedHours: "2.5" }], openSteps: "transfer", quote: { kind: "document", id: "d1" } });
  assert.ok(parsed.ok);
  assert.equal(parsed.ok && parsed.input.client.name, "לקוח");
  assert.deepEqual(parsed.ok && parsed.input.client.clientTypes, ["SYSTEMS"]);
  assert.equal(parsed.ok && parsed.input.tasks.length, 1, "an empty row is ignored");
  assert.equal(parsed.ok && parsed.input.tasks[0]!.estimatedHours, 2.5);
  assert.equal(parsed.ok && parsed.input.openSteps, "transfer");
  assert.deepEqual(fillEmptyClientFields({ name: "x", phone: "050", email: "" }, { ...(parsed.ok ? parsed.input.client : ({} as never)), phone: "052", email: "a@b.c" }).email, "a@b.c");
  assert.equal(fillEmptyClientFields({ phone: "050" }, { ...(parsed.ok ? parsed.input.client : ({} as never)), phone: "052" }).phone, undefined, "existing values are not overwritten");
  assert.deepEqual(mergeAssigned(["e1"], ["e1", "e2"]), ["e1", "e2"]);
  console.log("CONVERT_PURE_PASS");
}

// ---------------------------------------------------------------- project / client analysis (pure)

function projectAnalysisTests() {
  const long = "א".repeat(300);
  assert.equal(snippet(long).length <= 141, true, "snippet ≤ 140 characters (+ ellipsis)");
  const tasks = [
    task({ id: "t1", status: "DONE", taskType: "DEV", completedDate: "2026-12-10", estimatedHours: 1, assigneeId: "e1", description: long }),
    task({ id: "t2", status: "TODO", dueDate: "2026-12-01", assigneeId: "e2" }),
    task({ id: "t3", status: "TODO", dueDate: "2027-01-01" }),
    task({ id: "t4", status: "CANCELLED" }),
    task({ id: "t5", status: "DONE", taskType: "DESIGN", completedDate: "2026-12-12", actualHours: 3, assigneeId: "e2" }),
    task({ id: "other", projectId: "P2", status: "DONE" }),
  ];
  assert.deepEqual(taskCounts(tasks.filter((row) => row.projectId === "P1"), "2026-12-17"), { total: 4, done: 2, open: 2, overdue: 1, completionRate: 50 });
  const taskProject = new Map(tasks.map((row) => [row.id, row.projectId ?? ""]));
  const logs = [
    { employeeId: "e1", date: "2026-12-10", entries: [{ projectId: null, taskId: "t1", timeMode: "DURATION" as const, startTime: null, endTime: null, minutes: 90 }] },
    { employeeId: "e2", date: "2026-11-05", entries: [{ projectId: "P1", taskId: null, timeMode: "DURATION" as const, startTime: null, endTime: null, minutes: 30 }] },
    { employeeId: "e2", date: "2026-12-11", entries: [{ projectId: "P2", taskId: null, timeMode: "DURATION" as const, startTime: null, endTime: null, minutes: 999 }] },
  ];
  const analysis = buildProjectAnalysis({ projectId: "P1", tasks, logs, taskProject, fixes: [{ id: "f1", date: "2026-12-14", description: "תיקון", minutes: 20, doerEmployeeId: "e1" }], releases: [], today: "2026-12-17", month: "2026-12", showEmployees: true });
  assert.equal(analysis.totalMinutes, 90 + 30 + 180, "log rows + task-only actual hours; other projects excluded");
  assert.equal(analysis.monthMinutes >= 90, true);
  assert.deepEqual(analysis.byEmployee?.map((row) => row.employeeId).sort(), ["e1", "e2"]);
  assert.deepEqual(analysis.doneByType.map((row) => [row.taskType, row.count]).sort(), [["DESIGN", 1], ["DEV", 1]]);
  assert.equal(analysis.recentDone[0]!.taskId, "t5", "most recent first");
  assert.ok(analysis.recentDone.every((row) => row.snippet.length <= 141));
  assert.equal(analysis.overEstimate, 1, "t1: 90 minutes against a 1-hour estimate");
  assert.equal(analysis.lastUpdate?.kind, "FIX");
  assert.ok(analysis.timeline.some((item) => item.kind === "TASK_DONE"));
  assert.equal(buildProjectAnalysis({ projectId: "P1", tasks, logs, taskProject, fixes: [], releases: [], today: "2026-12-17", month: "2026-12", showEmployees: false }).byEmployee, null, "no hours of others without permission");

  const client = buildClientAnalysis({
    clientId: "C1",
    projects: [{ id: "P1", name: "פרויקט", status: "ACTIVE", createdAt: new Date("2026-11-01T00:00:00Z") }],
    tasks: [...tasks, task({ id: "direct", projectId: null, clientId: "C1", status: "DONE", completedDate: "2026-12-15" })],
    logs, taskProject, documents: [{ id: "d1", name: "הצעה", createdAt: new Date("2026-12-16T00:00:00Z") }], today: "2026-12-17", month: "2026-12",
  });
  assert.equal(client.projects[0]!.tasks.total, 4);
  assert.equal(client.tasks.total, 5, "tasks of the client's projects + tasks on the client itself");
  assert.equal(client.hoursByMonth.length, 12);
  assert.equal(client.recent[0]!.kind, "DOCUMENT");
  console.log("PROJECT_ANALYSIS_PASS");
}

// ---------------------------------------------------------------- archive (pure)

function archiveTests() {
  assert.equal(documentSource({ category: "QUOTE", projectId: "P1" }), "quote");
  assert.equal(documentSource({ category: "OTHER", projectId: "P1" }), "project");
  assert.equal(documentSource({ category: "OTHER", projectId: null }), "business");
  assert.equal(systemFileSource({ kind: "RELEASE" }), "update");
  assert.equal(systemFileSource({ kind: null }), "project");
  assert.equal(previewKind("application/pdf", "a.pdf"), "pdf");
  assert.equal(previewKind("", "photo.JPG"), "image");
  assert.equal(previewKind("application/msword", "a.doc"), null);

  const row = (partial: Partial<ArchiveRow> & { key: string }): ArchiveRow => ({
    source: "business", origin: "document", id: partial.key, name: partial.key, contentType: "", size: 0, projectId: null, clientId: null, clientName: "",
    taskId: null, taskTitle: "", uploadedByUserId: "", uploadedByEmployeeId: null, uploaderName: "", createdAt: null, category: "", ...partial,
  });
  const rows = [
    row({ key: "task-file", source: "task", origin: "taskFile", projectId: "P1", clientId: "C1", uploadedByEmployeeId: "e1", createdAt: new Date(3) }),
    row({ key: "quote", source: "quote", clientName: "לקוח א", uploadedByUserId: "u-emp2", createdAt: new Date(2), category: "QUOTE" }),
    row({ key: "update", source: "update", origin: "systemFile", projectId: "P1", createdAt: new Date(1) }),
  ];
  const none = { source: "" as const, projectId: "", clientId: "", clientText: "", employeeId: "", category: "" };
  assert.deepEqual(filterArchive(rows, none).map((item) => item.key), ["task-file", "quote", "update"], "newest first");
  assert.deepEqual(filterArchive(rows, { ...none, source: "task" }).map((item) => item.key), ["task-file"]);
  assert.deepEqual(filterArchive(rows, { ...none, projectId: "P1" }).map((item) => item.key), ["task-file", "update"]);
  const options = { clientNameOf: (id: string) => (id === "C2" ? "לקוח א" : ""), employeeUserId: (id: string) => (id === "e2" ? "u-emp2" : null) };
  assert.deepEqual(filterArchive(rows, { ...none, clientId: "C2" }, options).map((item) => item.key), ["quote"], "older documents match the client by name");
  assert.deepEqual(filterArchive(rows, { ...none, employeeId: "e2" }, options).map((item) => item.key), ["quote"], "by uploader (employee or their user)");
  assert.deepEqual(filterArchive(rows, { ...none, employeeId: "e1" }, options).map((item) => item.key), ["task-file"]);
  console.log("ARCHIVE_PURE_PASS");
}

// ---------------------------------------------------------------- server flows (in-memory)

function seed() {
  db.docs.clear();
  db.docs.set(`businesses/${BIZ}`, { timezone: "Asia/Jerusalem", name: "Test" });
  for (const [id, name, userId] of [["e1", "עובד 1", "u-emp1"], ["e2", "עובד 2", "u-emp2"], ["e3", "מנהל לידים", "u-lm"], ["e9", "מנהל", "u-mgr"]]) {
    db.docs.set(`businesses/${BIZ}/employees/${id}`, { displayName: name, status: "ACTIVE", userId });
  }
  db.docs.set(`businesses/${BIZ}/leads/L1`, { name: "שיפוצים כהן", phone: "050-1234567", email: "a@b.co", status: "MEETING", assignedEmployeeId: "e1", callCount: 1, unreachedCount: 0, notes: "מעוניין באתר", createdAt: new Date(Date.now() - 3 * DAY) });
  db.docs.set(`businesses/${BIZ}/leads/L2`, { name: "סטודיו חדש", phone: "0541112222", status: "INTERESTED", assignedEmployeeId: "e1", callCount: 1, unreachedCount: 0, createdAt: new Date(Date.now() - 2 * DAY) });
  db.docs.set(`businesses/${BIZ}/clients/C1`, { name: "כהן שיפוצים בע\"מ", phone: "+972501234567", email: "", businessId: BIZ });
  db.docs.set(`businesses/${BIZ}/documents/D1`, { name: "הצעה.pdf", category: "QUOTE", projectId: null, clientName: "", businessId: BIZ, createdAt: new Date() });
}

const doc = (path: string) => db.docs.get(`businesses/${BIZ}/${path}`);

async function convertServerTests() {
  const convert = await import("@/lib/crm/lead-convert-server");
  const actions = await import("@/lib/crm/lead-actions-server");
  seed();

  // Permissions: only lead managers convert; a refused convert writes nothing.
  const before = db.docs.size;
  assert.deepEqual(await convert.convertLeadToClient(employee1, "L1", { client: { name: "x" } }, null), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.equal(db.docs.size, before);

  // Duplicate check: the same phone as an existing client → offered to link instead.
  const similar = await convert.similarClientsForLead(leadsManager, { name: "שיפוצים כהן", phone: "0501234567" });
  assert.ok(similar.ok && similar.matches.some((match) => match.id === "C1"));
  const refused = await convert.convertLeadToClient(leadsManager, "L1", { client: { name: "שיפוצים כהן", phone: "050-1234567" } }, null);
  assert.equal(!refused.ok && refused.error, "SIMILAR_CLIENTS");
  assert.equal(db.docs.size, before, "nothing written while duplicates wait for a decision");

  // Link to the existing client + pick an existing quote; open steps handed to the client.
  const call = await actions.createLeadAction(manager, "L1", { typeId: "CALL", at: new Date(Date.now() + DAY).toISOString(), assigneeEmployeeId: "e1" });
  assert.ok(call.ok);
  const linked = await convert.convertLeadToClient(manager, "L1", {
    client: { existingId: "C1", name: "שיפוצים כהן", email: "a@b.co" },
    quote: { kind: "document", id: "D1" },
    assignedEmployeeIds: ["e1"],
    openSteps: "transfer",
  }, null);
  assert.ok(linked.ok, JSON.stringify(linked));
  assert.equal(doc("leads/L1")?.status, "WON");
  assert.equal(doc("leads/L1")?.clientId, "C1", "lead → client");
  assert.equal(doc("clients/C1")?.leadId, "L1", "client → lead");
  assert.equal(doc("clients/C1")?.email, "a@b.co", "an empty field of the existing client is filled");
  assert.equal(doc("clients/C1")?.phone, "+972501234567", "an existing value is kept");
  assert.deepEqual(doc("clients/C1")?.assignedEmployeeIds, ["e1"]);
  assert.equal(doc("documents/D1")?.clientId, "C1", "the quote is filed under the client");
  assert.equal(call.ok && doc(`leadActions/${call.id}`)?.status, "DONE", "the open call was handed to the client");
  const transferredTask = db.childrenOf(`businesses/${BIZ}/tasks`).find((row) => row.data.clientId === "C1");
  assert.ok(transferredTask, "…as a task of the client");
  assert.ok(db.childrenOf(`businesses/${BIZ}/leads/L1/activity`).some((row) => row.data.type === "CONVERTED"), "written to the lead history");
  assert.equal((await convert.convertLeadToClient(manager, "L1", { client: { name: "x" } }, null) as { error?: string }).error, "ALREADY_CONVERTED");

  // New client + project + starting task: lead ↔ client ↔ project all linked.
  const created = await convert.convertLeadToClient(manager, "L2", {
    client: { name: "סטודיו חדש", phone: "0541112222", clientTypes: ["SYSTEMS"] },
    project: { name: "אתר לסטודיו", description: "אתר תדמית" },
    tasks: [{ title: "אפיון", assigneeId: "e2", date: "2026-12-20", estimatedHours: 2 }],
    openSteps: "close",
  }, null);
  assert.ok(created.ok, JSON.stringify(created));
  if (!created.ok) return;
  assert.equal(doc(`clients/${created.clientId}`)?.leadId, "L2");
  assert.equal(doc(`projects/${created.projectId}`)?.clientId, created.clientId, "project → client");
  assert.equal(doc(`projects/${created.projectId}`)?.leadId, "L2", "project → lead");
  assert.equal(doc(`projects/${created.projectId}`)?.needsManagerReview, false, "a manager's project needs no approval");
  assert.equal(created.taskIds.length, 1);
  assert.equal(doc(`tasks/${created.taskIds[0]}`)?.projectId, created.projectId, "the starting task is inside the project");
  assert.equal(doc("leads/L2")?.clientId, created.clientId);

  // A lead manager without project rights cannot open a project through the wizard.
  seed();
  assert.deepEqual(await convert.convertLeadToClient(leadsManager, "L2", { client: { name: "סטודיו חדש" }, project: { name: "פ" } }, null), { ok: false, error: "FORBIDDEN_PROJECT", status: 403 });
  // An employee who may create tasks opens a project that waits for manager approval.
  const taskCreator = actor({ uid: "u-lm", employeeId: "e3", permissions: ["leads.view", "leads.manage", "tasks.create"] });
  const pending = await convert.convertLeadToClient(taskCreator, "L2", { client: { name: "סטודיו חדש" }, project: { name: "פרויקט עובד" } }, null);
  assert.ok(pending.ok, JSON.stringify(pending));
  assert.equal(pending.ok && pending.needsManagerReview, true);
  assert.equal(pending.ok && doc(`projects/${pending.projectId}`)?.needsManagerReview, true);
  console.log("CONVERT_SERVER_PASS");
}

function seedProject() {
  db.docs.clear();
  db.docs.set(`businesses/${BIZ}`, { timezone: "Asia/Jerusalem", name: "Test" });
  db.docs.set(`businesses/${BIZ}/clients/C1`, { name: "לקוח", leadId: "L9", assignedEmployeeIds: ["e1"] });
  db.docs.set(`businesses/${BIZ}/leads/L9`, { name: "ליד", status: "WON", source: "META", createdAt: new Date("2026-11-01T00:00:00Z") });
  db.docs.set(`businesses/${BIZ}/projects/P1`, { name: "פרויקט", clientId: "C1", clientName: "לקוח", status: "ACTIVE" });
  db.docs.set(`businesses/${BIZ}/projects/P2`, { name: "פרויקט אחר", status: "ACTIVE" });
  db.docs.set(`businesses/${BIZ}/tasks/T1`, { title: "משימה 1", projectId: "P1", status: "DONE", assigneeId: "e1", completedDate: "2026-12-10", priceAmount: 1000 });
  db.docs.set(`businesses/${BIZ}/tasks/T2`, { title: "משימה 2", projectId: "P1", status: "TODO", assigneeId: "e2", dueDate: "2026-12-01" });
  db.docs.set(`businesses/${BIZ}/tasks/T3`, { title: "משימה שנמחקה", projectId: "P1", status: "TODO", assigneeId: "e1", deletedAt: new Date() });
  db.docs.set(`businesses/${BIZ}/tasks/T4`, { title: "משימה בפרויקט אחר", projectId: "P2", status: "TODO", assigneeId: "e2" });
  db.docs.set(`businesses/${BIZ}/workLogs/w1`, { employeeId: "e1", date: "2026-12-10", entries: [{ id: "row-1", taskId: "T1", projectId: null, timeMode: "DURATION", minutes: 60 }] });
  db.docs.set(`businesses/${BIZ}/workLogs/w2`, { employeeId: "e2", date: "2026-12-11", entries: [{ id: "row-2", taskId: "T2", projectId: null, timeMode: "DURATION", minutes: 30 }] });
  db.docs.set(`businesses/${BIZ}/tasks/T1/attachments/f1`, { name: "spec.pdf", contentType: "application/pdf", taskId: "T1", uploadedByUserId: "u-emp1", uploadedByEmployeeId: "e1", createdAt: new Date() });
  db.docs.set(`businesses/${BIZ}/tasks/T2/attachments/f2`, { name: "logo.png", contentType: "image/png", taskId: "T2", uploadedByUserId: "u-emp2", uploadedByEmployeeId: "e2", createdAt: new Date() });
  db.docs.set(`businesses/${BIZ}/tasks/T3/attachments/f3`, { name: "deleted.pdf", taskId: "T3", uploadedByUserId: "u-emp1", createdAt: new Date() });
  db.docs.set(`businesses/${BIZ}/projects/P1/systemFiles/s1`, { name: "release.pdf", kind: "RELEASE", projectId: "P1", uploadedByUserId: "u-mgr", createdAt: new Date() });
  db.docs.set(`businesses/${BIZ}/projects/P2/systemFiles/s2`, { name: "other.pdf", projectId: "P2", uploadedByUserId: "u-mgr", createdAt: new Date() });
}

async function analysisServerTests() {
  const analysis = await import("@/lib/projects/analysis-server");
  const linked = await import("@/lib/docs/linked-files-server");
  seedProject();
  const before = db.docs.size;

  const forManager = await analysis.getProjectAnalysis(manager, "P1");
  assert.ok(forManager.ok, JSON.stringify(forManager));
  if (!forManager.ok) return;
  assert.equal(forManager.analysis.tasks.total, 2, "a deleted task is not counted");
  assert.equal(forManager.analysis.tasks.overdue, 1);
  assert.equal(forManager.analysis.totalMinutes, 90);
  assert.ok(forManager.analysis.byEmployee, "a manager sees everyone's hours");

  const forEmployee = await analysis.getProjectAnalysis(employee1, "P1");
  assert.ok(forEmployee.ok);
  assert.equal(forEmployee.ok && forEmployee.analysis.byEmployee, null, "an employee does not see other people's hours");
  assert.equal(forEmployee.ok && forEmployee.analysis.totalMinutes, 60, "…only their own log rows count");
  assert.equal(forEmployee.ok && forEmployee.finance, null, "money only with finance.view");
  assert.deepEqual(await analysis.getProjectAnalysis(employee1, "P2"), { ok: false, error: "FORBIDDEN", status: 403 }, "a project the employee has no work in");
  assert.equal((await analysis.getProjectAnalysis(actor({ permissions: [] }), "P1") as { error?: string }).error, "FORBIDDEN");

  const clientView = await analysis.getClientAnalysis(manager, "C1");
  assert.ok(clientView.ok, JSON.stringify(clientView));
  assert.equal(clientView.ok && clientView.analysis.projects.length, 1);
  assert.equal(clientView.ok && clientView.lead?.id, "L9", "the client came from a lead");
  assert.equal(db.docs.size, before, "analysis writes nothing");

  // Task files in the archive: by the task rules (who sees the task sees its files).
  const all = await linked.listLinkedFiles(manager, BIZ);
  assert.deepEqual(all.files.map((file) => file.name).sort(), ["logo.png", "other.pdf", "release.pdf", "spec.pdf"], "a deleted task's file is not listed");
  const spec = all.files.find((file) => file.name === "spec.pdf")!;
  assert.equal(spec.source, "task");
  assert.equal(spec.taskTitle, "משימה 1");
  assert.equal(spec.clientId, "C1", "the client comes from the task's project");
  assert.equal(all.files.find((file) => file.name === "release.pdf")?.source, "update");
  const mine = await linked.listLinkedFiles(employee1, BIZ);
  assert.deepEqual(mine.files.map((file) => file.name).sort(), ["release.pdf", "spec.pdf"], "an employee sees only their tasks' files and their projects' files");
  const none = await linked.listLinkedFiles(actor({ uid: "u-x", employeeId: "e7", permissions: [] }), BIZ);
  assert.deepEqual(none.files, []);
  assert.equal(db.docs.size, before, "listing copies nothing");
  console.log("ANALYSIS_SERVER_PASS");
}

async function main() {
  planningTests();
  analyticsTests();
  convertPureTests();
  projectAnalysisTests();
  archiveTests();
  await convertServerTests();
  await analysisServerTests();
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});

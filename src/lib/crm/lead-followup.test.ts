/**
 * Lead follow-up actions, agenda, daily summary, funnel and lists.
 * Server flows run on an in-memory database (FakeFirestore) — nothing touches Firebase.
 */
import assert from "node:assert/strict";
import type { ServerActor } from "@/lib/auth/server-actor";
import { setFakeAdminDbForTests } from "@/lib/firebase/admin";
import { FakeFirestore } from "@/lib/testing/fake-firestore";
import {
  actionReminderDue,
  actionState,
  agendaByDay,
  agendaCounts,
  applyLeadListOp,
  DEFAULT_LEAD_LISTS,
  legacyActionFor,
  needsNextStep,
  nextPlannedAction,
  readActionInput,
  sanitizeLeadLists,
  sortAgendaDay,
  toLeadAction,
} from "@/lib/crm/lead-actions";
import { buildDailySummary, buildLeadAnalytics, presetRange } from "@/lib/crm/lead-report";
import { toLead, toLeadActivity } from "@/lib/crm/lead-rules";
import type { LeadAction, LeadActivity } from "@/types/lead";

process.env.WEGO_TEST_FAKE_DB = "1";
const db = new FakeFirestore();
setFakeAdminDbForTests(db);

const BIZ = "b-test";
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const actor = (partial: Partial<ServerActor>): ServerActor => ({
  uid: "u-emp1", businessId: BIZ, employeeId: "e1", role: "EMPLOYEE", permissions: ["leads.view"],
  isOwnerOrManager: false, isSuperAdmin: false, ...partial,
});
const employee1 = actor({});
const employee2 = actor({ uid: "u-emp2", employeeId: "e2" });
const manager = actor({ uid: "u-mgr", employeeId: "e9", role: "MANAGER", isOwnerOrManager: true, permissions: [] });
const leadsManager = actor({ uid: "u-lm", employeeId: "e3", permissions: ["leads.view", "leads.manage"] });

function action(partial: Partial<LeadAction>): LeadAction {
  return toLeadAction(partial.id ?? "a", { leadId: "L", typeId: "CALL", kind: "CALL", status: "PLANNED", ...partial });
}

function pureTests() {
  const now = new Date("2026-12-17T10:00:00Z");

  // Missed = planned and its time (meeting end / 15 min grace) passed.
  assert.equal(actionState(action({ at: new Date(now.getTime() - 20 * MIN) }), now), "MISSED");
  assert.equal(actionState(action({ at: new Date(now.getTime() - 10 * MIN) }), now), "PLANNED", "a call has 15 minutes of grace");
  assert.equal(actionState(action({ at: new Date(now.getTime() - 50 * MIN), kind: "MEETING_OFFICE", durationMinutes: 60 }), now), "PLANNED", "a meeting is missed only after it ends");
  assert.equal(actionState(action({ at: new Date(now.getTime() - DAY), status: "DONE" }), now), "DONE");

  // The lead's next step is its earliest planned action.
  const early = action({ id: "x1", at: new Date(now.getTime() + HOUR) });
  const late = action({ id: "x2", at: new Date(now.getTime() + DAY) });
  const done = action({ id: "x0", at: new Date(now.getTime() - HOUR), status: "DONE" });
  assert.equal(nextPlannedAction([late, done, early])?.id, "x1");
  assert.equal(nextPlannedAction([done]), null);

  // Old leads: nextFollowUpAt without actions is shown as a planned call; never for closed leads.
  const old = toLead("L-old", { status: "FOLLOW_UP", nextFollowUpAt: now.toISOString(), assignedEmployeeId: "e1" });
  assert.equal(legacyActionFor(old)?.kind, "CALL");
  assert.equal(legacyActionFor(old)?.legacy, true);
  assert.equal(legacyActionFor({ ...old, status: "WON" }), null);
  assert.equal(legacyActionFor({ ...old, nextActionId: "real" }), null);
  // Old leads without category / industry / next step keep working ("ללא").
  const bare = toLead("L-bare", { status: "NEW" });
  assert.equal(bare.categoryId, null);
  assert.equal(bare.industryId, null);
  assert.ok(needsNextStep(bare), "open lead without a next step is flagged");
  assert.ok(!needsNextStep({ ...bare, status: "LOST" }));

  // "Next step" form validation.
  const lists = sanitizeLeadLists(null);
  assert.deepEqual(readActionInput({ typeId: "NOPE", at: now.toISOString() }, lists, "e1"), { ok: false, error: "TYPE" });
  assert.deepEqual(readActionInput({ typeId: "CALL", at: "" }, lists, "e1"), { ok: false, error: "WHEN" });
  const meeting = readActionInput({ typeId: "MEETING_SITE", at: now.toISOString(), location: "הרצל 1" }, lists, "e1");
  assert.ok(meeting.ok && meeting.kind === "MEETING_SITE" && meeting.input.durationMinutes === 60 && meeting.input.assigneeEmployeeId === "e1");
  const call = readActionInput({ typeId: "CALL", at: now.toISOString(), durationMinutes: 90 }, lists, null);
  assert.ok(call.ok && call.input.durationMinutes === 0, "calls have no duration");

  // Lists: defaults computed (nothing stored), built-ins kept, add / duplicate / delete rules.
  assert.equal(lists.actionTypes.length, 7);
  assert.equal(lists.industries.length, 6);
  assert.equal(lists.categories.length, 0);
  assert.deepEqual(sanitizeLeadLists({ industries: [{ id: "x", label: "  " }] }).industries.map((item) => item.id), DEFAULT_LEAD_LISTS.industries.map((item) => item.id), "an empty custom value is dropped, built-ins stay");
  const label = (_list: string, item: { id: string }) => (item.id === "RENOVATIONS" ? "שיפוצים" : item.id);
  const added = applyLeadListOp(lists, { op: "add", list: "categories", label: "VIP" }, { newId: () => "c1" });
  assert.ok(added.ok && added.lists.categories[0]!.label === "VIP");
  assert.deepEqual(applyLeadListOp(added.ok ? added.lists : lists, { op: "add", list: "categories", label: " vip " }, { newId: () => "c2" }), { ok: false, error: "DUPLICATE" });
  assert.deepEqual(applyLeadListOp(lists, { op: "add", list: "industries", label: "שיפוצים" }, { newId: () => "i1", displayLabel: label }), { ok: false, error: "DUPLICATE" }, "a built-in's translated name counts");
  assert.deepEqual(applyLeadListOp(lists, { op: "delete", list: "industries", id: "RENOVATIONS" }, { newId: () => "" }), { ok: false, error: "BUILTIN" });
  assert.deepEqual(applyLeadListOp(added.ok ? added.lists : lists, { op: "delete", list: "categories", id: "c1" }, { newId: () => "", inUse: true }), { ok: false, error: "IN_USE" });
  const removed = applyLeadListOp(added.ok ? added.lists : lists, { op: "delete", list: "categories", id: "c1" }, { newId: () => "" });
  assert.ok(removed.ok && removed.lists.categories.length === 0);
  const typed = applyLeadListOp(lists, { op: "add", list: "actionTypes", label: "ביקור באתר", kind: "MEETING_SITE" }, { newId: () => "t1" });
  assert.ok(typed.ok && typed.lists.actionTypes.find((item) => item.id === "t1")?.kind === "MEETING_SITE");
  const off = applyLeadListOp(lists, { op: "toggle", list: "industries", id: "OTHER", active: false }, { newId: () => "" });
  assert.ok(off.ok && off.lists.industries.find((item) => item.id === "OTHER")?.active === false);

  // Agenda: counts, missed first, per day.
  const agenda = [
    action({ id: "m1", at: new Date(now.getTime() - 2 * HOUR) }), // missed call
    action({ id: "c1", at: new Date(now.getTime() + HOUR) }),
    action({ id: "g1", at: new Date(now.getTime() + 2 * HOUR), kind: "MEETING_ZOOM", typeId: "MEETING_ZOOM", durationMinutes: 30 }),
    action({ id: "d1", at: new Date(now.getTime() - HOUR), status: "DONE" }),
    action({ id: "x1", at: new Date(now.getTime() + 3 * HOUR), status: "CANCELLED" }),
  ];
  assert.deepEqual(agendaCounts(agenda, now), { calls: 1, meetings: 1, missed: 1, done: 1, other: 0 });
  assert.deepEqual(sortAgendaDay(agenda, now).map((item) => item.id), ["m1", "d1", "c1", "g1"], "missed on top, cancelled left out");
  const week = agendaByDay([...agenda, action({ id: "n1", at: new Date(now.getTime() + DAY) })], now, "UTC");
  assert.deepEqual(week.get("2026-12-17"), { calls: 3, meetings: 1, other: 0, missed: 1, done: 1 });
  assert.deepEqual(week.get("2026-12-18"), { calls: 1, meetings: 0, other: 0, missed: 0, done: 0 });

  // Bell: 15 minutes before a call; once when missed; meetings have their own reminder.
  assert.equal(actionReminderDue(action({ at: new Date(now.getTime() + 10 * MIN) }), now), "reminder");
  assert.equal(actionReminderDue(action({ at: new Date(now.getTime() + 40 * MIN) }), now), null);
  assert.equal(actionReminderDue(action({ at: new Date(now.getTime() + 10 * MIN), kind: "MEETING_OFFICE", durationMinutes: 60 }), now), null);
  assert.equal(actionReminderDue(action({ at: new Date(now.getTime() - HOUR) }), now), "missed");
  assert.equal(actionReminderDue(action({ at: new Date(now.getTime() - HOUR), status: "DONE" }), now), null);

  // Ranges.
  assert.deepEqual(presetRange("today", "2026-12-17"), { from: "2026-12-17", to: "2026-12-17" });
  assert.deepEqual(presetRange("week", "2026-12-17"), { from: "2026-12-13", to: "2026-12-19" });
  assert.deepEqual(presetRange("month", "2026-12-17"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(presetRange("prevMonth", "2026-01-10"), { from: "2025-12-01", to: "2025-12-31" });
  assert.deepEqual(presetRange("custom", "2026-12-17", { from: "2026-12-05", to: "2026-12-01" }), { from: "2026-12-05", to: "2026-12-05" });

  // Daily summary and funnel.
  const dayStart = new Date("2026-12-17T00:00:00Z");
  const range = { from: dayStart, to: new Date(dayStart.getTime() + DAY) };
  const at = (hours: number) => new Date(dayStart.getTime() + hours * HOUR).toISOString();
  const leads = [
    toLead("A", { name: "אבי", status: "MEETING", createdAt: at(8), updatedAt: at(12) }),
    toLead("B", { name: "בני", status: "WON", createdAt: at(-30 * 24), updatedAt: at(11), source: "META" }),
    toLead("C", { name: "גלי", status: "NO_ANSWER", createdAt: at(9), updatedAt: at(9.5), callCount: 1 }),
    toLead("D", { name: "דנה", status: "FOLLOW_UP", createdAt: at(-20 * 24), updatedAt: at(-10 * 24), nextFollowUpAt: at(48) }),
  ];
  const entry = (id: string, data: Record<string, unknown>): LeadActivity => toLeadActivity(id, data);
  const activity = new Map<string, LeadActivity[]>([
    ["A", [
      entry("a1", { type: "CREATED", createdAt: at(8) }),
      entry("a2", { type: "CALL", outcome: "ANSWERED", status: "FOLLOW_UP", createdAt: at(10) }),
      entry("a3", { type: "ACTION_PLANNED", actionId: "act-meet", actionTypeId: "MEETING_OFFICE", createdAt: at(10.1) }),
      entry("a4", { type: "STATUS", status: "MEETING", createdAt: at(10.1) }),
    ]],
    ["B", [
      entry("b1", { type: "CALL", outcome: "ANSWERED", status: "FOLLOW_UP", createdAt: at(-29 * 24) }),
      entry("b2", { type: "STATUS", status: "WON", createdAt: at(11) }),
    ]],
    ["C", [entry("c1", { type: "CALL", outcome: "NO_ANSWER", status: "NO_ANSWER", createdAt: at(9.5) })]],
  ]);
  const actions = [
    toLeadAction("act-meet", { leadId: "A", typeId: "MEETING_OFFICE", kind: "MEETING_OFFICE", status: "PLANNED", at: at(30), createdAt: at(10.1) }),
    toLeadAction("act-held", { leadId: "B", typeId: "MEETING_SITE", kind: "MEETING_SITE", status: "DONE", at: at(9), createdAt: at(-5 * 24) }),
  ];
  const summary = buildDailySummary({ leads, activity, actions, range });
  assert.equal(summary.newLeads, 2);
  assert.equal(summary.calls, 2);
  assert.equal(summary.callsByOutcome.ANSWERED, 1);
  assert.equal(summary.callsByOutcome.NO_ANSWER, 1);
  assert.equal(summary.meetingsScheduled, 1);
  assert.equal(summary.meetingsHeld, 1);
  assert.equal(summary.statusChanges, 2);
  assert.equal(summary.won, 1);
  assert.deepEqual(summary.leads.map((row) => row.leadId), ["A", "C", "B"], "per lead, in the order things happened");
  assert.equal(summary.leads[0]!.entries.length, 4);

  const analytics = buildLeadAnalytics({ leads, activity, actions, range, now: new Date(at(13)) });
  assert.deepEqual(analytics.funnel.map((row) => [row.stage, row.count]), [["NEW", 2], ["IN_PROGRESS", 2], ["MEETING", 1], ["WON", 0], ["LOST", 0]]);
  assert.equal(analytics.funnel[2]!.percent, 50);
  assert.equal(analytics.avgFirstCallHours, 1.3, "A: 2h, C: 0.5h → 1.25");
  assert.deepEqual(analytics.stuck.map((row) => [row.leadId, row.reason]), [["D", "IDLE"], ["A", "NO_NEXT_STEP"], ["C", "NO_NEXT_STEP"]]);
  const month = buildLeadAnalytics({ leads, activity, actions, range: { from: new Date(at(-31 * 24)), to: range.to }, now: new Date(at(13)) });
  assert.equal(month.bySource.find((row) => row.key === "META")?.won, 1);
  assert.equal(month.byCategory[0]!.key, "", "leads without a category are grouped as \"none\"");
  console.log("LEAD_FOLLOWUP_PURE_PASS");
}

// ---------------------------------------------------------------- server flows (in-memory)

function seed() {
  db.docs.clear();
  db.docs.set(`businesses/${BIZ}`, { timezone: "Asia/Jerusalem", name: "Test" });
  for (const [id, name] of [["e1", "עובד 1"], ["e2", "עובד 2"], ["e3", "מנהל לידים"], ["e9", "מנהל"]]) {
    db.docs.set(`businesses/${BIZ}/employees/${id}`, { displayName: name, status: "ACTIVE" });
  }
  db.docs.set(`businesses/${BIZ}/leads/L1`, { name: "ליד אחד", phone: "0501234567", status: "FOLLOW_UP", assignedEmployeeId: "e1", callCount: 1, unreachedCount: 0, createdAt: new Date(Date.now() - 3 * DAY), updatedAt: new Date(Date.now() - 3 * DAY) });
  db.docs.set(`businesses/${BIZ}/leads/L2`, { name: "ליד ישן", phone: "0507654321", status: "FOLLOW_UP", assignedEmployeeId: "e2", callCount: 2, unreachedCount: 0, nextFollowUpAt: new Date(Date.now() + DAY), createdAt: new Date(Date.now() - 30 * DAY) });
}

const lead = (id: string) => toLead(id, db.docs.get(`businesses/${BIZ}/leads/${id}`)!);
const actionDoc = (id: string) => toLeadAction(id, db.docs.get(`businesses/${BIZ}/leadActions/${id}`)!);
const meetingDoc = (id: string) => db.docs.get(`businesses/${BIZ}/meetings/${id}`)!;
const activityTypes = (leadId: string) => db.childrenOf(`businesses/${BIZ}/leads/${leadId}/activity`).map((row) => String(row.data.type));

async function serverTests() {
  const server = await import("@/lib/crm/lead-actions-server");
  const write = await import("@/lib/crm/lead-write");
  const meetings = await import("@/lib/admin/meeting-write");
  const report = await import("@/lib/crm/lead-report-server");
  seed();
  const soon = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

  // Permissions: an employee works only their own leads; lists are for lead managers.
  assert.deepEqual(await server.createLeadAction(employee2, "L1", { typeId: "CALL", at: soon(2) }), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.deepEqual(await server.createLeadAction(actor({ permissions: [] }), "L1", { typeId: "CALL", at: soon(2) }), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.deepEqual(await server.changeLeadLists(employee1, { op: "add", list: "categories", label: "VIP" }), { ok: false, error: "FORBIDDEN", status: 403 });
  assert.equal(db.docs.has(`businesses/${BIZ}/settings/leadLists`), false, "nothing written when refused; defaults are not stored");

  // A follow-up of every type. Non-meetings stay on the lead; meetings also go to the meetings module.
  const created: Record<string, string> = {};
  for (const [index, typeId] of ["CALL", "WHATSAPP", "QUOTE", "OTHER", "MEETING_OFFICE", "MEETING_SITE", "MEETING_ZOOM"].entries()) {
    const result = await server.createLeadAction(employee1, "L1", { typeId, at: soon(5 + index), location: typeId === "MEETING_SITE" ? "הרצל 5, חיפה" : "", note: typeId });
    assert.ok(result.ok, `create ${typeId}`);
    created[typeId] = result.ok ? result.id : "";
    const saved = actionDoc(created[typeId]!);
    assert.equal(saved.status, "PLANNED");
    assert.equal(saved.assigneeEmployeeId, "e1");
    if (typeId.startsWith("MEETING")) {
      assert.ok(saved.meetingId, `${typeId} has a meeting`);
      const meeting = meetingDoc(saved.meetingId!);
      assert.equal(meeting.leadId, "L1");
      assert.equal(meeting.leadActionId, created[typeId]);
      assert.deepEqual(meeting.participantIds, ["e1"], "the owner, not the one who planned it");
      assert.equal(meeting.status, "SCHEDULED");
      assert.equal(saved.durationMinutes, 60);
    } else {
      assert.equal(saved.meetingId, null, `${typeId} stays a lead step`);
    }
  }
  assert.equal(meetingDoc(actionDoc(created.MEETING_SITE!).meetingId!).location, "הרצל 5, חיפה");
  assert.equal(meetingDoc(actionDoc(created.MEETING_OFFICE!).meetingId!).location, "משרד");
  assert.equal(lead("L1").status, "MEETING", "a meeting moves the lead to \"meeting set\"");
  assert.equal(lead("L1").nextActionId, created.CALL, "the earliest planned step is the next step");
  assert.ok(activityTypes("L1").filter((type) => type === "ACTION_PLANNED").length === 7);

  // The meeting changes in the calendar → the action follows; and the other way round.
  const officeMeetingId = actionDoc(created.MEETING_OFFICE!).meetingId!;
  const moved = new Date(Date.now() + 3 * DAY);
  moved.setUTCMinutes(0, 0, 0);
  const calendarEdit = await meetings.upsertMeeting({ actor: manager, businessId: BIZ, meetingId: officeMeetingId, data: { ...meetingDoc(officeMeetingId), startAt: moved.toISOString(), endAt: new Date(moved.getTime() + 90 * MIN).toISOString(), date: "", startTime: "", endTime: "" } });
  assert.ok(calendarEdit.ok);
  assert.equal(actionDoc(created.MEETING_OFFICE!).at?.getTime(), moved.getTime(), "moved in the calendar → moved on the lead");
  assert.equal(actionDoc(created.MEETING_OFFICE!).durationMinutes, 90);
  assert.equal(meetingDoc(officeMeetingId).leadId, "L1", "a calendar edit keeps the lead link");
  assert.ok(activityTypes("L1").includes("ACTION_UPDATED"));

  await meetings.upsertMeeting({ actor: manager, businessId: BIZ, meetingId: officeMeetingId, data: { ...meetingDoc(officeMeetingId), status: "CANCELLED" } });
  assert.equal(actionDoc(created.MEETING_OFFICE!).status, "CANCELLED", "cancelled in the calendar → cancelled on the lead");

  const zoomMeetingId = actionDoc(created.MEETING_ZOOM!).meetingId!;
  const newTime = soon(30);
  const leadSide = await server.changeLeadAction(employee1, "L1", created.MEETING_ZOOM!, { op: "update", action: { at: newTime, durationMinutes: 45, location: "https://zoom.us/j/1" } });
  assert.ok(leadSide.ok);
  assert.equal(new Date(meetingDoc(zoomMeetingId).startAt as Date).getTime(), new Date(newTime).getTime(), "changed on the lead → changed in the calendar");
  assert.equal(meetingDoc(zoomMeetingId).location, "https://zoom.us/j/1");
  assert.deepEqual(await server.changeLeadAction(employee1, "L1", created.MEETING_ZOOM!, { op: "update", action: { typeId: "CALL" } }), { ok: false, error: "KIND_CHANGE", status: 400 });
  await server.changeLeadAction(employee1, "L1", created.MEETING_ZOOM!, { op: "cancel" });
  assert.equal(meetingDoc(zoomMeetingId).status, "CANCELLED", "cancelled on the lead → cancelled in the calendar");

  const siteMeetingId = actionDoc(created.MEETING_SITE!).meetingId!;
  assert.ok((await meetings.deleteMeetingDoc({ actor: manager, businessId: BIZ, meetingId: siteMeetingId })).ok);
  assert.equal(actionDoc(created.MEETING_SITE!).status, "CANCELLED", "deleted in the calendar → cancelled on the lead");

  // "Done" asks for the next step: with it, a new step is planned in the same call; without it the lead is flagged.
  const doneWithNext = await server.changeLeadAction(employee1, "L1", created.CALL!, { op: "done", note: "דיברנו", next: { typeId: "QUOTE", at: soon(1) } });
  assert.ok(doneWithNext.ok && doneWithNext.nextId);
  assert.equal(actionDoc(created.CALL!).status, "DONE");
  assert.equal(actionDoc(created.CALL!).doneNote, "דיברנו");
  assert.equal(lead("L1").nextActionId, doneWithNext.ok ? doneWithNext.nextId : "", "the new step is next");
  for (const id of [doneWithNext.ok ? doneWithNext.nextId! : "", created.WHATSAPP!, created.QUOTE!, created.OTHER!]) {
    assert.ok((await server.changeLeadAction(employee1, "L1", id, { op: "done" })).ok);
  }
  assert.equal(lead("L1").nextFollowUpAt, null, "no follow-up → no next step");
  assert.ok(needsNextStep(lead("L1")), "an open lead without a next step is flagged");
  assert.deepEqual(await server.changeLeadAction(employee1, "L1", created.CALL!, { op: "done" }), { ok: false, error: "NOT_PLANNED", status: 400 });

  // Old lead (nextFollowUpAt only): shown as a call; done clears it; nothing written before that.
  const before = db.docs.size;
  const legacyList = await server.listLeadActions(employee2, "L2");
  assert.ok(legacyList.ok && legacyList.actions.length === 1 && legacyList.actions[0]!.legacy);
  assert.equal(db.docs.size, before, "reading writes nothing");
  assert.ok((await server.changeLeadAction(employee2, "L2", "legacy-L2", { op: "done", next: { typeId: "WHATSAPP", at: soon(4) } })).ok);
  assert.equal(lead("L2").nextActionTypeId, "WHATSAPP");
  assert.ok(activityTypes("L2").includes("ACTION_DONE"));

  // Call log: not reached → automatic callback as a planned call; reached → the chosen next step.
  seed();
  const unreached = await write.logLeadCall(employee1, "L1", { outcome: "NO_ANSWER" });
  assert.ok(unreached.ok && unreached.nextFollowUpAt);
  const auto = server.listLeadActions(employee1, "L1");
  const autoActions = await auto;
  assert.ok(autoActions.ok && autoActions.actions.length === 1 && autoActions.actions[0]!.kind === "CALL");
  const callActionId = autoActions.ok ? autoActions.actions[0]!.id : "";
  const reached = await write.logLeadCall(employee1, "L1", { outcome: "ANSWERED", nextStatus: "INTERESTED", actionId: callActionId, nextStep: { typeId: "MEETING_OFFICE", at: soon(26) } });
  assert.ok(reached.ok && !reached.nextError);
  assert.equal(actionDoc(callActionId).status, "DONE", "the call log closes the call it was for");
  assert.equal(lead("L1").status, "MEETING");
  assert.equal(lead("L1").nextActionTypeId, "MEETING_OFFICE");
  const won = await write.logLeadCall(employee1, "L1", { outcome: "ANSWERED", nextStatus: "WON" });
  assert.ok(won.ok && won.status === "WON");
  assert.ok(!needsNextStep(lead("L1")), "a closed lead needs no next step");

  // An employee without meetings permission still gets the lead's meeting (planned through the lead).
  seed();
  const noMeetingRights = actor({ permissions: ["leads.view"] });
  assert.ok((await server.createLeadAction(noMeetingRights, "L1", { typeId: "MEETING_OFFICE", at: soon(3) })).ok);
  // An employee cannot hand the step to someone else; a manager can.
  const own = await server.createLeadAction(employee1, "L1", { typeId: "CALL", at: soon(4), assigneeEmployeeId: "e2" });
  assert.equal(own.ok && actionDoc(own.id).assigneeEmployeeId, "e1");
  const given = await server.createLeadAction(manager, "L1", { typeId: "CALL", at: soon(5), assigneeEmployeeId: "e2" });
  assert.equal(given.ok && actionDoc(given.id).assigneeEmployeeId, "e2");

  // Agenda: an employee sees their own; a manager sees everything; old follow-ups included.
  const from = new Date(Date.now() - DAY);
  const to = new Date(Date.now() + 3 * DAY);
  const mine = await server.listAgenda(employee1, { from, to });
  const e2View = await server.listAgenda(employee2, { from, to });
  const all = await server.listAgenda(manager, { from, to });
  assert.ok(mine.ok && e2View.ok && all.ok);
  assert.equal(mine.ok && mine.actions.length, 2, "e1: the meeting and their own call");
  assert.deepEqual(e2View.ok && e2View.actions.map((item) => (item.legacy ? "legacy" : String(item.assigneeEmployeeId))).sort(), ["e2", "legacy"], "e2: the step given to them + their old lead's follow-up");
  assert.equal(all.ok && all.actions.length, 4);
  const managerMine = await server.listAgenda(manager, { from, to, mine: true });
  assert.equal(managerMine.ok && managerMine.actions.length, 0, "\"my work\" shows only the manager's own steps");
  assert.deepEqual(await server.listAgenda(employee1, { from: to, to: from }), { ok: false, error: "BAD_RANGE", status: 400 });

  // Lists: lead managers add (only when changing — one document); duplicates / in-use refused.
  const addCategory = await server.changeLeadLists(leadsManager, { op: "add", list: "categories", label: "לקוח חוזר" }, () => "");
  assert.ok(addCategory.ok);
  assert.ok(db.docs.has(`businesses/${BIZ}/settings/leadLists`));
  assert.deepEqual(await server.changeLeadLists(manager, { op: "add", list: "categories", label: "לקוח חוזר" }), { ok: false, error: "DUPLICATE", status: 409 });
  const categoryId = addCategory.ok ? addCategory.id : "";
  assert.ok((await write.updateLead(employee1, "L1", { categoryId, industryId: "RENOVATIONS" })).ok);
  assert.equal(lead("L1").categoryId, categoryId);
  assert.equal(lead("L1").industryId, "RENOVATIONS");
  assert.ok((await write.updateLead(employee1, "L1", { categoryId: "made-up" })).ok);
  assert.equal(lead("L1").categoryId, categoryId, "a value that is not in the list is ignored");
  assert.deepEqual(await server.changeLeadLists(manager, { op: "delete", list: "categories", id: categoryId }), { ok: false, error: "IN_USE", status: 409 });
  assert.deepEqual(await server.changeLeadLists(manager, { op: "delete", list: "actionTypes", id: "CALL" }), { ok: false, error: "BUILTIN", status: 400 });
  assert.ok((await server.changeLeadLists(manager, { op: "toggle", list: "categories", id: categoryId, active: false })).ok);

  // Report (daily summary + funnel) reads only.
  const sizeBefore = db.docs.size;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
  const daily = await report.buildLeadReport(manager, { from: today, to: today });
  assert.ok(daily.ok);
  assert.equal(daily.ok && daily.summary.meetingsScheduled, 1);
  assert.equal(db.docs.size, sizeBefore, "the report writes nothing");
  const employeeReport = await report.buildLeadReport(employee2, { from: today, to: today });
  assert.ok(employeeReport.ok && employeeReport.summary.leads.every((row) => row.leadId === "L2"), "an employee's report covers their leads only");
  assert.deepEqual(await report.buildLeadReport(manager, { from: today, to: "2020-01-01" }), { ok: false, error: "BAD_RANGE", status: 400 });

  // Changing an old lead's follow-up time turns it into a real step (nothing lost if it fails).
  seed();
  assert.deepEqual(await server.changeLeadAction(employee2, "L2", "legacy-L2", { op: "update", action: { typeId: "NOPE", at: soon(6) } }), { ok: false, error: "ACTION_TYPE", status: 400 });
  assert.ok(lead("L2").nextFollowUpAt, "a failed change keeps the old follow-up");
  const converted = await server.changeLeadAction(employee2, "L2", "legacy-L2", { op: "update", action: { typeId: "WHATSAPP", at: soon(6) } });
  assert.ok(converted.ok);
  assert.equal(lead("L2").nextActionTypeId, "WHATSAPP");
  assert.equal(legacyActionFor(lead("L2")), null, "no longer shown as an old follow-up");

  console.log("LEAD_FOLLOWUP_SERVER_PASS");
}

async function main() {
  pureTests();
  await serverTests();
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import assert from "node:assert/strict";
import {
  addMinutesToClock,
  applyTimeEdit,
  clockDuration,
  fillEmptyTime,
  nextRowStart,
  orderEntries,
  settleTime,
  subtractMinutesFromClock,
  taskHoursForRow,
  taskTimesOn,
  timeIssue,
  type DerivedClock,
  type TimeEdit,
  type TimeFields,
} from "@/lib/work-log/entry-time";
import {
  diffEntries,
  emptyEntry,
  entriesEqual,
  entryMinutes,
  isBlankEntry,
  sanitizeEntries,
  summarizeEntries,
  toWorkLog,
  validateForSave,
} from "@/lib/work-log/rules";
import type { WorkLogEntry } from "@/types/work-log";

const EMPTY: TimeFields = { timeMode: "DURATION", startTime: null, endTime: null, minutes: 0 };

/** Plays a series of edits the way the entry card does (keeping the "derived" memory between them). */
function play(start: TimeFields, edits: TimeEdit[], derived: DerivedClock = null) {
  let time = start;
  for (const edit of edits) {
    const result = applyTimeEdit(time, edit, derived);
    time = result.time;
    derived = result.derived;
  }
  return { time, derived };
}

// ---------------------------------------------------------------- clock helpers
assert.equal(addMinutesToClock("09:00", 90), "10:30");
assert.equal(addMinutesToClock("23:30", 60), null, "does not pass midnight");
assert.equal(subtractMinutesFromClock("10:30", 90), "09:00");
assert.equal(subtractMinutesFromClock("00:30", 60), null);
assert.equal(clockDuration(90), "1:30");
assert.equal(clockDuration(5), "0:05");

// ---------------------------------------------------------------- start + duration → end
{
  const { time } = play(EMPTY, [{ field: "start", value: "09:00" }, { field: "minutes", value: 90 }]);
  assert.equal(time.startTime, "09:00", "typing a duration keeps the start (the reported bug)");
  assert.equal(time.endTime, "10:30", "end is computed");
  assert.equal(time.minutes, 90);
  assert.equal(time.timeMode, "RANGE");
}

// Typing "1:30" key by key ("1" → 1h, "1:3" → 63m, "1:30") never loses the start.
{
  const { time } = play(EMPTY, [
    { field: "start", value: "09:00" },
    { field: "minutes", value: 60 },
    { field: "minutes", value: 63 },
    { field: "minutes", value: 90 },
  ]);
  assert.deepEqual(time, { timeMode: "RANGE", startTime: "09:00", endTime: "10:30", minutes: 90 });
}

// Quick buttons act like a typed duration.
{
  const { time } = play(EMPTY, [{ field: "start", value: "13:00" }, { field: "minutes", value: 30 }, { field: "minutes", value: 120 }]);
  assert.equal(time.startTime, "13:00");
  assert.equal(time.endTime, "15:00");
}

// ---------------------------------------------------------------- start + end → duration
{
  const { time } = play(EMPTY, [{ field: "start", value: "08:15" }, { field: "end", value: "10:00" }]);
  assert.equal(time.minutes, 105);
  assert.equal(time.timeMode, "RANGE");
}
{
  // End first, then start.
  const { time } = play(EMPTY, [{ field: "end", value: "12:00" }, { field: "start", value: "11:00" }]);
  assert.equal(time.minutes, 60);
  assert.equal(time.endTime, "12:00");
}

// ---------------------------------------------------------------- duration + start → end
{
  const { time, derived } = play(EMPTY, [{ field: "minutes", value: 90 }, { field: "start", value: "09:00" }]);
  assert.equal(time.endTime, "10:30");
  assert.equal(derived, "end");
  // A time input reports "09:03" before "09:30" while typing: the computed end follows, the duration stays.
  const next = play(time, [{ field: "start", value: "09:03" }, { field: "start", value: "09:30" }], derived);
  assert.equal(next.time.minutes, 90);
  assert.equal(next.time.endTime, "11:00");
}

// ---------------------------------------------------------------- end + duration → start
{
  const { time } = play(EMPTY, [{ field: "end", value: "17:00" }, { field: "minutes", value: 120 }]);
  assert.equal(time.startTime, "15:00");
  assert.equal(time.endTime, "17:00", "a typed end stays");
}

// ---------------------------------------------------------------- nothing is cleared automatically
{
  // Typed start and typed end, then a new duration: the end follows the start.
  const { time } = play(EMPTY, [{ field: "start", value: "09:00" }, { field: "end", value: "10:00" }, { field: "minutes", value: 30 }]);
  assert.equal(time.startTime, "09:00");
  assert.equal(time.endTime, "09:30");
  // Changing the start of a typed range keeps the typed end and recomputes the duration.
  const moved = play(time, [{ field: "end", value: "11:00" }, { field: "start", value: "10:00" }]);
  assert.equal(moved.time.endTime, "11:00");
  assert.equal(moved.time.minutes, 60);
}
// ---------------------------------------------------------------- deleting a field
const FULL: TimeFields = { timeMode: "RANGE", startTime: "09:00", endTime: "10:30", minutes: 90 };
{
  // Deleting "how long?" also deletes the end; the start stays.
  const { time, derived } = play(FULL, [{ field: "minutes", value: 0 }], "end");
  assert.deepEqual(time, { timeMode: "DURATION", startTime: "09:00", endTime: null, minutes: 0 });
  assert.equal(derived, null);
  assert.equal(entryMinutes(time), 0, "the duration does not come back from the clocks");
}
{
  // Deleting the end also deletes "how long?".
  const { time } = play(FULL, [{ field: "end", value: null }]);
  assert.deepEqual(time, { timeMode: "DURATION", startTime: "09:00", endTime: null, minutes: 0 });
}
{
  // Deleting the start keeps "how long?" and deletes the end.
  const { time } = play(FULL, [{ field: "start", value: null }]);
  assert.deepEqual(time, { timeMode: "DURATION", startTime: null, endTime: null, minutes: 90 });
  // Same when the start had been computed from the end.
  const computed = play(EMPTY, [{ field: "end", value: "17:00" }, { field: "minutes", value: 60 }, { field: "start", value: null }]);
  assert.deepEqual(computed.time, { timeMode: "DURATION", startTime: null, endTime: null, minutes: 60 });
}
{
  // A quick button after deleting: works from the start that stayed.
  const cleared = play(FULL, [{ field: "minutes", value: 0 }]);
  const quick = play(cleared.time, [{ field: "minutes", value: 30 }], cleared.derived);
  assert.deepEqual(quick.time, { timeMode: "RANGE", startTime: "09:00", endTime: "09:30", minutes: 30 });
  // After deleting the end, a quick button computes a new end too.
  const noEnd = play(FULL, [{ field: "end", value: null }, { field: "minutes", value: 120 }]);
  assert.equal(noEnd.time.endTime, "11:00");
  // After deleting the start, a quick button just sets the duration (no clocks appear by themselves).
  const noStart = play(FULL, [{ field: "start", value: null }, { field: "minutes", value: 15 }]);
  assert.deepEqual(noStart.time, { timeMode: "DURATION", startTime: null, endTime: null, minutes: 15 });
}
{
  // Typing a new end after deleting: the duration is computed again from the typed clocks.
  const { time } = play(FULL, [{ field: "end", value: null }, { field: "end", value: "11:00" }]);
  assert.equal(time.minutes, 120);
}

// A task's hours: first pick in an untouched row only; whatever the employee typed or deleted wins.
{
  const hours = { startTime: "12:00", endTime: "13:00" };
  assert.deepEqual(
    taskHoursForRow({ taskId: null, timeEdited: false }, hours),
    { timeMode: "RANGE", startTime: "12:00", endTime: "13:00", minutes: 60 },
    "replaces a start that only came from the previous row",
  );
  assert.equal(taskHoursForRow({ taskId: null, timeEdited: true }, hours), null, "deleted/typed times are not filled again");
  assert.equal(taskHoursForRow({ taskId: "t1", timeEdited: false }, hours), null, "only the first task picked in the row");
  assert.equal(taskHoursForRow({ taskId: null }, null), null);
  assert.equal(taskHoursForRow({ taskId: null }, hours)?.startTime, "12:00", "older rows without the flag count as untouched");
}
{
  // Past midnight: the start and the duration both stay.
  const { time } = play(EMPTY, [{ field: "start", value: "23:00" }, { field: "minutes", value: 120 }]);
  assert.equal(time.startTime, "23:00");
  assert.equal(entryMinutes(time), 120);
}

// ---------------------------------------------------------------- end before start
{
  const { time } = play(EMPTY, [{ field: "start", value: "12:00" }, { field: "end", value: "11:00" }]);
  assert.equal(timeIssue(time), "END_BEFORE_START");
  assert.equal(time.startTime, "12:00", "both clocks stay as typed");
  assert.equal(time.endTime, "11:00");
  assert.equal(entryMinutes(time), 0);
  // Never blocks a draft: the row still sanitizes and saves as typed.
  const [stored] = sanitizeEntries([{ ...emptyEntry("bad01"), clientName: "לקוח", description: "x", ...time }]);
  assert.equal(stored.startTime, "12:00");
  assert.equal(stored.endTime, "11:00");
  assert.equal(timeIssue({ startTime: "09:00", endTime: "10:00" }), null);
}

// ---------------------------------------------------------------- automatic filling (empty fields only)
assert.deepEqual(fillEmptyTime(EMPTY, { startTime: "10:00", endTime: "11:15" }), { timeMode: "RANGE", startTime: "10:00", endTime: "11:15", minutes: 75 });
assert.equal(fillEmptyTime({ ...EMPTY, startTime: "09:00" }, { startTime: "10:00", endTime: "11:00" }).startTime, "09:00", "a typed start is never replaced");
{
  const filled = fillEmptyTime({ ...EMPTY, minutes: 30 }, { startTime: "10:00", endTime: "12:00" });
  assert.equal(filled.minutes, 30, "the employee's duration wins over a task's hours");
  assert.equal(filled.endTime, "10:30");
}
assert.deepEqual(fillEmptyTime({ ...EMPTY, minutes: 60 }, { startTime: "14:00" }), { timeMode: "RANGE", startTime: "14:00", endTime: "15:00", minutes: 60 });
assert.equal(fillEmptyTime(EMPTY, { startTime: "14:00", endTime: "13:00" }).endTime, null, "a suggested end before the start is not used");
assert.deepEqual(
  fillEmptyTime(EMPTY, { startTime: "08:00", endTime: "08:30", minutes: 30 }),
  { timeMode: "RANGE", startTime: "08:00", endTime: "08:30", minutes: 30 },
  "a timer brings its clock times and duration",
);
assert.deepEqual(fillEmptyTime(EMPTY, { startTime: "08:00", endTime: null, minutes: 25 }).endTime, "08:25");

// New row start: the day's latest end, or clock-in on the first row.
assert.equal(nextRowStart([], "08:05"), "08:05");
assert.equal(nextRowStart([{ startTime: "08:05", endTime: "09:30" }, { startTime: "09:30", endTime: "11:00" }], "08:05"), "11:00");
assert.equal(nextRowStart([{ startTime: null, endTime: null }], "08:05"), null, "clock-in only for the first row");
assert.equal(nextRowStart([], null), null);
assert.equal(isBlankEntry({ ...emptyEntry("blnk1"), startTime: "08:05" }), true, "an auto-filled start alone is still a blank row");
assert.equal(validateForSave([{ ...emptyEntry("blnk2"), startTime: "08:05" }, { ...emptyEntry("full1"), clientName: "א", description: "ב", minutes: 30 }]).ok, true);

// A task's hours count for its own day only.
const task = { startTime: "10:00", endTime: "11:00", scheduledDate: "2026-12-15", repeating: false, today: true };
assert.deepEqual(taskTimesOn(task, "2026-12-15", "2026-12-15"), { startTime: "10:00", endTime: "11:00" });
assert.equal(taskTimesOn(task, "2026-12-14", "2026-12-15"), null);
assert.equal(taskTimesOn({ ...task, endTime: null }, "2026-12-15", "2026-12-15"), null);
assert.deepEqual(taskTimesOn({ ...task, repeating: true, scheduledDate: "2026-01-01" }, "2026-12-15", "2026-12-15"), { startTime: "10:00", endTime: "11:00" });

// ---------------------------------------------------------------- order
{
  const rows = [
    { id: "a", startTime: null },
    { id: "b", startTime: "11:00" },
    { id: "c", startTime: "09:00" },
    { id: "d", startTime: null },
    { id: "e", startTime: "09:00" },
  ];
  assert.deepEqual(orderEntries(rows).map((row) => row.id), ["c", "e", "b", "a", "d"], "by start, ties and untimed rows keep the order they were added");
  assert.deepEqual(orderEntries([{ id: "x", startTime: null }, { id: "y", startTime: null }]).map((row) => row.id), ["x", "y"]);
}

// ---------------------------------------------------------------- saving and updating a stored row
{
  // A stored row as it comes back from the server (duration only, old shape).
  const stored: WorkLogEntry = { ...emptyEntry("row01"), clientName: "לקוח א", description: "דוח", minutes: 60 };
  const other: WorkLogEntry = { ...emptyEntry("row02"), clientName: "לקוח ב", description: "שיחה", timeMode: "RANGE", startTime: "12:00", endTime: "12:30", minutes: 30 };

  // Employee adds a start, then types a duration (the card's path).
  const edited = play(stored, [{ field: "start", value: "09:00" }, { field: "minutes", value: 90 }]);
  const updated: WorkLogEntry = { ...stored, ...edited.time };

  // What the autosave sends goes through JSON and the server's sanitizer.
  const sent = sanitizeEntries(JSON.parse(JSON.stringify([updated, other])));
  assert.equal(sent[0].startTime, "09:00");
  assert.equal(sent[0].endTime, "10:30");
  assert.equal(sent[0].minutes, 90, "the computed values are what is saved");
  assert.equal(entriesEqual([stored, other], sent), false, "the save is seen as a change");

  // Totals: the row badge and "reported today".
  assert.equal(summarizeEntries(sent).totalMinutes, 120);

  // After a refresh the same values come back.
  const reloaded = toWorkLog("e1_2026-12-15", { entries: JSON.parse(JSON.stringify(sent)), status: "SAVED", version: 3 });
  assert.deepEqual(reloaded.entries[0], sent[0]);
  assert.equal(reloaded.totalMinutes, 120);

  // History ("עודכן ב-") still records the change as a time change.
  const diff = diffEntries([stored, other], sent);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].type, "changed");
  assert.deepEqual(diff[0].type === "changed" ? diff[0].fields : [], ["time"]);

  // Changing the end of the saved row recomputes the duration and the total.
  const again = play(reloaded.entries[0], [{ field: "end", value: "11:00" }]);
  const resent = sanitizeEntries([{ ...reloaded.entries[0], ...again.time }, reloaded.entries[1]]);
  assert.equal(resent[0].minutes, 120);
  assert.equal(summarizeEntries(resent).totalMinutes, 150);

  // Deleting on a saved row: the empty fields are saved empty and stay empty after a refresh.
  const savedRow = reloaded.entries[0];
  const deleted = play(savedRow, [{ field: "end", value: null }]);
  const afterDelete = sanitizeEntries(JSON.parse(JSON.stringify([{ ...savedRow, ...deleted.time, timeEdited: true }, reloaded.entries[1]])));
  assert.equal(afterDelete[0].startTime, "09:00");
  assert.equal(afterDelete[0].endTime, null);
  assert.equal(afterDelete[0].minutes, 0);
  assert.equal(afterDelete[0].timeEdited, true, "the 'employee touched the times' mark is saved");
  const refreshed = toWorkLog("e1_2026-12-15", { entries: JSON.parse(JSON.stringify(afterDelete)), status: "SAVED", version: 4 });
  assert.equal(refreshed.entries[0].endTime, null, "a deleted end does not come back after a refresh");
  assert.equal(entryMinutes(refreshed.entries[0]), 0, "a deleted duration does not come back after a refresh");
  assert.equal(refreshed.entries[0].timeEdited, true);
  assert.equal(refreshed.totalMinutes, 30, "the total drops with the deleted row time");
  assert.equal(taskHoursForRow(refreshed.entries[0], { startTime: "12:00", endTime: "13:00" }), null, "task hours do not refill it");
  // Deleting the start of a saved row: duration stays, end goes, also after a refresh.
  const noStart = play(savedRow, [{ field: "start", value: null }]);
  const [keptDuration] = sanitizeEntries(JSON.parse(JSON.stringify([{ ...savedRow, ...noStart.time, timeEdited: true }])));
  assert.deepEqual([keptDuration.startTime, keptDuration.endTime, keptDuration.minutes], [null, null, 90]);
  // Older stored rows have no flag: read as untouched.
  assert.equal(sanitizeEntries([{ ...stored, timeEdited: undefined }])[0].timeEdited, false);

  // A start alone with a duration (no end) is kept as typed too.
  const startOnly = sanitizeEntries([{ ...stored, ...settleTime({ startTime: "07:00", endTime: null, minutes: 45 }) }])[0];
  assert.equal(startOnly.startTime, "07:00");
  assert.equal(startOnly.minutes, 45);
}

console.log("work-log entry time: ok");

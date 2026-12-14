import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALENDAR_COLOR_META, CALENDAR_DOT_HEX, colorByIndex, employeeColorMap } from "@/lib/admin/palette";
import { CALENDAR_HOUR_END, CALENDAR_HOUR_START, WORK_HOUR_END, WORK_HOUR_START } from "@/lib/admin/meeting-time";
import { eventsDuring, layoutDayEvents, layoutDayWithBackground, LONG_EVENT_MINUTES, maxSideBySide } from "@/lib/admin/calendar-layout";

const ev = (id: string, start: number, end: number) => ({ item: id, start, end });

// No overlap: every event gets the full width.
let result = layoutDayEvents([ev("a", 0, 60), ev("b", 60, 120)], 2);
assert.deepEqual(result.placed.map((item) => [item.item, item.col, item.cols]), [["a", 0, 1], ["b", 0, 1]]);
assert.deepEqual(result.overflow, []);

// Two overlapping: side by side, half width each.
result = layoutDayEvents([ev("a", 0, 60), ev("b", 30, 90)], 2);
assert.deepEqual(result.placed.map((item) => [item.item, item.col, item.cols]), [["a", 0, 2], ["b", 1, 2]]);

// A chain (a overlaps b, b overlaps c) is one cluster with the same width for all.
result = layoutDayEvents([ev("a", 0, 60), ev("b", 45, 120), ev("c", 100, 150)], 3);
assert.deepEqual(result.placed.map((item) => [item.item, item.col, item.cols]), [["a", 0, 2], ["b", 1, 2], ["c", 0, 2]]);

// Same start: the longer one takes the first column.
result = layoutDayEvents([ev("short", 0, 30), ev("long", 0, 120)], 2);
assert.equal(result.placed.find((item) => item.item === "long")?.col, 0);

// Three at once in a week view (2 side by side): one shown, "+2" chip for the rest.
result = layoutDayEvents([ev("a", 0, 60), ev("b", 0, 60), ev("c", 15, 45)], 2);
assert.deepEqual(result.placed.map((item) => [item.item, item.col, item.cols]), [["a", 0, 2]]);
assert.equal(result.overflow.length, 1);
assert.deepEqual(result.overflow[0].items.sort(), ["b", "c"]);
assert.equal(result.overflow[0].col, 1);
assert.equal(result.overflow[0].start, 0);

// The same three fit in a day view.
result = layoutDayEvents([ev("a", 0, 60), ev("b", 0, 60), ev("c", 15, 45)], maxSideBySide(1));
assert.equal(result.overflow.length, 0);
assert.equal(result.placed.length, 3);

// Zero-length events still get a slot.
result = layoutDayEvents([ev("a", 30, 30)], 2);
assert.equal(result.placed[0].end, 31);

assert.equal(maxSideBySide(7), 2);
assert.equal(maxSideBySide(3), 3);

// A long shift goes to the background; short events beside it are laid out as if it were not there.
const shift = { item: "shift", start: 60, end: 60 + 8 * 60 };
const a = { item: "a", start: 120, end: 180 };
const b = { item: "b", start: 120, end: 180 };
const withShift = layoutDayWithBackground([shift, a, b], 2);
assert.deepEqual(withShift.background.map((event) => event.item), ["shift"]);
assert.equal(withShift.background[0].cols, 1, "alone in the background it takes the full width");
assert.deepEqual(withShift.placed.map((event) => [event.item, event.col, event.cols]), [["a", 0, 2], ["b", 1, 2]]);
assert.equal(withShift.overflow.length, 0, "the shift does not push the short events into +N");
// Only long events (or only short ones): normal layout, nothing in the background.
assert.equal(layoutDayWithBackground([shift], 2).background.length, 0);
assert.equal(layoutDayWithBackground([a, b], 2).background.length, 0);
assert.equal(layoutDayWithBackground([shift, { item: "s2", start: 0, end: 600 }], 2).placed.length, 2);
assert.equal(LONG_EVENT_MINUTES, 240);
// Exactly 4 hours counts as long; 3:59 does not.
assert.equal(layoutDayWithBackground([{ item: "x", start: 0, end: 240 }, a], 2).background.length, 1);
assert.equal(layoutDayWithBackground([{ item: "x", start: 0, end: 239 }, a], 2).background.length, 0);

// "+X" list: everything going on during that hour, earliest first.
const hour = eventsDuring([b, shift, { item: "late", start: 200, end: 230 }, { item: "edge", start: 180, end: 200 }], 120, 180);
assert.deepEqual(hour, ["shift", "b"]);

// Event stripes use the employee's colour from the side list (same order, same tone).
const colors = employeeColorMap(["e1", "e2", "e3"]);
assert.equal(colors.get("e1"), CALENDAR_DOT_HEX[colorByIndex(0)]);
assert.equal(colors.get("e2"), CALENDAR_DOT_HEX[colorByIndex(1)]);
assert.equal(colors.get("e3"), CALENDAR_DOT_HEX[colorByIndex(2)]);
assert.equal(colors.get("other"), undefined);
assert.match(CALENDAR_COLOR_META.BLUE.dot, /sky-500/);
assert.equal(CALENDAR_DOT_HEX.BLUE, "#0ea5e9");
for (const hex of Object.values(CALENDAR_DOT_HEX)) assert.match(hex, /^#[0-9a-f]{6}$/);

// Whole day reachable, working hours shown first.
assert.equal(CALENDAR_HOUR_START, 0);
assert.equal(CALENDAR_HOUR_END, 23);
assert.deepEqual([WORK_HOUR_START, WORK_HOUR_END], [8, 18]);

// The grid: the week fits the width (no minimum column width), opens on 08:00, long events in the background.
const grid = readFileSync("src/components/admin/meeting-time-grid.tsx", "utf8");
assert.match(grid, /minmax\(0, 1fr\)/);
assert.doesNotMatch(grid, /min-w-max/);
assert.match(grid, /scrollTop = Math\.max\(0, \(WORK_HOUR_START/);
assert.match(grid, /layoutDayWithBackground/);
assert.match(grid, /laid\.background\.map\(\(placed\) => renderEvent\(placed, true\)\)/);
assert.match(grid, /meetings\.moreCount/);
assert.match(grid, /eventsDuring\(/);
assert.match(grid, /LONG_PRESS_MS/);

console.log("calendar-layout.test.ts: OK");

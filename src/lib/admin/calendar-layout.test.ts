import assert from "node:assert/strict";
import { layoutDayEvents, maxSideBySide } from "@/lib/admin/calendar-layout";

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

console.log("calendar-layout.test.ts: OK");

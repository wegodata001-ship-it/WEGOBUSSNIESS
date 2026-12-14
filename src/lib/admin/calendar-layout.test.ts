import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALENDAR_COLOR_META, CALENDAR_DOT_HEX, colorByIndex, employeeColorMap, readableTextOn } from "@/lib/admin/palette";
import { CALENDAR_HOUR_END, CALENDAR_HOUR_START, WORK_HOUR_END, WORK_HOUR_START } from "@/lib/admin/meeting-time";
import { layoutCalendarDay, layoutDayEvents, LONG_EVENT_MINUTES, maxSideBySide, MIN_EVENT_MINUTES } from "@/lib/admin/calendar-layout";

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

assert.equal(maxSideBySide(1), 6);

// ── Week/day grid layout ──────────────────────────────────────────────────────
type Card = { item: string; start: number; end: number; col: number; cols: number; chipLane: boolean };
const MIN = MIN_EVENT_MINUTES;
/** No two cards in the same column may overlap on screen (drawn height = at least MIN minutes). */
function assertNoCardOverlap(cards: Card[]) {
  for (const left of cards) {
    for (const right of cards) {
      if (left === right || left.col !== right.col) continue;
      const leftEnd = Math.max(left.end, left.start + MIN);
      const rightEnd = Math.max(right.end, right.start + MIN);
      assert.ok(leftEnd <= right.start || rightEnd <= left.start, `${left.item} and ${right.item} overlap in column ${left.col}`);
    }
  }
}

// Five events at 08:00 in the week: 2 cards + "+3" that lists all five.
const busy = ["m1", "m2", "t1", "t2", "t3"].map((id, index) => ({ item: id, start: 480, end: 480 + 30 + index * 15 }));
let day = layoutCalendarDay(busy, { maxCards: 2, maxCardsWithChip: 2 });
assert.equal(day.placed.length, 2);
assert.ok(day.placed.every((card) => card.cols === 2 && card.chipLane && card.col < 2));
assert.equal(day.overflow.length, 1);
assert.equal(day.overflow[0].items.length, 3);
assert.deepEqual([...day.overflow[0].all].sort(), ["m1", "m2", "t1", "t2", "t3"]);
assertNoCardOverlap(day.placed);
// Not room for two next to the chip: one card + "+4".
day = layoutCalendarDay(busy, { maxCards: 2, maxCardsWithChip: 1 });
assert.equal(day.placed.length, 1);
assert.equal(day.overflow[0].items.length, 4);
// Day view: room for all five side by side, no chip.
day = layoutCalendarDay(busy, { maxCards: maxSideBySide(1) });
assert.equal(day.placed.length, 5);
assert.equal(day.overflow.length, 0);
assert.ok(day.placed.every((card) => card.cols === 5 && !card.chipLane));
assert.equal(new Set(day.placed.map((card) => card.col)).size, 5);

// Two that fit: side by side at half width, no chip lane.
day = layoutCalendarDay([ev("a", 480, 540), ev("b", 500, 560)], { maxCards: 2 });
assert.deepEqual(day.placed.map((card) => [card.item, card.col, card.cols, card.chipLane]), [["a", 0, 2, false], ["b", 1, 2, false]]);

// Very short tasks one after another: on screen they are MIN minutes tall, so they must not share a column.
day = layoutCalendarDay([ev("x", 480, 485), ev("y", 490, 495), ev("z", 520, 530)], { maxCards: 2 });
assertNoCardOverlap(day.placed);
assert.notEqual(day.placed.find((card) => card.item === "x")!.col, day.placed.find((card) => card.item === "y")!.col);
assert.equal(day.placed.find((card) => card.item === "z")!.cols, 1, "z starts after both are drawn: a group of its own, full width");
assert.equal(day.placed.find((card) => card.item === "x")!.end, 485, "the real end is kept for the card height");

// A long shift is a strip at the edge: it takes no card column and pushes nothing into +X.
const shift = ev("shift", 480, 480 + 8 * 60);
day = layoutCalendarDay([shift, ev("a", 540, 600), ev("b", 540, 600)], { maxCards: 2 });
assert.deepEqual(day.strips.map((strip) => [strip.item, strip.lane]), [["shift", 0]]);
assert.equal(day.stripLanes, 1);
assert.deepEqual(day.placed.map((card) => [card.item, card.col, card.cols]), [["a", 0, 2], ["b", 1, 2]]);
assert.equal(day.overflow.length, 0);
// Two shifts at once: two lanes. Exactly 4 hours is long; 3:59 is a card.
day = layoutCalendarDay([shift, ev("s2", 420, 900)], { maxCards: 2 });
assert.equal(day.stripLanes, 2);
assert.equal(day.placed.length, 0);
assert.equal(LONG_EVENT_MINUTES, 240);
assert.equal(layoutCalendarDay([ev("x", 0, 240)], { maxCards: 2 }).strips.length, 1);
assert.equal(layoutCalendarDay([ev("x", 0, 239)], { maxCards: 2 }).strips.length, 0);

// Many busy groups across a whole day: still no overlap anywhere.
const crowd = Array.from({ length: 40 }, (_, index) => ev(`e${index}`, 420 + ((index * 37) % 600), 420 + ((index * 37) % 600) + 10 + ((index * 13) % 90)));
for (const maxCards of [1, 2, 3, 6]) {
  day = layoutCalendarDay(crowd, { maxCards, maxCardsWithChip: Math.max(1, maxCards - 1) });
  assertNoCardOverlap(day.placed);
  assert.ok(day.placed.every((card) => card.col < card.cols));
  assert.equal(day.placed.length + day.overflow.reduce((sum, chip) => sum + chip.items.length, 0), crowd.length, "every event is a card or in a +X list");
}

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
assert.match(grid, /layoutCalendarDay\(/);
assert.match(grid, /meetings\.moreCount/);
assert.match(grid, /LONG_PRESS_MS/);
// Week cards: one line "08:00 · title…" (start time only), the name only above 45 minutes.
assert.match(grid, /const NAME_MIN_MINUTES = 45;/);
assert.match(grid, /const showName = minutes > NAME_MIN_MINUTES && Boolean\(first\)/);
assert.match(grid, /const stacked = cardPx < NARROW_CARD_PX/);
assert.match(grid, /<span className="min-w-0 truncate font-medium">\{event\.title\}<\/span>/);
assert.match(grid, /className=\{`absolute z-\[5\] select-none overflow-hidden rounded-md px-1\.5 /);
// Meeting = full colour card, task = dashed light card with an icon; legend above the board.
assert.match(grid, /border: `1\.5px dashed \$\{hex\}`/);
assert.match(grid, /<CalendarLegend \/>/);
assert.match(grid, /isTask \? <ClipboardCheck/);
// Long events are strips at the edge, a day header opens the day view.
assert.match(grid, /laid\.strips\.map\(renderStrip\)/);
assert.match(grid, /onClick=\{\(\) => onDayOpen\(day\)\}/);
const meetingsView = readFileSync("src/components/admin/meetings-view.tsx", "utf8");
assert.match(meetingsView, /onDayOpen=\{\(date\) => \{\s*setAnchor\(date\);\s*setView\("day"\);/);

// Text on a full-colour meeting card stays readable.
assert.equal(readableTextOn("#fbbf24"), "#0f172a", "amber → dark text");
assert.equal(readableTextOn("#1e3a8a"), "#ffffff", "deep blue → white text");
for (const hex of Object.values(CALENDAR_DOT_HEX)) {
  // The better of dark/white on every employee colour (violet is the weakest: 4.47:1 with dark text).
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => { const c = ((value >> shift) & 255) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  const ratio = readableTextOn(hex) === "#ffffff" ? 1.05 / (lum + 0.05) : (lum + 0.05) / 0.0555;
  assert.ok(ratio >= 4.4, `${hex}: ${ratio.toFixed(2)}`);
}
assert.equal(readableTextOn("#000000"), "#ffffff");
assert.equal(readableTextOn("#ffffff"), "#0f172a");

console.log("calendar-layout.test.ts: OK");

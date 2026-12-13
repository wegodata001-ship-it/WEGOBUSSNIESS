import assert from "node:assert/strict";
import { hebrewCalendarDate, hebrewNumeral } from "./hebrew-date";

assert.equal(hebrewNumeral(3), "ג׳");
assert.equal(hebrewNumeral(15), "ט״ו");
assert.equal(hebrewNumeral(16), "ט״ז");
assert.equal(hebrewNumeral(30), "ל׳");
assert.equal(hebrewNumeral(5787), "תשפ״ז");
assert.equal(hebrewNumeral(5800), "ת״ת");
assert.equal(hebrewCalendarDate("2026-12-13"), "ג׳ בטבת תשפ״ז");

console.log("hebrew date: ok");

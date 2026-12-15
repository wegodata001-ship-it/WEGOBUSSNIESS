import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activityForTaskType, appendDescription, detailsStartOpen } from "@/lib/work-log/activity";

// ---------------------------------------------------------------- "סוג פעילות" from the task's type
assert.equal(activityForTaskType("CALL", "שיחה"), "PHONE");
assert.equal(activityForTaskType("MEETING", "פגישה"), "MEETING");
assert.equal(activityForTaskType("CLIENT_CONTACT", "שיחה / פגישה עם לקוח"), "PHONE", "a call first");
assert.equal(activityForTaskType("custom-1", "שיחת זום שבועית"), "ZOOM");
assert.equal(activityForTaskType("custom-2", "פגישת צוות"), "MEETING");
assert.equal(activityForTaskType("custom-3", "פגישה עם לקוח"), "MEETING");
assert.equal(activityForTaskType("custom-4", "مكالمة هاتفية"), "PHONE");
assert.equal(activityForTaskType("custom-5", "اجتماع"), "MEETING");
assert.equal(activityForTaskType("BOOKKEEPING", "הנהלת חשבונות"), "WORK");
assert.equal(activityForTaskType("GENERAL", ""), "WORK", "no type → עבודה");
assert.equal(activityForTaskType(null, null), "WORK");

// ---------------------------------------------------------------- "פרטים נוספים" opens by itself
assert.equal(detailsStartOpen(null), false);
assert.equal(detailsStartOpen("WORK"), false);
assert.equal(detailsStartOpen("PHONE"), true);
assert.equal(detailsStartOpen("ZOOM"), true);
assert.equal(detailsStartOpen("MEETING"), true);

// ---------------------------------------------------------------- ready text adds, never replaces
assert.equal(appendDescription("", "עדכונים במערכת"), "עדכונים במערכת");
assert.equal(appendDescription("תיקון דוח", "עדכונים במערכת"), "תיקון דוח, עדכונים במערכת");
assert.equal(appendDescription("תיקון דוח, עדכונים במערכת", "עדכונים במערכת"), "תיקון דוח, עדכונים במערכת", "no double text");

// ---------------------------------------------------------------- the row's layout
const card = readFileSync("src/components/work-log/work-log-entry-card.tsx", "utf8").replace(/\r\n/g, "\n");
const clock = card.indexOf('data-testid="work-log-clock"');
const more = card.indexOf('data-testid="work-log-more"');
const details = card.indexOf('data-testid="work-log-details"');
assert.ok(clock > 0 && more > clock && details > more, "start → end stay visible; \"פרטים נוספים\" comes under them");
assert.ok(card.includes('t("workLog.moreDetails")') && !card.includes('t("workLog.more")'), "the button is \"פרטים נוספים\"");
assert.ok(card.includes('role="radiogroup"') && card.includes('t("workLog.quickText")') && card.includes('t("workLog.quickHint")'));
assert.ok(card.includes("appendDescription(entry.description, t(key))"), "ready text is added to the description");
assert.ok(card.includes("task && !activityByHand ? activityForTaskType("), "a task sets the activity only if not chosen by hand");
assert.ok(card.includes("setActivityByHand(true)"));
assert.ok(card.includes("useState(() => detailsStartOpen(entry.activityType))"));

for (const file of ["src/lib/i18n/he.ts", "src/lib/i18n/ar.ts", "src/lib/i18n/types.ts"]) {
  const text = readFileSync(file, "utf8");
  for (const key of ["workLog.moreDetails", "workLog.quickText", "workLog.quickHint"]) assert.ok(text.includes(`"${key}"`), `${key} in ${file}`);
}
const he = readFileSync("src/lib/i18n/he.ts", "utf8");
assert.ok(he.includes('"workLog.quick.requests": "רישום בקשת לקוח"'));
assert.ok(he.includes('"workLog.moreDetails": "פרטים נוספים"'));

console.log("WORK_LOG_ACTIVITY_PASS");

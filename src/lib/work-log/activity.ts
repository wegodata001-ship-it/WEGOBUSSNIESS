import type { WorkLogActivityType } from "@/types/work-log";

/**
 * "סוג פעילות" for a work-log row picked from a task, from the task's type ("סוג משימה"):
 * a call → "שיחה טלפונית", a meeting → "פגישה", a Zoom call → "שיחת זום", anything else → "עבודה".
 * Task types are the business's own editable list, so the name is read as well as the id.
 */
const ZOOM = /זום|zoom|زوم/i;
const PHONE = /שיחה|שיחת|טלפון|call|phone|مكالمة|اتصال|هاتف/i;
const MEETING = /פגישה|פגישת|meeting|اجتماع|لقاء/i;

export function activityForTaskType(id: string | null | undefined, name: string | null | undefined): WorkLogActivityType {
  if (id === "CALL") return "PHONE";
  if (id === "MEETING") return "MEETING";
  const text = (name ?? "").trim();
  if (!text) return "WORK";
  if (ZOOM.test(text)) return "ZOOM";
  if (PHONE.test(text)) return "PHONE";
  if (MEETING.test(text)) return "MEETING";
  return "WORK";
}

/** "פרטים נוספים" opens by itself when the row already has an activity other than "עבודה". */
export function detailsStartOpen(activityType: WorkLogActivityType | null | undefined) {
  return Boolean(activityType && activityType !== "WORK");
}

/** "טקסט מוכן לתיאור": adds the text after what is written, never replaces it. */
export function appendDescription(current: string, text: string) {
  const base = current.trim();
  if (!base) return text;
  if (base.includes(text)) return current;
  return `${base}, ${text}`;
}

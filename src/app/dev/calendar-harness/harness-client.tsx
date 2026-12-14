"use client";

import { useState } from "react";
import { MeetingTimeGrid } from "@/components/admin/meeting-time-grid";
import type { CalendarEvent } from "@/lib/admin/calendar-events";
import { CALENDAR_COLOR_META, colorByIndex } from "@/lib/admin/palette";
import { shiftDateOnly } from "@/lib/dates/format";
import type { Employee } from "@/types/employee";

// Made-up data only — nothing here is read from or written to Firebase.
const employees = [
  { id: "e1", displayName: "סהם" },
  { id: "e2", displayName: "נור" },
  { id: "e3", displayName: "ראמי" },
  { id: "e4", displayName: "לינא" },
  { id: "e5", displayName: "עומר" },
] as unknown as Employee[];

const WEEK_START = "2026-12-13";

function ev(id: string, kind: CalendarEvent["kind"], date: string, startTime: string, endTime: string, title: string, people: string[]): CalendarEvent {
  return { id, kind, title, date, startTime, endTime, color: "BLUE", type: kind === "meeting" ? "MEETING" : "GENERAL", people, projectId: null, departmentId: null, status: "TODO", location: null };
}

const events: CalendarEvent[] = [
  // 13.12 — five things at 08:00, a shift, and short tasks one after another.
  ev("m1", "meeting", "2026-12-13", "08:00", "09:00", "פגישת צוות שבועית עם כל המחלקות", ["e1", "e2"]),
  ev("m2", "meeting", "2026-12-13", "08:00", "08:30", "שיחת לקוח – אלמוג בנייה", ["e2"]),
  ev("t1", "task", "2026-12-13", "08:00", "09:30", "הכנת הצעת מחיר לפרויקט מגורים", ["e3"]),
  ev("t2", "task", "2026-12-13", "08:00", "08:45", "בדיקת תוכניות חשמל", ["e4"]),
  ev("t3", "task", "2026-12-13", "08:00", "10:00", "עדכון לוח זמנים", ["e5"]),
  ev("s1", "task", "2026-12-13", "08:00", "16:00", "משמרת משרד", ["e1"]),
  ev("t4", "task", "2026-12-13", "11:00", "11:10", "להתקשר לספק", ["e3"]),
  ev("t5", "task", "2026-12-13", "11:10", "11:20", "לשלוח חשבונית", ["e3"]),
  ev("t6", "task", "2026-12-13", "11:20", "11:30", "לעדכן את הלקוח", ["e4"]),
  ev("m3", "meeting", "2026-12-13", "13:00", "14:30", "סיור באתר – רחוב הגפן 12", ["e1", "e4", "e5"]),
  // The rest of the week.
  ev("m4", "meeting", "2026-12-14", "09:00", "10:00", "פגישת תכנון", ["e2"]),
  ev("t7", "task", "2026-12-14", "09:30", "11:00", "חישובי כמויות", ["e3"]),
  ev("m5", "meeting", "2026-12-15", "10:00", "11:00", "ישיבת הנהלה", ["e1"]),
  ev("t8", "task", "2026-12-16", "08:30", "12:00", "הגשת היתר", ["e5"]),
  ev("t9", "task", "2026-12-16", "09:00", "09:30", "תיאום עם המהנדס", ["e4"]),
  ev("s2", "meeting", "2026-12-17", "07:00", "15:00", "יום הדרכה", ["e2"]),
  ev("m6", "meeting", "2026-12-17", "10:00", "11:00", "פגישה עם האדריכלית", ["e3"]),
];

export function CalendarHarnessClient() {
  const [view, setView] = useState<"week" | "three" | "day">("week");
  const [anchor, setAnchor] = useState(WEEK_START);
  const days = view === "week"
    ? Array.from({ length: 7 }, (_, index) => shiftDateOnly(WEEK_START, index))
    : view === "three" ? [0, 1, 2].map((index) => shiftDateOnly(anchor, index)) : [anchor];
  return (
    <div className="flex h-screen bg-[var(--bg,#f8fafc)]">
      <div className="hidden w-[17.5rem] shrink-0 bg-[var(--sidebar)] lg:block" />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
        <div className="flex gap-2 text-sm">
          <button type="button" data-testid="harness-week" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5" onClick={() => setView("week")}>שבוע</button>
          <button type="button" data-testid="harness-day" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5" onClick={() => { setAnchor("2026-12-13"); setView("day"); }}>יום</button>
          <button type="button" data-testid="harness-three" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5" onClick={() => { setAnchor("2026-12-13"); setView("three"); }}>3 ימים</button>
          <span className="self-center text-slate-500">{view === "week" ? "13.12 – 19.12" : anchor}</span>
        </div>
        <div className="flex min-h-0 flex-1 gap-4">
          <aside className="hidden w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-3 lg:block">
            {employees.map((employee, index) => (
              <p key={employee.id} className="flex items-center gap-2 py-1 text-sm">
                <span className={`h-2.5 w-2.5 rounded-full ${CALENDAR_COLOR_META[colorByIndex(index)].dot}`} /> {employee.displayName}
              </p>
            ))}
          </aside>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <MeetingTimeGrid
              days={days}
              events={events}
              employees={employees}
              projects={[]}
              departments={[]}
              today="2026-12-14"
              timeZone="Asia/Jerusalem"
              canDrag={false}
              onSlot={() => undefined}
              onSelect={() => undefined}
              onMove={() => undefined}
              onDayOpen={(date) => { setAnchor(date); setView("day"); }}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

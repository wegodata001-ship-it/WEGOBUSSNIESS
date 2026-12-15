"use client";

import { TaskTimeCell } from "@/components/tasks/task-time";
import { TaskWhenSection } from "@/components/tasks/task-when-section";
import { ProjectTasksPanel } from "@/components/projects/project-tasks-panel";
import { taskTableDateLabel } from "@/lib/tasks/task-schedule";
import type { Task } from "@/types/task";

/** "זמן" of tasks without Firebase: table cells, the edit window, "ימים" and the project list. Nothing is saved here. */
const TODAY = "2026-12-15";

function mock(partial: Partial<Task>): Task {
  return {
    id: "t",
    businessId: "harness",
    title: "משימה",
    status: "TODO",
    assigneeId: null,
    collaboratorIds: [],
    assigneeEmployeeIds: [],
    projectId: null,
    scheduledDate: null,
    startDate: null,
    dueDate: null,
    startTime: null,
    endTime: null,
    createdByUserId: "u",
    ...partial,
  } as Task;
}

const SIDUR = mock({
  id: "t-sidur",
  title: "סידור יומי",
  repeat: { kind: "DAILY", weekdays: [], dates: [], until: null },
  scheduledDate: "2026-12-01",
  startTime: "08:00",
  endTime: "15:30",
  occurrenceDone: { "2026-12-14": { at: "", byUserId: "u" } },
  occurrenceTimes: { [TODAY]: { startTime: "09:00", endTime: "13:00", at: "", byUserId: "u" } },
});
const ONCE = mock({ id: "t-once", title: "פגישת לקוח", scheduledDate: "2026-12-20", startTime: "11:00", endTime: "12:30" });
const START_ONLY = mock({ id: "t-start", title: "שיחה", scheduledDate: "2026-12-16", startTime: "08:00" });
const NO_TIME = mock({ id: "t-none", title: "בלי שעות", scheduledDate: "2026-12-17" });
const ROWS = [SIDUR, ONCE, START_ONLY, NO_TIME];

export function TaskTimeHarnessClient() {
  return (
    <main className="min-h-screen space-y-4 bg-[var(--bg,#F8FAFC)] p-3 md:p-8" data-testid="task-time-harness">
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start">משימה</th>
              <th className="px-3 py-2 text-start">תאריך</th>
              <th className="px-3 py-2 text-start">זמן</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((task) => (
              <tr key={task.id} className="border-t border-slate-100" data-testid={`row-${task.id}`}>
                <td className="px-3 py-2">{task.title}</td>
                <td className="px-3 py-2 whitespace-nowrap"><bdi dir="ltr" className="tabular-nums">{taskTableDateLabel(task, TODAY)}</bdi></td>
                <td className="px-3 py-2">
                  <TaskTimeCell task={task} day={TODAY} today={TODAY} businessId="harness" canEdit={task.id !== "t-none"} onSaved={() => undefined} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="max-w-md rounded-2xl bg-white p-3">
        <TaskWhenSection task={SIDUR} today={TODAY} businessId="harness" canEditTimes onSaved={() => undefined} />
      </div>
      <ProjectTasksPanel tasks={ROWS} minutesByTask={{}} nameOf={() => "סיהאם"} today={TODAY} />
    </main>
  );
}

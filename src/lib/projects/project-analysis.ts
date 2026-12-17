/**
 * Project and client analysis ("בינה עסקית") — pure functions over tasks, work-log rows and
 * system updates. The server feeds them (read only); tests call them directly.
 */
import { entryProjectId, monthOf, type HoursEntry } from "@/lib/work-log/project-hours";
import { entryMinutes } from "@/lib/work-log/rules";

export type AnalysisTask = {
  id: string;
  title: string;
  description: string;
  taskType: string;
  status: string;
  dueDate: string | null;
  completedDate: string | null;
  completedAt: Date | null;
  estimatedHours: number | null;
  actualHours: number | null;
  assigneeId: string | null;
  projectId: string | null;
  clientId?: string | null;
  createdAt: Date | null;
};

/** A work-log day: the rows the totals need (clientId for rows logged on a client). */
export type HoursLog = { employeeId: string; date: string; entries: Array<HoursEntry & { clientId?: string | null }> };

export type AnalysisFix = { id: string; date: string; description: string; minutes: number | null; doerEmployeeId: string | null };
export type AnalysisRelease = { id: string; date: string; name: string; notes: string };

export type TaskCounts = { total: number; done: number; open: number; overdue: number; completionRate: number };

export type TimelineItem = {
  date: string;
  kind: "TASK_DONE" | "FIX" | "RELEASE";
  title: string;
  detail: string;
  refId: string;
};

export type TaskTime = {
  taskId: string;
  title: string;
  minutes: number;
  estimatedMinutes: number | null;
  over: boolean;
  employeeIds: string[];
};

export type ProjectAnalysis = {
  tasks: TaskCounts;
  totalMinutes: number;
  monthMinutes: number;
  /** null when the viewer may not see other people's hours. */
  byEmployee: Array<{ employeeId: string; minutes: number; monthMinutes: number }> | null;
  byTaskType: Array<{ taskType: string; minutes: number; count: number }>;
  byMonth: Array<{ month: string; minutes: number }>;
  doneByType: Array<{ taskType: string; count: number; minutes: number }>;
  recentDone: Array<{ taskId: string; title: string; date: string; snippet: string; taskType: string }>;
  openTasks: Array<{ taskId: string; title: string; dueDate: string | null; overdue: boolean; assigneeId: string | null }>;
  timeline: TimelineItem[];
  lastUpdate: { date: string; kind: "FIX" | "RELEASE"; title: string } | null;
  taskTimes: TaskTime[];
  overEstimate: number;
};

export const SNIPPET_LENGTH = 140;
const DONE = new Set(["DONE", "COMPLETED"]);
const CLOSED = new Set(["DONE", "COMPLETED", "CANCELLED", "REJECTED"]);

export function isDone(task: Pick<AnalysisTask, "status">) {
  return DONE.has(task.status);
}

/** A short piece of a description (one line, cut on a word, "…" when cut). */
export function snippet(text: string, max = SNIPPET_LENGTH) {
  const flat = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}

function isoDay(date: Date | null) {
  return date ? date.toISOString().slice(0, 10) : "";
}

export function doneDate(task: Pick<AnalysisTask, "completedDate" | "completedAt">) {
  return task.completedDate || isoDay(task.completedAt);
}

export function taskCounts(tasks: AnalysisTask[], today: string): TaskCounts {
  const live = tasks.filter((task) => task.status !== "CANCELLED" && task.status !== "REJECTED");
  const done = live.filter(isDone).length;
  const open = live.length - done;
  const overdue = live.filter((task) => !CLOSED.has(task.status) && task.dueDate && task.dueDate < today).length;
  return { total: live.length, done, open, overdue, completionRate: live.length ? Math.round((done / live.length) * 100) : 0 };
}

/** Last `count` months as "YYYY-MM", oldest first, ending with `month`. */
export function lastMonths(month: string, count = 12) {
  const [year, mon] = month.split("-").map(Number);
  const months: string[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const total = year! * 12 + (mon! - 1) - index;
    months.push(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`);
  }
  return months;
}

/**
 * Minutes per task from the work log; a task with no log rows counts its actual hours (as
 * typed on the task). Per employee comes from the log only.
 */
function taskMinutes(input: { logs: HoursLog[]; tasks: AnalysisTask[]; belongs: (entry: HoursLog["entries"][number]) => boolean }) {
  const byTask = new Map<string, number>();
  const byTaskEmployees = new Map<string, Set<string>>();
  const byEmployee = new Map<string, { minutes: number; months: Map<string, number> }>();
  const byMonth = new Map<string, number>();
  let logMinutes = 0;
  for (const log of input.logs) {
    for (const entry of log.entries) {
      if (!input.belongs(entry)) continue;
      const minutes = entryMinutes(entry);
      if (minutes <= 0) continue;
      logMinutes += minutes;
      const month = monthOf(log.date);
      byMonth.set(month, (byMonth.get(month) ?? 0) + minutes);
      const employee = byEmployee.get(log.employeeId) ?? { minutes: 0, months: new Map<string, number>() };
      employee.minutes += minutes;
      employee.months.set(month, (employee.months.get(month) ?? 0) + minutes);
      byEmployee.set(log.employeeId, employee);
      if (entry.taskId) {
        byTask.set(entry.taskId, (byTask.get(entry.taskId) ?? 0) + minutes);
        const set = byTaskEmployees.get(entry.taskId) ?? new Set<string>();
        set.add(log.employeeId);
        byTaskEmployees.set(entry.taskId, set);
      }
    }
  }
  let taskOnlyMinutes = 0;
  for (const task of input.tasks) {
    if (byTask.has(task.id) || !task.actualHours || task.actualHours <= 0) continue;
    const minutes = Math.round(task.actualHours * 60);
    byTask.set(task.id, minutes);
    taskOnlyMinutes += minutes;
    if (task.assigneeId) byTaskEmployees.set(task.id, new Set([task.assigneeId]));
  }
  return { byTask, byTaskEmployees, byEmployee, byMonth, totalMinutes: logMinutes + taskOnlyMinutes };
}

export function buildProjectAnalysis(input: {
  projectId: string;
  tasks: AnalysisTask[];
  logs: HoursLog[];
  taskProject: ReadonlyMap<string, string>;
  fixes: AnalysisFix[];
  releases: AnalysisRelease[];
  today: string;
  month: string;
  showEmployees: boolean;
}): ProjectAnalysis {
  const tasks = input.tasks.filter((task) => task.projectId === input.projectId);
  const minutes = taskMinutes({ logs: input.logs, tasks, belongs: (entry) => entryProjectId(entry, input.taskProject) === input.projectId });
  const typeOf = (task: AnalysisTask) => task.taskType || "";

  const byType = new Map<string, { minutes: number; count: number }>();
  const doneByType = new Map<string, { minutes: number; count: number }>();
  for (const task of tasks) {
    const value = minutes.byTask.get(task.id) ?? 0;
    const row = byType.get(typeOf(task)) ?? { minutes: 0, count: 0 };
    row.minutes += value;
    row.count += 1;
    byType.set(typeOf(task), row);
    if (isDone(task)) {
      const done = doneByType.get(typeOf(task)) ?? { minutes: 0, count: 0 };
      done.minutes += value;
      done.count += 1;
      doneByType.set(typeOf(task), done);
    }
  }

  const done = tasks.filter(isDone).sort((left, right) => doneDate(right).localeCompare(doneDate(left)));
  const timeline: TimelineItem[] = [
    ...done.filter((task) => doneDate(task)).map((task) => ({ date: doneDate(task), kind: "TASK_DONE" as const, title: task.title, detail: snippet(task.description), refId: task.id })),
    ...input.fixes.filter((fix) => fix.date).map((fix) => ({ date: fix.date, kind: "FIX" as const, title: snippet(fix.description, 120), detail: "", refId: fix.id })),
    ...input.releases.filter((release) => release.date).map((release) => ({ date: release.date, kind: "RELEASE" as const, title: release.name, detail: snippet(release.notes), refId: release.id })),
  ].sort((left, right) => right.date.localeCompare(left.date) || left.kind.localeCompare(right.kind));

  const updates = timeline.filter((item) => item.kind !== "TASK_DONE");
  const taskTimes: TaskTime[] = tasks
    .map((task) => {
      const value = minutes.byTask.get(task.id) ?? 0;
      const estimated = task.estimatedHours && task.estimatedHours > 0 ? Math.round(task.estimatedHours * 60) : null;
      return {
        taskId: task.id,
        title: task.title,
        minutes: value,
        estimatedMinutes: estimated,
        over: estimated !== null && value > estimated,
        employeeIds: [...(minutes.byTaskEmployees.get(task.id) ?? [])],
      };
    })
    .filter((row) => row.minutes > 0 || row.estimatedMinutes !== null)
    .sort((left, right) => right.minutes - left.minutes);

  return {
    tasks: taskCounts(tasks, input.today),
    totalMinutes: minutes.totalMinutes,
    monthMinutes: minutes.byMonth.get(input.month) ?? 0,
    byEmployee: input.showEmployees
      ? [...minutes.byEmployee.entries()]
        .map(([employeeId, value]) => ({ employeeId, minutes: value.minutes, monthMinutes: value.months.get(input.month) ?? 0 }))
        .sort((left, right) => right.minutes - left.minutes)
      : null,
    byTaskType: [...byType.entries()].map(([taskType, value]) => ({ taskType, ...value })).sort((left, right) => right.minutes - left.minutes || right.count - left.count),
    byMonth: lastMonths(input.month).map((month) => ({ month, minutes: minutes.byMonth.get(month) ?? 0 })),
    doneByType: [...doneByType.entries()].map(([taskType, value]) => ({ taskType, ...value })).sort((left, right) => right.count - left.count),
    recentDone: done.slice(0, 5).map((task) => ({ taskId: task.id, title: task.title, date: doneDate(task), snippet: snippet(task.description), taskType: typeOf(task) })),
    openTasks: tasks
      .filter((task) => !CLOSED.has(task.status))
      .map((task) => ({ taskId: task.id, title: task.title, dueDate: task.dueDate, overdue: Boolean(task.dueDate && task.dueDate < input.today), assigneeId: task.assigneeId }))
      .sort((left, right) => Number(right.overdue) - Number(left.overdue) || (left.dueDate ?? "9999").localeCompare(right.dueDate ?? "9999")),
    timeline: timeline.slice(0, 60),
    lastUpdate: updates[0] ? { date: updates[0].date, kind: updates[0].kind as "FIX" | "RELEASE", title: updates[0].title } : null,
    taskTimes,
    overEstimate: taskTimes.filter((row) => row.over).length,
  };
}

// ---------------------------------------------------------------- client

export type ClientProjectRow = { id: string; name: string; status: string; needsManagerReview: boolean; tasks: TaskCounts; minutes: number };

export type ClientAnalysis = {
  projects: ClientProjectRow[];
  tasks: TaskCounts;
  totalMinutes: number;
  hoursByMonth: Array<{ month: string; minutes: number }>;
  recent: Array<{ date: string; kind: "TASK_DONE" | "TASK_NEW" | "PROJECT_NEW" | "DOCUMENT"; title: string; refId: string }>;
};

export function buildClientAnalysis(input: {
  clientId: string;
  projects: Array<{ id: string; name: string; status: string; needsManagerReview?: boolean; createdAt: Date | null }>;
  tasks: AnalysisTask[];
  logs: HoursLog[];
  taskProject: ReadonlyMap<string, string>;
  documents: Array<{ id: string; name: string; createdAt: Date | null }>;
  today: string;
  month: string;
}): ClientAnalysis {
  const projectIds = new Set(input.projects.map((project) => project.id));
  const tasks = input.tasks.filter((task) => (task.projectId && projectIds.has(task.projectId)) || task.clientId === input.clientId);
  const perProject = new Map<string, number>();
  const minutes = taskMinutes({
    logs: input.logs,
    tasks,
    belongs: (entry) => {
      const projectId = entryProjectId(entry, input.taskProject);
      const mine = (projectId && projectIds.has(projectId)) || entry.clientId === input.clientId;
      if (mine && projectId && projectIds.has(projectId)) perProject.set(projectId, (perProject.get(projectId) ?? 0) + entryMinutes(entry));
      return Boolean(mine);
    },
  });
  // Task-only hours (no log rows) also count for their project.
  for (const task of tasks) {
    if (!task.projectId || !projectIds.has(task.projectId)) continue;
    const logged = input.logs.some((log) => log.entries.some((entry) => entry.taskId === task.id));
    if (!logged && task.actualHours && task.actualHours > 0) perProject.set(task.projectId, (perProject.get(task.projectId) ?? 0) + Math.round(task.actualHours * 60));
  }

  const recent: ClientAnalysis["recent"] = [
    ...tasks.filter(isDone).filter((task) => doneDate(task)).map((task) => ({ date: doneDate(task), kind: "TASK_DONE" as const, title: task.title, refId: task.id })),
    ...tasks.filter((task) => task.createdAt).map((task) => ({ date: isoDay(task.createdAt), kind: "TASK_NEW" as const, title: task.title, refId: task.id })),
    ...input.projects.filter((project) => project.createdAt).map((project) => ({ date: isoDay(project.createdAt), kind: "PROJECT_NEW" as const, title: project.name, refId: project.id })),
    ...input.documents.filter((doc) => doc.createdAt).map((doc) => ({ date: isoDay(doc.createdAt), kind: "DOCUMENT" as const, title: doc.name, refId: doc.id })),
  ].sort((left, right) => right.date.localeCompare(left.date)).slice(0, 12);

  return {
    projects: input.projects.map((project) => ({
      id: project.id,
      name: project.name,
      status: project.status,
      needsManagerReview: Boolean(project.needsManagerReview),
      tasks: taskCounts(tasks.filter((task) => task.projectId === project.id), input.today),
      minutes: perProject.get(project.id) ?? 0,
    })),
    tasks: taskCounts(tasks, input.today),
    totalMinutes: minutes.totalMinutes,
    hoursByMonth: lastMonths(input.month).map((month) => ({ month, minutes: minutes.byMonth.get(month) ?? 0 })),
    recent,
  };
}

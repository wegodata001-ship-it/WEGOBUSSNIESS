"use client";

import Link from "next/link";
import { useUndoDone } from "@/components/tasks/undo-done";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Hourglass,
  ListTodo,
  LogIn,
  NotebookPen,
  Plus,
  Repeat,
  Sun,
} from "lucide-react";
import { EmployeeTaskSheet } from "@/components/employee/employee-task-sheet";
import { TaskTimeCell } from "@/components/tasks/task-time";
import { canEditTaskTimes, taskTimesForDay } from "@/lib/tasks/task-schedule";
import { TaskFormModal, draftFromTask, emptyTaskDraft, taskDraftPayload, type TaskDraft } from "@/components/admin/task-form-modal";
import { PrimaryButton } from "@/components/admin/ui";
import { ClockInModal, type ClockInChoice } from "@/components/admin/clock-in-modal";
import { WORK_LOG_HREF, WorkLogShortcut } from "@/components/work-log/work-log-shortcut";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { hebrewCalendarDate } from "@/lib/dates/hebrew-date";
import { isDoneOn, isRepeating } from "@/lib/tasks/recurrence";
import { fetchOwnLog, type OwnLogState } from "@/lib/work-log/client";
import { attendanceGap, entryMinutes, gapLabel } from "@/lib/work-log/rules";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { changeBusinessTaskStatus, mutateBusiness, postAttendance, saveBusinessTask, saveTaskWork, taskMutationMessage } from "@/lib/admin/api";
import { employeeName, projectName, useBusinessCatalog } from "@/lib/admin/catalog";
import { labelOf } from "@/lib/admin/labels";
import { statusDefinitionName } from "@/lib/admin/task-status-label";
import { workStatusOptions } from "@/lib/admin/task-status-resolve";
import { employeeCanChangeWorkStatus } from "@/lib/admin/task-status-access";
import { isEmployeeOnTask } from "@/lib/admin/task-team";
import { isDoneTaskStatus, isOverdue, isTaskWorkDone, taskIsActive } from "@/lib/admin/time";
import { logicalStatusFromType } from "@/types/task-status";
import {
  dayLoad,
  monthDays,
  shortDay,
  weekDays,
  workDate,
  taskOnDate,
  taskForDate,
  type DayLoad,
} from "@/lib/admin/work-date";
import { shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { finishTask } from "@/lib/tasks/actions";
import type { Project } from "@/types/department";
import { isPendingApproval, type Task, type TaskWriteStatus } from "@/types/task";
import type { Meeting } from "@/types/meeting";
import { MyLeadActionsToday } from "@/components/crm/my-lead-actions";
import { confirmDelete } from "@/components/ui/confirm-delete";

const STORE_KEY = "wego.employeeWorkspace";
type Mode = "board" | "list";
type Range = "today" | "week" | "month";
type ListChip = "all" | "open" | "today" | "overdue" | "pending" | "doneToday" | "done";

/** Done today: finished today, or a repeating task whose today's occurrence is marked done. */
function isDoneToday(task: Task, today: string) {
  if (isRepeating(task.repeat)) return Boolean(task.occurrenceDone?.[today]);
  return isDoneTaskStatus(task.status) && (task.completedDate === today || workDate(task) === today);
}

function isMineTask(task: Task, employeeId: string | null, userId: string) {
  if (employeeId && isEmployeeOnTask(task, employeeId)) return true;
  return task.createdByUserId === userId;
}

function isMineMeeting(meeting: Meeting, employeeId: string | null, userId: string) {
  if (employeeId && (meeting.participantIds.includes(employeeId) || meeting.participantEmployeeIds.includes(employeeId))) return true;
  return meeting.createdByUserId === userId;
}

/** "יום ראשון, 13 בדצמבר 2026 · כ״ב בכסלו תשפ״ז" */
function headerDate(date: string, locale: string) {
  const [year, month, day] = date.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day, 12));
  const base = locale === "ar" ? "ar" : "he-IL";
  const gregorian = new Intl.DateTimeFormat(base, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(at);
  const hebrew = hebrewCalendarDate(date);
  return hebrew ? `${gregorian} · ${hebrew}` : gregorian;
}

function weekdayTitle(date: string, locale: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-IL" : "he-IL", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

/** "יום ב׳ 14.12" in Hebrew, "الاثنين 14.12" in Arabic. */
function dayLabel(date: string, locale: string, letters: string[]) {
  const [year, month, day] = date.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day, 12));
  const short = `${day}.${month}`;
  if (locale === "ar") {
    return `${new Intl.DateTimeFormat("ar", { weekday: "long", timeZone: "UTC" }).format(at)} ${short}`;
  }
  return `יום ${letters[at.getUTCDay()]}׳ ${short}`;
}

export function EmployeeWorkspace() {
  const { t, locale } = useI18n();
  const weekLetters = [t("cal.sun"), t("cal.mon"), t("cal.tue"), t("cal.wed"), t("cal.thu"), t("cal.fri"), t("cal.sat")];
  const { user, business, membership, permissions } = useBusinessContext();
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const today = todayInTimeZone(business?.timezone);
  const employeeId = membership?.employeeId ?? null;
  const [selectedDate, setSelectedDate] = useState(today);
  const [mode, setMode] = useState<Mode>("board");
  const [range, setRange] = useState<Range>("week");
  const [listChip, setListChip] = useState<ListChip>("all");
  const [query, setQuery] = useState("");
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [localTasks, setLocalTasks] = useState<Task[] | null>(null);
  const [todayLog, setTodayLog] = useState<{ state: OwnLogState; loadedAt: number } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  // "כניסה לעבודה" opens the clock-in window right here (workplace choice), no trip to the attendance page.
  const [clockInOpen, setClockInOpen] = useState(false);
  const [clockInBusy, setClockInBusy] = useState(false);
  const [clockInError, setClockInError] = useState<string | null>(null);
  const [logRefresh, setLogRefresh] = useState(0);
  const logAllowed = Boolean(membership?.employeeId)
    && (membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER" || permissions.includes("workHours.viewOwn"));
  const businessId = business?.id ?? null;

  // Today's attendance + work log: the same numbers the work log shows.
  useEffect(() => {
    if (!logAllowed || !businessId) return;
    let active = true;
    const load = () => fetchOwnLog(businessId, null).then((result) => {
      if (!active || !result.ok) return;
      setTodayLog({ state: result.state, loadedAt: Date.now() });
      setNowTick(Date.now());
    });
    void load();
    const tick = window.setInterval(() => setNowTick(Date.now()), 60_000);
    const refreshLog = window.setInterval(() => void load(), 5 * 60_000);
    return () => {
      active = false;
      window.clearInterval(tick);
      window.clearInterval(refreshLog);
    };
  }, [businessId, logAllowed, logRefresh]);

  async function clockIn(choice: ClockInChoice) {
    if (!businessId || clockInBusy) return;
    setClockInBusy(true);
    setClockInError(null);
    try {
      await postAttendance("clock-in", { businessId, ...choice });
      setClockInOpen(false);
      setLogRefresh((value) => value + 1);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      setClockInOpen(false);
      setClockInError(code === "ALREADY_OPEN" ? t("attendance.workingNow") : t("attendance.noEmployee"));
      setLogRefresh((value) => value + 1);
    } finally {
      setClockInBusy(false);
    }
  }

  // The log card follows the day picked in the week: a past day loads that day's log once.
  const [pickedLog, setPickedLog] = useState<{ date: string; state: OwnLogState | null } | null>(null);
  useEffect(() => {
    if (!logAllowed || !businessId || selectedDate >= today) return;
    let active = true;
    void fetchOwnLog(businessId, selectedDate).then((result) => {
      if (active) setPickedLog({ date: selectedDate, state: result.ok ? result.state : null });
    });
    return () => {
      active = false;
    };
  }, [businessId, logAllowed, selectedDate, today]);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORE_KEY) || "null") as { mode?: Mode; range?: Range } | null;
      if (saved?.mode === "board" || saved?.mode === "list") setMode(saved.mode);
      if (saved?.range === "today" || saved?.range === "week" || saved?.range === "month") setRange(saved.range);
    } catch {
      /* keep defaults */
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(STORE_KEY, JSON.stringify({ mode, range }));
  }, [mode, range]);

  useEffect(() => {
    setLocalTasks(null);
  }, [data.tasks]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const timer = window.setInterval(() => reload({ silent: true }), 15000);
    const onFocus = () => reload({ silent: true });
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload]);

  const canLeads = permissions.includes("leads.view") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canCreateTask = permissions.includes("tasks.create") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canCreateMeeting = permissions.includes("meetings.create") || permissions.includes("meetings.manage") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canEditTeam = permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canDeleteAny = permissions.includes("tasks.delete") || membership?.role === "BUSINESS_OWNER";
  const canWork = Boolean(employeeId) || canEditTeam;

  function canEditOwnTask(task: Task) {
    return canCreateTask && task.createdByUserId === user.id;
  }

  /** "עריכת שעות" from a card: managers/owners, whoever created the task, its doers/participants. */
  function canEditTimes(task: Task) {
    return canEditTaskTimes({ uid: user.id, employeeId, canManage: canEditTeam }, task);
  }

  function canDeleteOwnTask(task: Task) {
    return canDeleteAny || (canCreateTask && task.createdByUserId === user.id);
  }
  const tasks = localTasks ?? data.tasks;
  const mine = useMemo(
    () => tasks.filter((task) => isMineTask(task, employeeId, user.id)),
    [employeeId, tasks, user.id],
  );
  const meetings = useMemo(
    () => data.meetings.filter((item) => isMineMeeting(item, employeeId, user.id) && item.status !== "CANCELLED"),
    [data.meetings, employeeId, user.id],
  );

  const overdue = mine.filter((task) => isOverdue(task, today));
  const kpiValues = {
    open: mine.filter(taskIsActive).length,
    overdue: overdue.length,
    today: mine.filter((task) => taskOnDate(task, today) && taskIsActive(taskForDate(task, today))).length,
    pending: mine.filter((task) => isPendingApproval(task.status)).length,
    doneToday: mine.filter((task) => isDoneToday(task, today)).length,
  };

  const attendanceMinutes = todayLog
    ? todayLog.state.attendance.minutes + (todayLog.state.attendance.open ? Math.max(0, Math.round((nowTick - todayLog.loadedAt) / 60_000)) : 0)
    : 0;
  const reportedMinutes = (todayLog?.state.log?.entries ?? []).reduce((sum, entry) => sum + entryMinutes(entry), 0);

  // The log card shows the selected day: live numbers for today, saved numbers for a past day, nothing for the future.
  const logIsToday = selectedDate === today;
  const showLogCard = logAllowed && selectedDate <= today;
  const pastLog = !logIsToday && pickedLog?.date === selectedDate ? pickedLog : null;
  const logLoading = logIsToday ? !todayLog : !pastLog;
  const logFailed = Boolean(pastLog && !pastLog.state);
  const cardAttendance = logIsToday ? attendanceMinutes : pastLog?.state?.attendance.minutes ?? 0;
  const cardReported = logIsToday
    ? reportedMinutes
    : (pastLog?.state?.log?.entries ?? []).reduce((sum, entry) => sum + entryMinutes(entry), 0);
  // First day with any session or log. Unknown (undefined) until today's log loads; null = no records yet.
  const firstDay = todayLog ? todayLog.state.firstActivityDate ?? null : undefined;
  const isBeforeStart = (date: string) => date < today && firstDay !== undefined && (firstDay === null || date < firstDay);
  const notAtWork = !logIsToday && Boolean(pastLog?.state) && !cardAttendance && !cardReported;
  const logView: "loading" | "failed" | "beforeStart" | "empty" | "stats" = isBeforeStart(selectedDate)
    ? "beforeStart"
    : logLoading || (!logIsToday && firstDay === undefined)
      ? "loading"
      : logFailed
        ? "failed"
        : notAtWork
          ? "empty"
          : "stats";
  const logGap = attendanceGap(cardReported, cardAttendance);
  const logProgress = cardAttendance ? Math.min(100, Math.round((cardReported / cardAttendance) * 100)) : cardReported ? 100 : 0;
  const logCardTitle = logIsToday ? t("dash.logCardToday") : t("dash.logCardDay", { day: dayLabel(selectedDate, locale, weekLetters) });

  function dayCount(date: string) {
    return mine.filter((task) => taskOnDate(task, date)).length + meetings.filter((item) => item.date === date).length;
  }

  const days = range === "month" ? monthDays(selectedDate).days : range === "today" ? [selectedDate] : weekDays(selectedDate);
  const week = weekDays(selectedDate);
  const monthMeta = monthDays(selectedDate);

  const dayTasks = mine.filter((task) => taskOnDate(task, selectedDate)).map((task) => taskForDate(task, selectedDate));
  const dayMeetings = meetings.filter((item) => item.date === selectedDate);
  const timed = [
    ...dayMeetings.map((item) => ({ kind: "meeting" as const, time: item.startTime || "", item })),
    ...dayTasks.filter((task) => task.startTime).map((task) => ({ kind: "task" as const, time: task.startTime || "", item: task })),
  ].sort((left, right) => left.time.localeCompare(right.time));
  const untimed = dayTasks.filter((task) => !task.startTime);

  const listRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mine.filter((task) => {
      if (listChip === "today" && !taskOnDate(task, today)) return false;
      if (listChip === "open" && !taskIsActive(task)) return false;
      if (listChip === "pending" && !isPendingApproval(task.status)) return false;
      if (listChip === "doneToday" && !isDoneToday(task, today)) return false;
      if (listChip === "overdue" && !isOverdue(task, today, data.taskStatuses)) return false;
      if (listChip === "done" && !isTaskWorkDone(task, data.taskStatuses)) return false;
      if (!q) return true;
      return [task.title, projectName(data.projects, task.projectId), employeeName(data.employees, task.assigneeId)].join(" ").toLowerCase().includes(q);
    });
  }, [data.employees, data.projects, data.taskStatuses, listChip, mine, query, today]);

  function patchLocal(id: string, patch: Partial<Task>) {
    setLocalTasks((current) => (current ?? data.tasks).map((task) => (task.id === id ? { ...task, ...patch } : task)));
  }

  async function refresh() {
    await reload({ silent: true });
  }

  // "סומן כבוצע היום" + "ביטול" for 10 seconds after marking a task done here.
  const undoDone = useUndoDone(business?.id, async () => {
    setLocalTasks(null);
    await reload({ silent: true });
  });

  async function saveTask(next: TaskDraft) {
    if (!business?.id || !next.title.trim()) return { ok: false as const };
    setBusy(true);
    setFormError(null);
    setDraft(next);
    const result = await saveBusinessTask({ businessId: business.id, id: next.id, data: taskDraftPayload(next) });
    setBusy(false);
    if (!result.ok) {
      setFormError(taskMutationMessage(result.error, t));
      return { ok: false as const };
    }
    if (!next.id && result.id) {
      setDraft((prev) => (prev ? { ...prev, id: result.id } : prev));
    }
    return { ok: true as const, id: result.id };
  }

  async function deleteOwnTask(task: Task) {
    if (!business?.id || !canDeleteOwnTask(task)) return;
    if (!(await confirmDelete(task.title, { message: t("confirmDelete.taskBody", { name: task.title }) }))) return;
    setBusy(true);
    setSheetError(null);
    try {
      await mutateBusiness({ businessId: business.id, action: "deleteTask", id: task.id });
      setOpenTask(null);
      setLocalTasks((current) => (current ?? data.tasks).filter((item) => item.id !== task.id));
      setToast(t("tasks.deleted"));
      await refresh();
    } catch (error) {
      setSheetError(taskMutationMessage(error instanceof Error ? error.message : "NETWORK", t));
    } finally {
      setBusy(false);
    }
  }

  async function complete(task: Task) {
    if (!business?.id) return;
    const wasDone = isRepeating(task.repeat) ? isDoneOn(task.occurrenceDone, today) : isDoneTaskStatus(task.status);
    if (isRepeating(task.repeat)) {
      patchLocal(task.id, { occurrenceDone: { ...(task.occurrenceDone ?? {}), [today]: { at: new Date().toISOString(), byUserId: user.id } } });
    } else {
      patchLocal(task.id, { status: "COMPLETED" });
    }
    try {
      await finishTask(business.id, task.id);
      await refresh();
      if (!wasDone) undoDone.show(task.id);
    } catch {
      setLocalTasks(null);
      setToast(t("tasks.network"));
    }
  }

  async function changeStatus(task: Task, status: TaskWriteStatus) {
    if (!business?.id) return;
    if (status === "DONE") {
      await complete(task);
      return;
    }
    patchLocal(task.id, { status });
    const result = await changeBusinessTaskStatus({ businessId: business.id, id: task.id, status });
    if (!result.ok) {
      setLocalTasks(null);
      setSheetError(taskMutationMessage(result.error, t));
      return;
    }
    await refresh();
  }

  async function changeWork(task: Task, data: { scheduledDate?: string | null; startTime?: string | null; description?: string }) {
    if (!business?.id) return;
    patchLocal(task.id, {
      scheduledDate: data.scheduledDate === undefined ? task.scheduledDate : data.scheduledDate,
      startTime: data.startTime === undefined ? task.startTime : data.startTime,
      description: data.description === undefined ? task.description : data.description,
    });
    const result = await saveTaskWork({ businessId: business.id, id: task.id, data });
    if (!result.ok) {
      setLocalTasks(null);
      setSheetError(taskMutationMessage(result.error, t));
      setToast(t("tasks.network"));
      return;
    }
    await refresh();
  }

  async function moveTask(taskId: string, date: string) {
    const task = mine.find((item) => item.id === taskId);
    if (!task) return;
    await changeWork(task, { scheduledDate: date });
    setSelectedDate(date);
    setDragId(null);
  }

  function jump(offset: number) {
    if (range === "today") setSelectedDate(shiftDateOnly(selectedDate, offset));
    else if (range === "week") setSelectedDate(shiftDateOnly(selectedDate, offset * 7));
    else setSelectedDate(shiftDateOnly(selectedDate, offset * 30));
  }

  function goToday() {
    setSelectedDate(today);
  }

  if (loading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-10 rounded-2xl bg-white" />
        <div className="h-12 rounded-2xl bg-white" />
        <div className="h-80 rounded-2xl bg-white" />
      </div>
    );
  }

  const statusLine = (() => {
    if (!todayLog) return null;
    const attendance = todayLog.state.attendance;
    if (attendance.open && attendance.firstStart) {
      return { text: t("dash.statusWorking", { time: attendance.firstStart, hours: formatHoursMinutes(attendanceMinutes) }), live: true };
    }
    if (attendance.firstStart) {
      return { text: t("dash.statusDone", { from: attendance.firstStart, to: attendance.lastEnd ?? "", hours: formatHoursMinutes(attendanceMinutes) }), live: false };
    }
    return null;
  })();

  const tiles: Array<{ id: ListChip; label: string; value: number; icon: typeof ListTodo; tone: TileTone }> = [
    { id: "open", label: t("work.kpiOpen"), value: kpiValues.open, icon: ListTodo, tone: "navy" },
    { id: "overdue", label: t("work.kpiOverdue"), value: kpiValues.overdue, icon: AlertTriangle, tone: "terracotta" },
    { id: "today", label: t("work.kpiToday"), value: kpiValues.today, icon: Sun, tone: "amber" },
    { id: "pending", label: t("work.kpiPending"), value: kpiValues.pending, icon: Hourglass, tone: "slate" },
    { id: "doneToday", label: t("work.kpiDoneToday"), value: kpiValues.doneToday, icon: CheckCircle2, tone: "sage" },
  ];

  function openList(chip: ListChip) {
    setListChip(chip);
    setMode("list");
  }

  return (
    <div className="flex flex-col gap-5" data-testid="employee-workspace">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold leading-tight text-slate-900">{t("work.hello", { name: user.displayName || user.email })}</h1>
          <p className="mt-1 text-sm text-slate-500">{headerDate(today, locale)}</p>
          {logAllowed && todayLog ? (
            statusLine ? (
              <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[rgb(var(--brand-primary-rgb)/0.08)] px-3 py-1 text-sm font-medium text-slate-800" data-testid="dash-status">
                <span className="relative flex h-2.5 w-2.5">
                  {statusLine.live ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--brand-secondary)] opacity-50" /> : null}
                  <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${statusLine.live ? "bg-[var(--brand-secondary)]" : "bg-slate-400"}`} />
                </span>
                <span className="tabular-nums">{statusLine.text}</span>
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="dash-status">
                <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
                  <Clock3 className="h-4 w-4" /> {t("dash.statusNotIn")}
                </span>
                <button
                  type="button"
                  onClick={() => { setClockInError(null); setClockInOpen(true); }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white hover:brightness-105"
                  data-testid="dash-clock-in"
                >
                  <LogIn className="h-3.5 w-3.5" /> {t("attendance.clockIn")}
                </button>
                {clockInError ? <span className="text-xs text-red-600" role="alert">{clockInError}</span> : null}
              </div>
            )
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          {canCreateTask ? (
            <PrimaryButton onClick={() => setDraft(emptyTaskDraft(selectedDate))}>
              <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> {t("work.newTask")}</span>
            </PrimaryButton>
          ) : null}
          <WorkLogShortcut />
          {canCreateMeeting ? (
            <Link href="/meetings?new=1" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {t("quick.meeting")}
            </Link>
          ) : null}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="dash-kpis">
        {tiles.map((tile, index) => (
          <KpiTile
            key={tile.id}
            label={tile.label}
            value={tile.value}
            icon={tile.icon}
            tone={tile.tone}
            active={mode === "list" && listChip === tile.id}
            wide={index === tiles.length - 1}
            onClick={() => openList(tile.id)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
          <button type="button" onClick={() => setMode("board")} className={`h-8 rounded-lg px-3 text-sm font-medium ${mode === "board" ? "bg-[var(--brand-primary)] text-white" : "text-slate-600"}`}>{t("work.board")}</button>
          <button type="button" onClick={() => setMode("list")} className={`h-8 rounded-lg px-3 text-sm font-medium ${mode === "list" ? "bg-[var(--brand-primary)] text-white" : "text-slate-600"}`}>{t("work.list")}</button>
        </div>
        {mode === "board" ? (
          <div className="flex gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
            {(["today", "week", "month"] as Range[]).map((item) => (
              <button key={item} type="button" onClick={() => setRange(item)} className={`h-8 rounded-lg px-3 text-sm font-medium ${range === item ? "bg-slate-900 text-white" : "text-slate-600"}`}>
                {item === "today" ? t("common.today") : item === "week" ? t("common.week") : t("common.month")}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {canLeads && businessId ? <MyLeadActionsToday businessId={businessId} myEmployeeId={employeeId} /> : null}

      {mode === "board" ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <DashCard
            className={showLogCard ? "" : "xl:col-span-2"}
            title={range === "month" ? t("work.myMonth") : range === "today" ? t("work.myDay") : t("work.myWeek")}
            subtitle={range === "month" ? `${shortDay(monthMeta.first)} - ${shortDay(monthMeta.last)}` : range === "today" ? shortDay(selectedDate) : `${shortDay(week[0])} - ${shortDay(week[6])}`}
            action={
              <div className="flex items-center gap-1">
                <button type="button" aria-label={t("dash.prev")} onClick={() => jump(-1)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50"><ChevronRight className="h-4 w-4" /></button>
                <button type="button" onClick={goToday} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium hover:bg-slate-50">{t("common.today")}</button>
                <button type="button" aria-label={t("dash.next")} onClick={() => jump(1)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></button>
              </div>
            }
          >
            {range === "month" ? (
              <div className="grid grid-cols-7 gap-1">
                {weekLetters.map((letter) => <p key={letter} className="text-center text-[11px] text-slate-400">{letter}</p>)}
                {days.map((date) => (
                  <DayCell
                    key={date}
                    date={date}
                    today={today}
                    selected={selectedDate}
                    muted={date < monthMeta.first || date > monthMeta.last}
                    load={isBeforeStart(date) && dayLoad(date, today, mine, meetings) === "overdue" ? "some" : dayLoad(date, today, mine, meetings)}
                    count={dayCount(date)}
                    onSelect={setSelectedDate}
                    onDrop={moveTask}
                    dragId={dragId}
                  />
                ))}
              </div>
            ) : (
              <div className={`grid h-full gap-1.5 ${range === "today" ? "grid-cols-1" : "grid-cols-7"}`}>
                {(range === "today" ? [selectedDate] : week).map((date, index) => (
                  <DayCell
                    key={date}
                    date={date}
                    today={today}
                    selected={selectedDate}
                    letter={weekLetters[index] ?? weekLetters[new Date(`${date}T12:00:00Z`).getUTCDay()]}
                    load={isBeforeStart(date) && dayLoad(date, today, mine, meetings) === "overdue" ? "some" : dayLoad(date, today, mine, meetings)}
                    count={dayCount(date)}
                    onSelect={setSelectedDate}
                    onDrop={moveTask}
                    dragId={dragId}
                    tall
                  />
                ))}
              </div>
            )}
          </DashCard>

          {showLogCard ? (
            <DashCard
              title={logCardTitle}
              bodyClassName="flex flex-col justify-between gap-4"
            >
              {logView === "loading" ? (
                <div className="flex flex-1 flex-col justify-between gap-4" data-testid="dash-log-skeleton" aria-busy="true" aria-label={t("common.loading")}>
                  <div className="grid grid-cols-3 gap-3">
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 px-2 py-3">
                        <span className="h-6 w-12 animate-pulse rounded-md bg-[rgb(229_169_60/0.14)]" />
                        <span className="h-3 w-14 animate-pulse rounded bg-slate-100" />
                      </div>
                    ))}
                  </div>
                  <span className="h-2.5 w-full animate-pulse rounded-full bg-slate-100" />
                  <span className="h-3 w-32 animate-pulse rounded bg-slate-100" />
                </div>
              ) : logView === "stats" ? (
                <>
                  <div data-testid="dash-log-card">
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <LogStat label={t("dash.logReported")} value={formatHoursMinutes(cardReported)} tone="text-slate-900" />
                      <LogStat label={t("dash.logAtWork")} value={formatHoursMinutes(cardAttendance)} tone="text-slate-900" />
                      <LogStat
                        label={logGap.gap < 0 ? t("workLog.card.overReported") : logIsToday ? t("dash.logMissing") : t("dash.logNotReported")}
                        value={logGap.gap < 0 ? gapLabel(logGap.gap) : formatHoursMinutes(Math.max(0, logGap.gap))}
                        tone={logGap.flagged ? "text-[var(--brand-primary)]" : "text-[var(--brand-secondary)]"}
                      />
                    </div>
                    <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={logProgress}>
                      <div className="h-full rounded-full bg-[linear-gradient(90deg,#e5a93c,var(--brand-primary))] transition-all" style={{ width: `${logProgress}%` }} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">{t("dash.logProgress", { percent: String(logProgress) })}</p>
                    <Link
                      href={logIsToday ? WORK_LOG_HREF : `${WORK_LOG_HREF}&date=${selectedDate}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white hover:brightness-105"
                      data-testid="dash-log-link"
                    >
                      <NotebookPen className="h-4 w-4" /> {logIsToday ? t("dash.toLog") : t("dash.completeLog")}
                    </Link>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center" data-testid="dash-log-card">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                    <CalendarDays className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-medium text-slate-600">
                    {logView === "beforeStart" ? t("dash.beforeStart") : logView === "failed" ? t("common.failed") : t("dash.notAtWork")}
                  </p>
                </div>
              )}
            </DashCard>
          ) : null}

          <DayDetails
            key={selectedDate}
            className="xl:col-span-2"
            date={selectedDate}
            locale={locale}
            today={today}
            timed={timed}
            untimed={untimed}
            projects={data.projects}
            onOpenTask={setOpenTask}
            onDragStart={setDragId}
            canDrag={canWork}
            canFinish={(task) => canWork && !isPendingApproval(task.status) && employeeCanChangeWorkStatus(task, user.id, employeeId)}
            onFinish={(task) => void complete(task)}
            onNewTask={canCreateTask ? () => setDraft(emptyTaskDraft(selectedDate)) : null}
            showLogLink={logAllowed}
            businessId={businessId}
            canEditTimes={canEditTimes}
            onTimesSaved={() => void refresh()}
          />
        </div>
      ) : (
        <PersonalList
          rows={listRows}
          projects={data.projects}
          today={today}
          query={query}
          chip={listChip}
          onQuery={setQuery}
          onChip={setListChip}
          onOpen={setOpenTask}
          onFinish={(task) => void complete(task)}
          onStatus={(task, status) => void changeStatus(task, status)}
          businessId={businessId}
          canEditTimes={canEditTimes}
          onTimesSaved={() => void refresh()}
          statuses={data.taskStatuses}
          canChangeStatus={(task) => (
            canWork
            && !isPendingApproval(task.status)
            && employeeCanChangeWorkStatus(task, user.id, employeeId)
          )}
        />
      )}

      {openTask ? (
        <EmployeeTaskSheet
          task={mine.find((item) => item.id === openTask.id) ?? openTask}
          employees={data.employees}
          projects={data.projects}
          canWork={canWork && isMineTask(openTask, employeeId, user.id)}
          canEdit={canEditOwnTask(openTask)}
          canDelete={canDeleteOwnTask(openTask)}
          busy={busy}
          error={sheetError}
          onClose={() => { setOpenTask(null); setSheetError(null); }}
          onFinish={() => void complete(openTask)}
          onStatus={(status) => void changeStatus(openTask, status)}
          onSaveWork={(payload) => void changeWork(openTask, payload)}
          businessId={businessId}
          day={mode === "board" ? selectedDate : today}
          today={today}
          canEditTimes={canEditTimes(openTask)}
          onTimesSaved={() => void refresh()}
          onEdit={() => {
            const task = mine.find((item) => item.id === openTask.id) ?? openTask;
            setOpenTask(null);
            setDraft(draftFromTask(task, today));
          }}
          onDelete={() => void deleteOwnTask(openTask)}
        />
      ) : null}

      {undoDone.toast}
      {toast ? (
        <div className="fixed bottom-24 start-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm text-white shadow-lg lg:bottom-8">
          {toast}
        </div>
      ) : null}

      {clockInOpen && businessId ? (
        <ClockInModal businessId={businessId} busy={clockInBusy} onCancel={() => setClockInOpen(false)} onConfirm={(choice) => void clockIn(choice)} />
      ) : null}

      {draft && business?.id ? (
        <TaskFormModal
          draft={draft}
          onChange={setDraft}
          onClose={() => { setDraft(null); setFormError(null); }}
          onSave={(next) => saveTask(next)}
          onSaved={() => {
            setDraft(null);
            setToast(t("tasks.saved"));
            void refresh();
          }}
          busy={busy}
          businessId={business.id}
          employees={data.employees}
          departments={data.departments}
          departmentCategories={data.departmentCategories}
          projects={data.projects}
          projectsError={data.projectsError}
          categoriesError={data.categoriesError}
          taskTemplates={data.taskTemplates}
          libraryTasks={data.tasks}
          taskStatuses={data.taskStatuses}
          canEditTeam={canEditTeam || canCreateTask}
          canCreateProject={permissions.includes("projects.manage") || membership?.role === "BUSINESS_OWNER"}
          canCreateDepartment={false}
          showDepartment={false}
          excludeEmployeeIds={employeeId ? [employeeId] : []}
          vatRate={data.settings.vatRate}
          onCatalogRefresh={() => reload({ silent: true })}
          error={formError}
        />
      ) : null}
    </div>
  );
}

type TileTone = "navy" | "terracotta" | "amber" | "slate" | "sage";

const TILE_TONES: Record<TileTone, { icon: string; ring: string }> = {
  navy: { icon: "bg-[rgb(30_43_69/0.08)] text-[#1E2B45] dark:bg-white/10 dark:text-[var(--text)]", ring: "ring-[#1E2B45]/30 dark:ring-white/30" },
  terracotta: { icon: "bg-[rgb(var(--brand-primary-rgb)/0.12)] text-[var(--brand-primary)]", ring: "ring-[var(--brand-primary)]/40" },
  amber: { icon: "bg-[rgb(229_169_60/0.18)] text-[#a86f12] dark:text-[#f0c56e]", ring: "ring-[#e5a93c]/50" },
  slate: { icon: "bg-slate-100 text-slate-600", ring: "ring-slate-300" },
  sage: { icon: "bg-[rgb(94_122_104/0.14)] text-[#4c6a57] dark:text-[#9cc0a8]", ring: "ring-[#5e7a68]/40" },
};

/** One of the five numbers on top: icon, big number, label. Opens the filtered list. */
function KpiTile({
  label,
  value,
  icon: Icon,
  tone,
  active,
  wide,
  onClick,
}: {
  label: string;
  value: number;
  icon: typeof ListTodo;
  tone: TileTone;
  active: boolean;
  wide?: boolean;
  onClick: () => void;
}) {
  const style = TILE_TONES[tone];
  const alert = tone === "terracotta" && value > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-white p-3 text-start transition hover:-translate-y-0.5 hover:border-[var(--line-strong)] ${
        active ? `ring-2 ${style.ring}` : ""
      } ${wide ? "col-span-2 sm:col-span-1" : ""}`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.icon}`}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0">
        <span className={`block text-2xl font-bold leading-none tabular-nums ${alert ? "text-[var(--brand-primary)]" : "text-slate-900"}`}>{value}</span>
        <span className="mt-1 block truncate text-xs font-medium text-slate-500">{label}</span>
      </span>
    </button>
  );
}

/** A dashboard card with the same soft amber title band as the windows. */
function DashCard({
  title,
  subtitle,
  action,
  children,
  className = "",
  bodyClassName = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-white ${className}`}>
      <div className="modal-head flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="relative ps-3 text-base font-semibold text-slate-900">
            <span aria-hidden className="absolute inset-y-0.5 start-0 w-1 rounded-full brand-gold-bg" />
            {title}
          </h2>
          {subtitle ? <p className="mt-0.5 ps-3 text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className={`flex-1 p-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

function LogStat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-3">
      <p dir="ltr" className={`text-xl font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{label}</p>
    </div>
  );
}

function DayCell({
  date,
  today,
  selected,
  load,
  count,
  onSelect,
  onDrop,
  dragId,
  letter,
  muted,
  tall,
}: {
  date: string;
  today: string;
  selected: string;
  load: DayLoad;
  count: number;
  onSelect: (date: string) => void;
  onDrop: (taskId: string, date: string) => void;
  dragId: string | null;
  letter?: string;
  muted?: boolean;
  tall?: boolean;
}) {
  const isToday = date === today;
  const isSelected = selected === date;
  const dot = load === "overdue" ? "bg-[var(--brand-primary)]" : load === "done" ? "bg-[var(--brand-secondary)]" : "bg-slate-400";
  return (
    <button
      type="button"
      onClick={() => onSelect(date)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const id = dragId || event.dataTransfer.getData("text/plain");
        if (id) onDrop(id, date);
      }}
      aria-pressed={isSelected}
      aria-current={isToday ? "date" : undefined}
      className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center transition ${tall ? "min-h-[4.5rem] md:min-h-20" : "min-h-12"} ${
        isSelected ? "border-[var(--brand-primary)] bg-[rgb(var(--brand-primary-rgb)/0.07)]" : "border-transparent bg-slate-50 hover:bg-slate-100"
      } ${muted ? "opacity-40" : ""}`}
    >
      {letter ? <span className={`text-[11px] ${isToday ? "font-semibold text-[var(--brand-primary)]" : "text-slate-400"}`}>{letter}</span> : null}
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
          isToday ? "bg-[var(--brand-primary)] text-white" : "text-slate-900"
        }`}
      >
        {Number(date.slice(8))}
      </span>
      <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
        {Array.from({ length: Math.min(count, 4) }, (_, index) => (
          <span key={index} className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        ))}
      </span>
    </button>
  );
}

function DayDetails({
  date,
  locale,
  today,
  timed,
  untimed,
  projects,
  onOpenTask,
  onDragStart,
  canDrag,
  canFinish,
  onFinish,
  onNewTask,
  showLogLink,
  businessId,
  canEditTimes,
  onTimesSaved,
  className = "",
}: {
  date: string;
  locale: string;
  today: string;
  timed: Array<{ kind: "task" | "meeting"; time: string; item: Task | Meeting }>;
  untimed: Task[];
  projects: Project[];
  onOpenTask: (task: Task) => void;
  onDragStart: (id: string) => void;
  canDrag: boolean;
  canFinish: (task: Task) => boolean;
  onFinish: (task: Task) => void;
  onNewTask: (() => void) | null;
  showLogLink: boolean;
  businessId: string | null;
  canEditTimes: (task: Task) => boolean;
  onTimesSaved: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  // Tasks (timed by hour, then the rest) and meetings are two lists, each folded after a few rows.
  const taskRows = [
    ...timed.filter((entry) => entry.kind === "task").map((entry) => ({ task: entry.item as Task, time: entry.time as string | undefined })),
    ...untimed.map((task) => ({ task, time: undefined as string | undefined })),
  ];
  const meetingRows = timed.filter((entry) => entry.kind === "meeting").map((entry) => ({ meeting: entry.item as Meeting, time: entry.time }));
  const taskCount = taskRows.length;
  const meetingCount = meetingRows.length;
  const empty = !taskCount && !meetingCount;
  const card = (task: Task) => (
    <TaskCard
      key={task.id}
      task={task}
      today={today}
      date={date}
      businessId={businessId}
      canEditTimes={canEditTimes(task)}
      onTimesSaved={onTimesSaved}
      project={projectName(projects, task.projectId)}
      canDrag={canDrag}
      // Quick "done" marks today's occurrence, so it is offered on today's card only for repeating tasks.
      canFinish={canFinish(task) && !isTaskWorkDone(task) && (date === today || !isRepeating(task.repeat))}
      onFinish={() => onFinish(task)}
      onOpen={() => onOpenTask(task)}
      onDragStart={() => onDragStart(task.id)}
    />
  );
  return (
    <DashCard
      className={className}
      title={date === today ? `${t("common.today")} · ${weekdayTitle(date, locale)}` : weekdayTitle(date, locale)}
      subtitle={t("work.dayTasksMeetings", { tasks: String(taskCount), meetings: String(meetingCount) })}
    >
      <div className="space-y-2" data-testid="dash-day">
        {!empty ? (
          <div className={`grid gap-4 ${taskRows.length && meetingRows.length ? "lg:grid-cols-2" : ""}`}>
            {taskRows.length ? (
              <ShowMoreList
                heading={meetingRows.length ? t("dash.tasksHeading") : undefined}
                limit={5}
                items={taskRows.map((row) => card(row.task))}
                testId="dash-day-tasks"
              />
            ) : null}
            {meetingRows.length ? (
              <ShowMoreList
                heading={taskRows.length ? t("dash.meetingsHeading") : undefined}
                limit={3}
                testId="dash-day-meetings"
                items={meetingRows.map(({ meeting, time }) => (
                  <article key={`m-${meeting.id}`} className="flex items-start gap-3 rounded-xl border border-[var(--line)] bg-slate-50 px-3 py-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[rgb(30_43_69/0.08)] text-[#1E2B45] dark:bg-white/10 dark:text-[var(--text)]">
                      <CalendarDays className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold tabular-nums text-slate-500">{time || t("schedule.meeting")}</p>
                      <p className="truncate text-sm font-medium text-slate-900">{meeting.title}</p>
                      {meeting.location ? <p className="truncate text-xs text-slate-500">{meeting.location}</p> : null}
                    </div>
                  </article>
                ))}
              />
            ) : null}
          </div>
        ) : null}
        {empty ? (
          <div className="flex flex-col items-center px-2 py-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[rgb(229_169_60/0.16)] text-[#a86f12] dark:text-[#f0c56e]">
              <Sun className="h-7 w-7" />
            </span>
            <p className="mt-3 text-base font-semibold text-slate-900">{date === today ? t("dash.noTasksToday") : t("dash.noTasksDay")}</p>
            <p className="mt-1 text-sm text-slate-500">{t("dash.emptyHint")}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {onNewTask ? (
                <button type="button" onClick={onNewTask} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:brightness-105">
                  <Plus className="h-4 w-4" /> {t("dash.newTask")}
                </button>
              ) : null}
              {showLogLink ? (
                <Link href={WORK_LOG_HREF} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  <NotebookPen className="h-4 w-4" /> {t("dash.reportLog")}
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </DashCard>
  );
}

/** A list that shows the first rows and opens the rest in place. */
function ShowMoreList({ heading, items, limit, testId }: { heading?: string; items: ReactNode[]; limit: number; testId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const hidden = items.length - limit;
  const shown = open || hidden <= 0 ? items : items.slice(0, limit);
  return (
    <div data-testid={testId}>
      {heading ? <p className="mb-2 text-xs font-semibold text-slate-500">{heading}</p> : null}
      <div className="space-y-2">{shown}</div>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="mt-2 text-sm font-semibold text-[var(--brand-primary)] hover:underline"
          data-testid={`${testId}-more`}
        >
          {open ? t("dash.showLess") : t("dash.showMore", { count: String(hidden) })}
        </button>
      ) : null}
    </div>
  );
}

function TaskCard({
  task,
  today,
  date,
  businessId,
  canEditTimes,
  onTimesSaved,
  project,
  canDrag,
  canFinish,
  onFinish,
  onOpen,
  onDragStart,
}: {
  task: Task;
  today: string;
  /** The day the card is shown on: its hours are that day's. */
  date: string;
  businessId: string | null;
  canEditTimes: boolean;
  onTimesSaved: () => void;
  project: string;
  canDrag: boolean;
  canFinish: boolean;
  onFinish: () => void;
  onOpen: () => void;
  onDragStart: () => void;
}) {
  const { t } = useI18n();
  const done = isTaskWorkDone(task);
  const late = !done && isOverdue(task, today);
  const hasTimes = Boolean(taskTimesForDay(task, date).startTime);
  return (
    <div className={`flex items-start gap-3 rounded-xl border bg-white px-3 py-2.5 transition hover:border-[var(--line-strong)] ${late ? "border-[rgb(var(--brand-primary-rgb)/0.35)]" : "border-[var(--line)]"}`}>
      {canFinish ? (
        <button
          type="button"
          onClick={onFinish}
          aria-label={t("dash.markDone")}
          title={t("dash.markDone")}
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-slate-300 text-transparent transition hover:border-[var(--brand-secondary)] hover:text-[var(--brand-secondary)]"
          data-testid="dash-task-done"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      ) : (
        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "bg-[var(--brand-secondary)] text-white" : "border-2 border-slate-200"}`}>
          {done ? <Check className="h-3.5 w-3.5" /> : null}
        </span>
      )}
      <div className="min-w-0 flex-1">
      <button
        type="button"
        draggable={canDrag}
        onDragStart={(event) => {
          onDragStart();
          event.dataTransfer.setData("text/plain", task.id);
        }}
        onClick={onOpen}
        className="block w-full min-w-0 text-start"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`text-sm font-medium ${done ? "text-slate-500 line-through" : "text-slate-900"}`}>{task.title}</span>
          {isRepeating(task.repeat) ? <Repeat className="h-3.5 w-3.5 text-[#a86f12] dark:text-[#f0c56e]" aria-label={t("repeat.title")} /> : null}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {task.clientName || project ? <span className="truncate">{task.clientName || project}</span> : null}
          {late ? <span className="rounded-full bg-[rgb(var(--brand-primary-rgb)/0.1)] px-2 py-0.5 font-medium text-[var(--brand-primary)]">{labelOf("OVERDUE")}</span> : null}
          {!done && !late && task.status === "IN_PROGRESS" ? <span className="rounded-full bg-[rgb(229_169_60/0.16)] px-2 py-0.5 font-medium text-[#a86f12] dark:text-[#f0c56e]">{labelOf("IN_PROGRESS")}</span> : null}
        </span>
      </button>
      {hasTimes || canEditTimes ? (
        <TaskTimeCell
          task={task}
          day={date}
          today={today}
          businessId={businessId}
          canEdit={canEditTimes}
          onSaved={onTimesSaved}
          className="mt-0.5 text-xs font-semibold text-slate-500"
        />
      ) : null}
      </div>
    </div>
  );
}

function PersonalList({
  rows,
  projects,
  today,
  query,
  chip,
  onQuery,
  onChip,
  onOpen,
  onFinish,
  onStatus,
  businessId,
  canEditTimes,
  onTimesSaved,
  statuses,
  canChangeStatus,
}: {
  rows: Task[];
  projects: Project[];
  today: string;
  query: string;
  chip: ListChip;
  onQuery: (value: string) => void;
  onChip: (chip: ListChip) => void;
  onOpen: (task: Task) => void;
  onFinish: (task: Task) => void;
  onStatus: (task: Task, status: TaskWriteStatus) => void;
  businessId: string | null;
  canEditTimes: (task: Task) => boolean;
  onTimesSaved: () => void;
  statuses: import("@/types/task-status").TaskStatusDefinition[];
  canChangeStatus: (task: Task) => boolean;
}) {
  const { t, locale } = useI18n();
  const options = workStatusOptions(statuses, false);
  const chips: Array<{ id: ListChip; label: string }> = [
    { id: "all", label: t("common.all") },
    { id: "open", label: t("work.kpiOpen") },
    { id: "today", label: t("common.today") },
    { id: "overdue", label: t("status.OVERDUE") },
    { id: "pending", label: t("work.kpiPending") },
    { id: "doneToday", label: t("work.kpiDoneToday") },
    { id: "done", label: t("work.filterDone") },
  ];

  function statusSelect(task: Task) {
    if (!canChangeStatus(task)) {
      return isTaskWorkDone(task) ? labelOf("COMPLETED") : isOverdue(task, today) ? t("status.OVERDUE") : labelOf(task.status);
    }
    const value = options.find((item) => {
      const logical = logicalStatusFromType(item.type, item.id);
      return logical === task.status || (isDoneTaskStatus(task.status) && item.type === "COMPLETED");
    })?.id ?? (isDoneTaskStatus(task.status) ? "COMPLETED" : task.status);
    return (
      <select
        className="h-8 max-w-[9.5rem] rounded-lg border border-slate-200 bg-white px-2 text-xs"
        value={value}
        aria-label={t("common.status")}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          event.stopPropagation();
          const def = options.find((item) => item.id === event.target.value);
          if (!def) return;
          const logical = logicalStatusFromType(def.type, def.id);
          onStatus(task, logical === "COMPLETED" ? "DONE" : logical === "IN_PROGRESS" || logical === "WAITING" ? logical : "TODO");
        }}
      >
        {options.map((item) => (
          <option key={item.id} value={item.id}>{statusDefinitionName(item, locale)}</option>
        ))}
      </select>
    );
  }

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white">
      <div className="space-y-3 border-b border-slate-100 px-4 py-3">
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={t("work.searchTaskProject")}
          className="h-10 w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-sm outline-none focus:border-[var(--brand-primary)]"
        />
        <div className="flex flex-wrap gap-1.5">
          {chips.map((item) => (
            <button key={item.id} type="button" onClick={() => onChip(item.id)} className={`h-8 rounded-lg px-2.5 text-xs font-medium ${chip === item.id ? "bg-[#0F172A] text-white" : "bg-slate-100 text-slate-600"}`}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-[#F8FAFC] text-xs text-slate-500">
            <tr>
              {[t("work.colTask"), t("common.project"), t("common.status"), t("work.workDayCol"), t("work.time"), t("common.deadline")].map((label) => (
                <th key={label} className="px-3 py-2.5 text-start font-medium first:ps-4">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((task) => (
              <tr key={task.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(task)}>
                <td className="px-3 py-2.5 first:ps-4 font-medium text-[#0F172A]">{task.title}</td>
                <td className="px-3 py-2.5 text-slate-600">{projectName(projects, task.projectId)}</td>
                <td className="px-3 py-2.5" onClick={(event) => event.stopPropagation()}>{statusSelect(task)}</td>
                <td className="px-3 py-2.5 tabular-nums">{workDate(task) ? shortDay(workDate(task)!) : "—"}</td>
                <td className="px-3 py-2.5 text-slate-600" onClick={(event) => event.stopPropagation()}>
                  <TaskTimeCell task={task} day={today} today={today} businessId={businessId} canEdit={canEditTimes(task)} onSaved={onTimesSaved} />
                </td>
                <td className="px-3 py-2.5 tabular-nums">{task.dueDate ? shortDay(task.dueDate) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="divide-y divide-slate-100 md:hidden">
        {rows.map((task) => (
          <article key={task.id} className="px-4 py-3">
            <button type="button" onClick={() => onOpen(task)} className="w-full text-start">
              <p className="font-medium text-[#0F172A]">{task.title}</p>
              <p className="text-xs text-slate-500">{projectName(projects, task.projectId)}</p>
              <p className="mt-1 text-xs text-slate-500">{workDate(task) ? shortDay(workDate(task)!) : "—"}</p>
            </button>
            <TaskTimeCell task={task} day={today} today={today} businessId={businessId} canEdit={canEditTimes(task)} onSaved={onTimesSaved} className="mt-1 text-xs text-slate-600" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {statusSelect(task)}
              {!isDoneTaskStatus(task.status) ? (
                <button type="button" onClick={() => onFinish(task)} className="h-8 rounded-lg bg-emerald-50 px-2.5 text-xs font-medium text-emerald-700">{t("work.doneShort")}</button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {!rows.length ? <p className="px-4 py-8 text-sm text-slate-500">{t("work.noTasks")}</p> : null}
    </section>
  );
}

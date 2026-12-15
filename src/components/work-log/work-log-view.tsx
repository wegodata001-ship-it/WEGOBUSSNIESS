"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmDelete } from "@/components/ui/confirm-delete";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudOff,
  History,
  ListPlus,
  NotebookPen,
  Plus,
  RefreshCw,
  Repeat,
  Scale,
  Timer,
} from "lucide-react";
import { TaskFormModal, emptyTaskDraft, taskDraftPayload, type TaskDraft } from "@/components/admin/task-form-modal";
import { GhostButton, Modal, PageHeader, PrimaryButton } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiCard } from "@/components/ui/kpi-card";
import { Spinner } from "@/components/ui/spinner";
import { LogCalendar, type DayMark } from "@/components/work-log/log-calendar";
import { WorkLogEntryCard } from "@/components/work-log/work-log-entry-card";
import { WorkLogHistoryModal, formatStamp } from "@/components/work-log/work-log-history";
import { subjectFromTask } from "@/components/work-log/work-subject-picker";
import { saveBusinessTask, taskMutationMessage } from "@/lib/admin/api";
import { useBusinessCatalog } from "@/lib/admin/catalog";
import { formatDateDisplay } from "@/lib/admin/meeting-time";
import { formatDurationWords, formatHoursMinutes } from "@/lib/admin/work-duration";
import { shiftDateOnly } from "@/lib/dates/format";
import {
  dismissReminderRequest,
  fetchOwnLog,
  fetchPickers,
  saveDraftRequest,
  saveFinalRequest,
  type OwnLogState,
  type PickerClient,
  type PickerTask,
  type SavePayload,
  type TimerSuggestion,
} from "@/lib/work-log/client";
import { buildAllTaskRows, tasksNotInLog } from "@/lib/work-log/add-all-tasks";
import { fillEmptyTime, nextRowStart, orderEntries, taskHoursForRow, taskTimesOn } from "@/lib/work-log/entry-time";
import {
  attendanceGap,
  emptyEntry,
  entryMinutes,
  gapLabel,
  isBlankEntry,
  mergeEntries,
  newEntryId,
  rangeMinutes,
  totalsByTarget,
  unusedTimerSessions,
  type EntryProblem,
} from "@/lib/work-log/rules";
import type { WorkLog, WorkLogEntry, WorkLogStatus } from "@/types/work-log";

const AUTOSAVE_MS = 1500;

type LogMeta = { id: string | null; editedAfterFinishAt: Date | null; historyCount: number };
const EMPTY_META: LogMeta = { id: null, editedAfterFinishAt: null, historyCount: 0 };

function metaOf(log: WorkLog | null): LogMeta {
  if (!log) return EMPTY_META;
  return { id: log.id, editedAfterFinishAt: log.editedAfterFinishAt, historyCount: log.historyCount };
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function withMinutes(entry: WorkLogEntry): WorkLogEntry {
  if (entry.timeMode === "RANGE") return { ...entry, minutes: rangeMinutes(entry.startTime, entry.endTime) ?? 0 };
  return entry;
}

function timerToEntry(timer: TimerSuggestion, clients: PickerClient[]): WorkLogEntry {
  const base = {
    ...emptyEntry(),
    clientId: clients.find((group) => group.name === timer.clientName)?.clientId ?? null,
    clientName: timer.clientName,
    projectId: timer.projectId,
    projectName: timer.projectName,
    taskId: timer.taskId,
    taskTitle: timer.taskTitle,
    sourceSessionId: timer.sessionId,
    description: timer.taskTitle,
    activityType: "WORK" as const,
  };
  // The timer's clock times and duration (same-day timers; otherwise the stored duration).
  return { ...base, ...fillEmptyTime(base, { startTime: timer.startTime, endTime: timer.endTime, minutes: timer.minutes }) };
}

function taskToEntry(task: PickerTask, clients: PickerClient[], hours: { startTime: string; endTime: string } | null, start: string | null): WorkLogEntry {
  const base: WorkLogEntry = {
    ...emptyEntry(),
    ...subjectFromTask(task, clients),
    description: task.title,
    activityType: "WORK",
    // The task's estimate is a starting point; the quick buttons change it in one tap.
    minutes: task.estimatedHours ? Math.min(24 * 60, Math.round(task.estimatedHours * 60)) : 0,
  };
  // The task's own hours for this day win; otherwise the row starts where the day's last row ended.
  if (hours) return { ...base, ...fillEmptyTime({ ...base, minutes: 0 }, hours) };
  return { ...base, ...fillEmptyTime(base, { startTime: start }) };
}

/** A new empty row, starting where the day's last row ended (or at clock-in on the first row). */
function blankRow(rows: WorkLogEntry[], attendanceStart: string | null) {
  const entry = emptyEntry();
  const startTime = nextRowStart(rows.filter((row) => !isBlankEntry(row)), attendanceStart);
  return startTime ? { ...entry, startTime } : entry;
}

export function WorkLogView({ initialDate, onDateChange }: { initialDate: string | null; onDateChange?: (date: string | null) => void }) {
  const { t, locale } = useI18n();
  const { business, membership, permissions } = useBusinessContext();
  const businessId = business?.id ?? null;
  const wordsLocale = locale === "ar" ? "ar" : "he";

  const [date, setDate] = useState<string | null>(initialDate);
  const [state, setState] = useState<OwnLogState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<PickerClient[]>([]);
  const [tasks, setTasks] = useState<PickerTask[]>([]);
  const [entries, setEntries] = useState<WorkLogEntry[]>([]);
  const [status, setStatus] = useState<WorkLogStatus>("DRAFT");
  const [editable, setEditable] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [logMeta, setLogMeta] = useState<LogMeta>(EMPTY_META);
  const [showHistory, setShowHistory] = useState(false);
  const [notice, setNotice] = useState("");
  const [problems, setProblems] = useState<Record<string, EntryProblem>>({});
  const [confirming, setConfirming] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalError, setFinalError] = useState("");
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [newTaskForRow, setNewTaskForRow] = useState<string | null>(null);
  const savedTaskIdRef = useRef<string | null>(null);
  // The full catalog is only needed by the task window, so it loads when that opens.
  const catalog = useBusinessCatalog(taskDraft ? businessId : null);
  const canEditTeam = permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";

  // Refs mirror what the network code needs without re-binding listeners on every keystroke.
  const entriesRef = useRef<WorkLogEntry[]>([]);
  const deletedRef = useRef<string[]>([]);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const editableRef = useRef(false);
  const dateRef = useRef<string | null>(null);
  const inflightRef = useRef<Promise<void> | null>(null);
  const timerRef = useRef<number | null>(null);

  const applyLog = useCallback((next: OwnLogState) => {
    const rows = next.log?.entries ?? [];
    entriesRef.current = rows;
    deletedRef.current = [];
    versionRef.current = next.log?.version ?? 0;
    dirtyRef.current = false;
    editableRef.current = next.editable;
    dateRef.current = next.date;
    // Rows by start time (rows without one after them, in the order they were added).
    // An editable empty day starts with one blank row (blank rows are dropped on final save).
    const visible = rows.length || !next.editable ? orderEntries(rows) : [blankRow([], next.attendance.firstStart)];
    entriesRef.current = visible;
    setEntries(visible);
    setStatus(next.log?.status ?? "DRAFT");
    setLogMeta(metaOf(next.log));
    setEditable(next.editable);
    setSavedAt(next.log?.updatedAt ?? null);
    setSaveState("idle");
    setProblems({});
  }, []);

  const load = useCallback(async (target: string | null) => {
    if (!businessId) return;
    setLoading(true);
    const result = await fetchOwnLog(businessId, target);
    if (result.ok) {
      setState(result.state);
      applyLog(result.state);
      setLoadError("");
      setLoadedAt(Date.now());
      setNow(Date.now());
    } else {
      setLoadError(result.error);
    }
    setLoading(false);
  }, [applyLog, businessId]);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  const loadPickers = useCallback(async () => {
    if (!businessId) return [] as PickerTask[];
    const result = await fetchPickers(businessId);
    if (!result.ok) return [] as PickerTask[];
    setClients(result.clients);
    setTasks(result.tasks);
    return result.tasks;
  }, [businessId]);

  useEffect(() => {
    void loadPickers();
  }, [loadPickers]);

  // Live attendance while the shift is open.
  useEffect(() => {
    if (!state?.attendance.open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [state?.attendance.open]);

  // ------------------------------------------------------------ saving

  const payload = useCallback((): SavePayload | null => {
    if (!businessId || !dateRef.current) return null;
    return {
      businessId,
      date: dateRef.current,
      entries: entriesRef.current,
      deletedIds: deletedRef.current,
      baseVersion: versionRef.current,
    };
  }, [businessId]);

  const flush = useCallback(async (options: { keepalive?: boolean } = {}) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current || !editableRef.current) return;
    if (inflightRef.current && !options.keepalive) {
      await inflightRef.current;
      if (!dirtyRef.current) return;
    }
    const body = payload();
    if (!body) return;
    const sentDeleted = [...body.deletedIds];
    dirtyRef.current = false;
    setSaveState("saving");

    const run = (async () => {
      const result = await saveDraftRequest(body, options);
      // The user moved to another day meanwhile: that day was reloaded fresh, nothing to apply.
      if (dateRef.current !== body.date) return;
      if (result.ok) {
        versionRef.current = result.log.version;
        deletedRef.current = deletedRef.current.filter((id) => !sentDeleted.includes(id));
        setSavedAt(result.log.updatedAt ?? new Date());
        setStatus(result.log.status);
        setLogMeta(metaOf(result.log));
        if (result.conflict) {
          setNotice(t("workLog.updatedElsewhere"));
          // Keep anything typed while the request was out, on top of the merged rows.
          const merged = dirtyRef.current
            ? mergeEntries({ server: result.log.entries, client: entriesRef.current, deletedIds: [...result.log.deletedEntryIds, ...deletedRef.current] })
            : result.log.entries;
          const visible = merged.length ? merged : [emptyEntry()];
          entriesRef.current = visible;
          setEntries(visible);
        }
        setSaveState(dirtyRef.current ? "dirty" : "saved");
        return;
      }
      dirtyRef.current = true;
      setSaveState("error");
    })();
    inflightRef.current = run;
    await run;
    if (inflightRef.current === run) inflightRef.current = null;
    if (dirtyRef.current && editableRef.current && !timerRef.current) {
      timerRef.current = window.setTimeout(() => void flush(), AUTOSAVE_MS);
    }
  }, [payload, t]);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setSaveState("dirty");
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  // Save right away when the page is hidden or closed, and when this view unmounts (tab change).
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushRef.current({ keepalive: true });
    };
    const onLeave = () => void flushRef.current({ keepalive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("beforeunload", onLeave);
      void flushRef.current({ keepalive: true });
    };
  }, []);

  function setRows(next: WorkLogEntry[]) {
    const visible = next.length ? next : [emptyEntry()];
    entriesRef.current = visible;
    setEntries(visible);
    markDirty();
  }

  function updateEntry(id: string, patch: Partial<WorkLogEntry>) {
    setRows(entriesRef.current.map((entry) => (entry.id === id ? withMinutes({ ...entry, ...patch }) : entry)));
    if (problems[id]) setProblems((current) => {
      const copy = { ...current };
      delete copy[id];
      return copy;
    });
  }

  function removeEntry(id: string) {
    deletedRef.current = [...new Set([...deletedRef.current, id])];
    setRows(entriesRef.current.filter((entry) => entry.id !== id));
  }

  function duplicateEntry(id: string) {
    const rows = entriesRef.current;
    const index = rows.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    const copy = { ...rows[index], id: newEntryId(), sourceSessionId: null };
    setRows([...rows.slice(0, index + 1), copy, ...rows.slice(index + 1)]);
  }

  /** Start for a row added now: the day's last end, or the clock-in time on the first row. */
  function rowStart() {
    return nextRowStart(entriesRef.current.filter((row) => !isBlankEntry(row)), state?.attendance.firstStart ?? null);
  }

  // New rows always go to the bottom.
  function addEntry() {
    setRows([...entriesRef.current, blankRow(entriesRef.current, state?.attendance.firstStart ?? null)]);
  }

  function addReady(entry: WorkLogEntry) {
    // A lone blank row is replaced instead of left above the ready row.
    const rows = entriesRef.current.filter((item) => !isBlankEntry(item));
    setRows([...rows, entry]);
  }

  function addTask(task: PickerTask) {
    const hours = state ? taskTimesOn(task, state.date, state.today) : null;
    addReady(taskToEntry(task, clients, hours, rowStart()));
  }

  function addTimer(timer: TimerSuggestion) {
    addReady(timerToEntry(timer, clients));
  }

  /** Adds a row for every task of today that has none yet. Rows only — no task is marked done. */
  function addAllToday() {
    if (!state) return;
    const rows = entriesRef.current.filter((item) => !isBlankEntry(item));
    const added = buildAllTaskRows({
      tasks,
      entries: rows,
      date: state.date,
      today: state.today,
      attendanceStart: state.attendance.firstStart,
      toEntry: (task) => ({ ...emptyEntry(), ...subjectFromTask(task, clients), description: task.title, activityType: "WORK" }),
    });
    if (!added.length) return;
    setRows([...rows, ...added]);
    setNotice(t("workLog.addedAll", { count: String(added.length) }));
  }

  function openNewTask(rowId: string | null) {
    if (!state) return;
    setTaskError(null);
    setNewTaskForRow(rowId);
    savedTaskIdRef.current = null;
    setTaskDraft(emptyTaskDraft(state.date));
  }

  async function saveNewTask(next: TaskDraft) {
    if (!businessId || !next.title.trim()) return { ok: false as const };
    setTaskBusy(true);
    setTaskError(null);
    setTaskDraft(next);
    const result = await saveBusinessTask({ businessId, id: next.id, data: taskDraftPayload(next) });
    setTaskBusy(false);
    if (!result.ok) {
      setTaskError(taskMutationMessage(result.error, t));
      return { ok: false as const };
    }
    savedTaskIdRef.current = result.id ?? next.id ?? null;
    if (!next.id && result.id) setTaskDraft((prev) => (prev ? { ...prev, id: result.id } : prev));
    return { ok: true as const, id: result.id };
  }

  async function afterNewTask(taskId: string | undefined) {
    const rowId = newTaskForRow;
    setTaskDraft(null);
    setNewTaskForRow(null);
    const fresh = await loadPickers();
    const created = taskId ? fresh.find((task) => task.id === taskId) : undefined;
    if (!created) return;
    // The new task goes straight into the row it was opened from (or a new row).
    if (rowId && entriesRef.current.some((entry) => entry.id === rowId)) {
      const current = entriesRef.current.find((entry) => entry.id === rowId)!;
      const hours = taskHoursForRow(current, state ? taskTimesOn(created, state.date, state.today) : null);
      updateEntry(rowId, {
        ...subjectFromTask(created, clients),
        description: current.description || created.title,
        ...(hours ?? {}),
      });
    } else {
      addTask(created);
    }
  }

  async function finalize() {
    setFinalError("");
    setFinalizing(true);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (inflightRef.current) await inflightRef.current;
    const body = payload();
    if (!body) {
      setFinalizing(false);
      return;
    }
    const result = await saveFinalRequest(body);
    setFinalizing(false);
    if (result.ok) {
      setConfirming(false);
      dirtyRef.current = false;
      versionRef.current = result.log.version;
      deletedRef.current = [];
      // Still editable after "end of day"; an empty list gets its blank row back.
      const rows = result.log.entries.length ? result.log.entries : [emptyEntry()];
      entriesRef.current = rows;
      setEntries(rows);
      setStatus(result.log.status);
      setLogMeta(metaOf(result.log));
      setSavedAt(result.log.savedAt);
      setSaveState("saved");
      setNotice("");
      return;
    }
    if (result.error === "CONFLICT" && result.log) {
      versionRef.current = result.log.version;
      deletedRef.current = [];
      dirtyRef.current = false;
      const visible = result.log.entries.length ? result.log.entries : [emptyEntry()];
      entriesRef.current = visible;
      setEntries(visible);
      setLogMeta(metaOf(result.log));
      setConfirming(false);
      setNotice(t("workLog.updatedElsewhereReview"));
      return;
    }
    if (result.error === "INCOMPLETE_ENTRIES") {
      setProblems(Object.fromEntries(result.problems.map((item) => [item.id, item.problem as EntryProblem])));
      setConfirming(false);
      setFinalError(t("workLog.fixRows"));
      return;
    }
    setFinalError(result.error === "EMPTY_LOG" ? t("workLog.emptyLog") : t("workLog.saveFailed"));
  }

  // ------------------------------------------------------------ derived

  const reported = useMemo(() => entries.reduce((sum, entry) => sum + entryMinutes(entry), 0), [entries]);
  const attendanceMinutes = state
    ? state.attendance.minutes + (state.attendance.open ? Math.max(0, Math.round((now - loadedAt) / 60_000)) : 0)
    : 0;
  const gap = attendanceGap(reported, attendanceMinutes);
  const byTarget = useMemo(() => totalsByTarget(entries), [entries]);
  const timers = useMemo(
    () => (state && editable ? unusedTimerSessions(state.timers.map((item) => ({ ...item, id: item.sessionId, kind: "TASK" as const, status: "CLOSED" as const })), entries) : []),
    [editable, entries, state],
  );

  // "מה לדווח היום?": today's tasks (repeating ones included) that are not in the log yet.
  const taskSuggestions = useMemo(() => {
    if (!state || !editable || state.date !== state.today) return [];
    // In the order the tasks were added.
    return tasksNotInLog(tasks, entries);
  }, [editable, entries, state, tasks]);

  const noOpenTasks = !tasks.some((task) => !task.doneToday);

  // Calendar dots: green = finished ("end of day"), amber = draft / auto-saved. The open day uses live state.
  const dayMarks = useMemo(() => {
    const marks: Record<string, DayMark> = {};
    for (const day of state?.days ?? []) marks[day.date] = day.status === "SAVED" ? "done" : "draft";
    if (state && entries.some((entry) => !isBlankEntry(entry))) marks[state.date] = status === "SAVED" ? "done" : "draft";
    return marks;
  }, [entries, state, status]);

  function goTo(next: string | null) {
    void flush();
    setNotice("");
    setFinalError("");
    setDate(next);
    onDateChange?.(next && state && next === state.today ? null : next);
  }

  if (!businessId) return null;
  if (loading && !state) return <Spinner label={t("common.loading")} />;
  if (loadError === "NO_EMPLOYEE") return <EmptyState icon={NotebookPen} title={t("attendance.noEmployee")} />;
  if (loadError && !state) {
    return (
      <EmptyState
        icon={CloudOff}
        title={t("workLog.loadFailed")}
        action={<GhostButton onClick={() => void load(date)}><RefreshCw className="h-4 w-4" /> {t("workLog.retry")}</GhostButton>}
      />
    );
  }
  if (!state) return null;

  const isToday = state.date === state.today;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("workLog.title")}
        subtitle={`${formatDateDisplay(state.date)}${isToday ? ` · ${t("common.today")}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <GhostButton onClick={() => goTo(shiftDateOnly(state.date, -1))}>
              <ChevronRight className="h-4 w-4" /> <span className="hidden sm:inline">{t("workLog.prevDay")}</span>
            </GhostButton>
            <LogCalendar
              mode="single"
              value={state.date}
              max={state.today}
              marks={dayMarks}
              triggerTestId="work-log-date"
              triggerLabel={formatDateDisplay(state.date)}
              onSelect={(next) => goTo(next === state.today ? null : next)}
            />
            <GhostButton disabled={isToday} onClick={() => goTo(shiftDateOnly(state.date, 1))}>
              <span className="hidden sm:inline">{t("workLog.nextDay")}</span> <ChevronLeft className="h-4 w-4" />
            </GhostButton>
            {!isToday ? <GhostButton onClick={() => goTo(null)}>{t("common.today")}</GhostButton> : null}
          </div>
        }
      />

      {state.reminderDate && state.reminderDate !== state.date ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2"><BellRing className="mt-0.5 h-4 w-4 shrink-0" /> {t("workLog.reminder", { date: formatDateDisplay(state.reminderDate) })}</p>
          <div className="flex gap-2">
            <GhostButton onClick={() => goTo(state.reminderDate)}>{t("workLog.reminderOpen")}</GhostButton>
            <GhostButton
              onClick={() => {
                const reminderDate = state.reminderDate!;
                setState({ ...state, reminderDate: null });
                void dismissReminderRequest(businessId, reminderDate);
              }}
            >
              {t("workLog.reminderDismiss")}
            </GhostButton>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-700" role="status">
          <p className="flex items-center gap-2"><RefreshCw className="h-4 w-4 shrink-0" /> {notice}</p>
          <button type="button" className="text-xs font-medium underline" onClick={() => setNotice("")}>{t("common.close")}</button>
        </div>
      ) : null}

      {status !== "DRAFT" || logMeta.editedAfterFinishAt ? (
        <div className={`flex flex-col gap-2 rounded-2xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
          status === "SAVED" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[var(--line)] bg-slate-50 text-slate-700"
        }`}>
          <p className="flex items-start gap-2">
            {status === "SAVED" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />}
            {status === "SAVED"
              ? (isToday ? t("workLog.finishedToday") : t("workLog.finishedDay"))
              : status === "AUTO_SAVED" ? t("workLog.autoMarked") : t("workLog.pastDayEditable")}
          </p>
          {logMeta.editedAfterFinishAt ? (
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:self-auto"
            >
              <History className="h-3.5 w-3.5" />
              {t("workLog.updatedAt", { time: formatStamp(logMeta.editedAfterFinishAt, locale) })}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label={isToday ? t("workLog.card.reportedToday") : t("workLog.card.reported")}
          value={formatHoursMinutes(reported)}
          hint={formatDurationWords(reported, wordsLocale)}
          icon={NotebookPen}
        />
        <KpiCard
          label={t("workLog.card.workingSince")}
          value={<span dir="ltr" className="tabular-nums">{state.attendance.firstStart ?? "—"}</span>}
          hint={state.attendance.firstStart
            ? [
              t("workLog.card.attendanceTotal", { time: formatHoursMinutes(attendanceMinutes) }),
              !state.attendance.open && state.attendance.lastEnd ? t("workLog.card.until", { time: state.attendance.lastEnd }) : "",
            ].filter(Boolean).join(" · ")
            : t("workLog.noAttendance")}
          icon={Clock3}
          tone="info"
        />
        <KpiCard
          label={gap.gap < 0 ? t("workLog.card.overReported") : t("workLog.card.notReported")}
          value={gap.gap < 0 ? <GapValue gap={gap.gap} flagged={gap.flagged} /> : formatHoursMinutes(Math.max(0, gap.gap))}
          hint={gap.gap > 0 ? t("workLog.gapUnreported") : gap.gap < 0 ? t("workLog.gapOver") : t("workLog.gapNone")}
          icon={Scale}
          tone={gap.flagged ? "default" : "success"}
        />
      </div>

      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {byTarget.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white px-2.5 py-0.5 text-xs text-slate-700">
              <span className="max-w-[12rem] truncate font-medium">{item.label}</span>
              <span className="tabular-nums text-slate-500">{formatHoursMinutes(item.minutes)}</span>
            </span>
          ))}
        </div>
        {editable ? <SaveIndicator state={saveState} savedAt={savedAt} onRetry={() => void flush()} /> : null}
      </div>

      {editable && (taskSuggestions.length || timers.length || (isToday && noOpenTasks)) ? (
        <section className="rounded-2xl border border-[var(--line)] bg-slate-50 p-3" data-testid="work-log-suggestions">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800">{t("workLog.reportToday")}</p>
            {taskSuggestions.length ? (
              <button
                type="button"
                onClick={addAllToday}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--brand-primary)] bg-white px-3 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[rgb(var(--brand-primary-rgb)/0.06)]"
                data-testid="work-log-add-all"
              >
                <ListPlus className="h-3.5 w-3.5" /> {t("workLog.addAllToday", { count: String(taskSuggestions.length) })}
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {taskSuggestions.slice(0, 12).map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => addTask(task)}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-start text-xs text-slate-700 hover:bg-slate-50"
              >
                {task.repeating
                  ? <Repeat className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                  : <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />}
                <span className="font-medium">{task.title}</span>
                {task.clientName || task.projectName ? <span className="text-slate-500">{task.clientName || task.projectName}</span> : null}
                {task.repeating ? <span className="rounded-full bg-violet-50 px-1.5 text-[10px] font-medium text-violet-700">{t("workLog.recurring")}</span> : null}
              </button>
            ))}
            {timers.map((timer) => {
              const source = state.timers.find((item) => item.sessionId === timer.id)!;
              return (
                <button
                  key={timer.id}
                  type="button"
                  onClick={() => addTimer(source)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-sky-200 bg-white px-3 py-1.5 text-start text-xs text-slate-700 hover:bg-sky-50"
                >
                  <Timer className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <span className="font-medium">{source.taskTitle || "—"}</span>
                  <span className="text-slate-500 tabular-nums">{source.startTime}{source.endTime ? `–${source.endTime}` : ""} · {formatHoursMinutes(source.minutes)}</span>
                </button>
              );
            })}
            {isToday && noOpenTasks ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <span>{t("workLog.noOpenTasks")}</span>
                <button
                  type="button"
                  onClick={() => openNewTask(null)}
                  className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-[var(--brand-primary)] bg-white px-3 text-xs font-semibold text-[var(--brand-primary)]"
                  data-testid="work-log-new-task"
                >
                  <Plus className="h-3.5 w-3.5" /> {t("workLog.newTask")}
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <div
        className="space-y-3"
        // Leaving any field saves right away (flush is a no-op when nothing changed).
        onBlur={() => void flush()}
      >
        {entries.length ? entries.map((entry, index) => (
          <WorkLogEntryCard
            key={entry.id}
            entry={entry}
            index={index}
            clients={clients}
            tasks={tasks}
            date={state.date}
            today={state.today}
            editable={editable}
            problem={problems[entry.id] ?? null}
            onChange={(patch) => updateEntry(entry.id, patch)}
            onRemove={() => {
              // An empty new row goes at once; a row with something in it asks first.
              const label = entry.description || entry.taskTitle || entry.projectName || entry.clientName;
              if (!label && !entry.minutes) {
                removeEntry(entry.id);
                return;
              }
              void confirmDelete(label || formatHoursMinutes(entry.minutes)).then((ok) => { if (ok) removeEntry(entry.id); });
            }}
            onDuplicate={() => duplicateEntry(entry.id)}
            onNewTask={() => openNewTask(entry.id)}
          />
        )) : <EmptyState icon={NotebookPen} title={t("workLog.emptyDay")} />}
      </div>

      {editable ? (
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-white/95 p-3 shadow-[var(--shadow)] backdrop-blur sm:flex-row sm:items-center sm:justify-between lg:bottom-3">
          <GhostButton onClick={addEntry}><Plus className="h-4 w-4" /> {t("workLog.addReport")}</GhostButton>
          <div className="flex flex-col items-stretch gap-1 sm:items-end">
            {finalError ? <p className="text-xs font-medium text-red-600">{finalError}</p> : null}
            <PrimaryButton onClick={() => { void flush(); setConfirming(true); }}>
              <CheckCircle2 className="h-4 w-4" /> {t("workLog.finishDay")}
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      {taskDraft ? (
        <TaskFormModal
          draft={taskDraft}
          onChange={setTaskDraft}
          onClose={() => { setTaskDraft(null); setTaskError(null); setNewTaskForRow(null); }}
          onSave={(next) => saveNewTask(next)}
          onSaved={() => void afterNewTask(savedTaskIdRef.current ?? undefined)}
          busy={taskBusy}
          businessId={businessId}
          employees={catalog.data.employees}
          departments={catalog.data.departments}
          departmentCategories={catalog.data.departmentCategories}
          projects={catalog.data.projects}
          projectsError={catalog.data.projectsError}
          categoriesError={catalog.data.categoriesError}
          taskTemplates={catalog.data.taskTemplates}
          libraryTasks={catalog.data.tasks}
          taskStatuses={catalog.data.taskStatuses}
          canEditTeam
          canCreateProject={false}
          canCreateDepartment={false}
          canSetPrice={canEditTeam}
          showDepartment={false}
          showStatus={false}
          vatRate={catalog.data.settings.vatRate}
          onCatalogRefresh={() => catalog.reload({ silent: true })}
          error={taskError}
        />
      ) : null}

      {showHistory && logMeta.id ? (
        <WorkLogHistoryModal
          businessId={businessId}
          logId={logMeta.id}
          title={t("workLog.historyTitle")}
          nameOf={() => t("workLog.historyYou")}
          onClose={() => setShowHistory(false)}
        />
      ) : null}

      {confirming ? (
        <Modal
          title={t("workLog.confirmTitle")}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <GhostButton onClick={() => setConfirming(false)}>{t("common.cancel")}</GhostButton>
              <PrimaryButton disabled={finalizing} onClick={() => void finalize()}>
                {finalizing ? t("work.saving") : t("workLog.confirmSave")}
              </PrimaryButton>
            </>
          }
        >
          <div className="space-y-3 text-sm text-slate-700">
            <p>{t("workLog.confirmBody", { hours: formatDurationWords(reported, wordsLocale), rows: String(entries.filter((entry) => entryMinutes(entry) > 0 || entry.description).length) })}</p>
            {gap.flagged ? (
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-amber-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t("workLog.confirmGap", { gap: formatDurationWords(Math.abs(gap.gap), wordsLocale) })}
              </p>
            ) : null}
            {finalError ? <p className="text-red-600">{finalError}</p> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** Gap number: "+0:12" when more was reported than attended. Kept LTR so the sign stays in front. */
export function GapValue({ gap, flagged }: { gap: number; flagged: boolean }) {
  return (
    <span dir="ltr" className={`inline-block tabular-nums ${flagged ? "text-[var(--brand-primary)]" : "text-emerald-700"}`}>
      {gapLabel(gap)}
    </span>
  );
}

function SaveIndicator({ state, savedAt, onRetry }: { state: SaveState; savedAt: Date | null; onRetry: () => void }) {
  const { t, locale } = useI18n();
  if (state === "saving") return <span className="text-xs text-slate-500">{t("workLog.saving")}</span>;
  if (state === "dirty") return <span className="text-xs text-slate-500">{t("workLog.unsaved")}</span>;
  if (state === "error") {
    return (
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 text-xs font-medium text-red-600">
        <CloudOff className="h-3.5 w-3.5" /> {t("workLog.saveFailedRetry")}
      </button>
    );
  }
  if (!savedAt) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" />
      {t("workLog.draftSaved", { time: savedAt.toLocaleTimeString(locale === "ar" ? "ar" : "he-IL", { hour: "2-digit", minute: "2-digit" }) })}
    </span>
  );
}

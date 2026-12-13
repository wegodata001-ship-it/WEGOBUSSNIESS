"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudOff,
  History,
  NotebookPen,
  Plus,
  RefreshCw,
  Scale,
  Timer,
} from "lucide-react";
import { GhostButton, Modal, PageHeader, PrimaryButton } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiCard } from "@/components/ui/kpi-card";
import { Spinner } from "@/components/ui/spinner";
import { LogCalendar, type DayMark } from "@/components/work-log/log-calendar";
import { WorkLogEntryCard } from "@/components/work-log/work-log-entry-card";
import { WorkLogHistoryModal, formatStamp } from "@/components/work-log/work-log-history";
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
  const range = timer.endTime ? rangeMinutes(timer.startTime, timer.endTime) : null;
  return {
    ...emptyEntry(),
    clientId: clients.find((group) => group.name === timer.clientName)?.clientId ?? null,
    clientName: timer.clientName,
    projectId: timer.projectId,
    projectName: timer.projectName,
    taskId: timer.taskId,
    taskTitle: timer.taskTitle,
    sourceSessionId: timer.sessionId,
    description: timer.taskTitle,
    activityType: "WORK",
    // Same-day timers keep their clock times; otherwise the stored duration is used.
    timeMode: range ? "RANGE" : "DURATION",
    startTime: range ? timer.startTime : null,
    endTime: range ? timer.endTime : null,
    minutes: range ?? timer.minutes,
  };
}

export function WorkLogView({ initialDate, onDateChange }: { initialDate: string | null; onDateChange?: (date: string | null) => void }) {
  const { t, locale } = useI18n();
  const { business } = useBusinessContext();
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
    // An editable empty day starts with one blank row (blank rows are dropped on final save).
    const visible = rows.length || !next.editable ? rows : [emptyEntry()];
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

  useEffect(() => {
    if (!businessId) return;
    void fetchPickers(businessId).then((result) => {
      if (!result.ok) return;
      setClients(result.clients);
      setTasks(result.tasks);
    });
  }, [businessId]);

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

  function addEntry() {
    setRows([...entriesRef.current, emptyEntry()]);
  }

  function addTimer(timer: TimerSuggestion) {
    // A lone blank row is replaced instead of left above the timer row.
    const rows = entriesRef.current.filter((entry) => !isBlankEntry(entry));
    setRows([...rows, timerToEntry(timer, clients)]);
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
        <KpiCard label={t("workLog.reported")} value={formatHoursMinutes(reported)} hint={formatDurationWords(reported, wordsLocale)} icon={NotebookPen} />
        <KpiCard
          label={t("workLog.attendance")}
          value={formatHoursMinutes(attendanceMinutes)}
          hint={state.attendance.open
            ? t("workLog.attendanceOpen", { time: state.attendance.firstStart ?? "" })
            : state.attendance.firstStart
              ? `${state.attendance.firstStart}–${state.attendance.lastEnd ?? ""}`
              : t("workLog.noAttendance")}
          icon={Clock3}
          tone="info"
        />
        <KpiCard
          label={t("workLog.gap")}
          value={<GapValue gap={gap.gap} flagged={gap.flagged} />}
          hint={gap.gap > 0 ? t("workLog.gapUnreported") : gap.gap < 0 ? t("workLog.gapOver") : t("workLog.gapNone")}
          icon={Scale}
          tone={gap.flagged ? "default" : "success"}
        />
      </div>

      {byTarget.length ? (
        <div className="flex flex-wrap gap-2">
          {byTarget.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white px-3 py-1 text-xs text-slate-700">
              <span className="max-w-[14rem] truncate font-medium">{item.label}</span>
              <span className="tabular-nums text-slate-500">{formatHoursMinutes(item.minutes)}</span>
            </span>
          ))}
        </div>
      ) : null}

      {timers.length ? (
        <section className="rounded-2xl border border-sky-200 bg-sky-50 p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-700"><Timer className="h-4 w-4" /> {t("workLog.timersTitle")}</p>
          <div className="flex flex-wrap gap-2">
            {timers.map((timer) => {
              const source = state.timers.find((item) => item.sessionId === timer.id)!;
              return (
                <button
                  key={timer.id}
                  type="button"
                  onClick={() => addTimer(source)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-start text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                  <span className="font-medium">{source.taskTitle || "—"}</span>
                  <span className="text-slate-500 tabular-nums">{source.startTime}{source.endTime ? `–${source.endTime}` : ""} · {formatHoursMinutes(source.minutes)}</span>
                </button>
              );
            })}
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
            editable={editable}
            problem={problems[entry.id] ?? null}
            onChange={(patch) => updateEntry(entry.id, patch)}
            onRemove={() => removeEntry(entry.id)}
            onDuplicate={() => duplicateEntry(entry.id)}
          />
        )) : <EmptyState icon={NotebookPen} title={t("workLog.emptyDay")} />}
      </div>

      {editable ? (
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-white/95 p-3 shadow-[var(--shadow)] backdrop-blur sm:flex-row sm:items-center sm:justify-between lg:bottom-3">
          <div className="flex items-center gap-2">
            <GhostButton onClick={addEntry}><Plus className="h-4 w-4" /> {t("workLog.addRow")}</GhostButton>
            <SaveIndicator state={saveState} savedAt={savedAt} onRetry={() => void flush()} />
          </div>
          <div className="flex flex-col items-stretch gap-1 sm:items-end">
            {finalError ? <p className="text-xs font-medium text-red-600">{finalError}</p> : null}
            <PrimaryButton onClick={() => { void flush(); setConfirming(true); }}>
              <CheckCircle2 className="h-4 w-4" /> {t("workLog.finishDay")}
            </PrimaryButton>
          </div>
        </div>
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

"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardList, Trash2 } from "lucide-react";
import { CollaboratorAvatars } from "@/components/admin/employee-multi-select";
import { TaskFormModal, draftFromTask, emptyTaskDraft, taskDraftPayload, type TaskDraft } from "@/components/admin/task-form-modal";
import { Field, GhostButton, Modal, PageHeader, PrimaryButton, inputClass } from "@/components/admin/ui";
import { MonthField } from "@/components/ui/date-fields";
import { DateSortButton, TaskDateRangeFilter } from "@/components/tasks/task-date-range-filter";
import { FilterBar, FilterField } from "@/components/ui/filter-bar";
import { PaymentStatusBadge } from "@/components/tasks/payment-status-badge";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { ReviewBadge } from "@/components/tasks/review-badge";
import { RepeatTag } from "@/components/tasks/repeat-tag";
import { useUndoDone } from "@/components/tasks/undo-done";
import { undoTaskDone } from "@/lib/business/api";
import { canEditTaskTimes } from "@/lib/tasks/task-schedule";
import { isDoneOn } from "@/lib/tasks/recurrence";
import { TaskTypeTag } from "@/components/tasks/task-type-field";
import { useTaskTypeName, useTaskTypes } from "@/lib/tasks/task-types-client";
import { NO_TASK_TYPE, hasTaskType } from "@/lib/tasks/task-types";
import { isRepeating } from "@/lib/tasks/recurrence";
import { PaymentModal } from "@/components/tasks/payment-modal";
import { PriceModal } from "@/components/tasks/price-modal";
import { TaskDetailDrawer } from "@/components/tasks/task-detail-drawer";
import { TaskWorkCard } from "@/components/tasks/task-work-card";
import { TaskTimeCell } from "@/components/tasks/task-time";
import { taskTableDateLabel } from "@/lib/tasks/task-schedule";
import { ClientTypeTags } from "@/components/tasks/client-picker";
import { clientTypesOf } from "@/lib/clients/client-types";
import { formatIls, money } from "@/lib/finance/money";
import { confirmDelete as askDelete } from "@/components/ui/confirm-delete";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { changeBusinessTaskStatus, decideBusinessTask, mutateBusiness, saveBusinessTask, taskMutationMessage } from "@/lib/admin/api";
import { TaskStatusPicker } from "@/components/tasks/task-inline-fields";
import { employeeName, projectName, useBusinessCatalog } from "@/lib/admin/catalog";
import {
  taskMatchesCompletedMonthFilter,
  taskMatchesTodoFilter,
} from "@/lib/admin/dashboard-summary";
import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import { labelOf } from "@/lib/admin/labels";
import { statusDefinitionName } from "@/lib/admin/task-status-label";
import { filterStatusChips, taskMatchesStatusFilter } from "@/lib/admin/task-status-resolve";
import { employeeCanChangeWorkStatus } from "@/lib/admin/task-status-access";
import { isEmployeeOnTask, taskParticipantIds } from "@/lib/admin/task-team";
import { taskMatchesDateFilters } from "@/lib/admin/task-date-filter";
import { DEFAULT_DATE_SORT, readDateRange, readDateSort, sortTasksByDate, type DateSortDir } from "@/lib/tasks/task-sort-range";
import { isArchivedTaskStatus, isOverdue, isTaskWorkDone } from "@/lib/admin/time";
import { listDeletedBusinessTasks } from "@/lib/data/tasks";
import { todayInTimeZone } from "@/lib/dates/format";
import { startTask, finishTask } from "@/lib/tasks/actions";
import { displayTaskStatus, isDoneTaskStatus, isPendingApproval, type Task, type TaskStatus } from "@/types/task";

type TabId = "all" | "mine" | "shared" | "approval" | "review" | "progress" | "overdue" | "done" | "deleted";

export function TasksManageView() {
  const { t, locale } = useI18n();
  const { user, business, membership, permissions } = useBusinessContext();
  const membershipEmployeeId = membership?.employeeId ?? null;
  const canManage = permissions.includes("tasks.edit") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const { types: taskTypes } = useTaskTypes(business?.id);
  const typeName = useTaskTypeName(business?.id);
  // "סומן כבוצע היום" + "ביטול" for 10 seconds after any "בוצע" on this page.
  const undoDone = useUndoDone(business?.id, () => reload({ silent: true }));
  const today = todayInTimeZone(business?.timezone);
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [employeeId, setEmployeeId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [typeFilter, setTypeFilter] = useState(searchParams.get("type") ?? "");
  const [dateFrom, setDateFrom] = useState(searchParams.get("dateFrom") ?? "");
  const [dateTo, setDateTo] = useState(searchParams.get("dateTo") ?? "");
  const [monthYear, setMonthYear] = useState(searchParams.get("monthYear") ?? "");
  // Sort by date: new → old by default; kept in the URL while browsing (not stored anywhere).
  const [sortDir, setSortDir] = useState<DateSortDir>(readDateSort(searchParams.get("sort")));
  const [dueFilter] = useState(searchParams.get("filter") ?? "");
  const [completedMonth] = useState(searchParams.get("completedMonth") ?? "");
  const [tab, setTab] = useState<TabId>(searchParams.get("tab") as TabId || (searchParams.get("filter") === "overdue" ? "overdue" : canManage ? "all" : "mine"));
  const [draft, setDraft] = useState<TaskDraft | null>(searchParams.get("new") === "1" ? emptyTaskDraft(today) : null);
  const [details, setDetails] = useState<Task | null>(null);
  const [openChat, setOpenChat] = useState(searchParams.get("chat") === "1");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [patches, setPatches] = useState<Record<string, Partial<Task>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState("");
  const [statusChip, setStatusChip] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkProjectOpen, setBulkProjectOpen] = useState(false);
  const [bulkProjectId, setBulkProjectId] = useState("");
  const [moreFilters, setMoreFilters] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const canViewFinance = canManage || permissions.includes("finance.view") || permissions.includes("finance.receivePayment") || permissions.includes("finance.setPrice");
  const canReceivePayment = permissions.includes("finance.receivePayment") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canSetPrice = permissions.includes("finance.setPrice") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canDelete = permissions.includes("tasks.delete") || membership?.role === "BUSINESS_OWNER";
  const canCreateTask = permissions.includes("tasks.create") || membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canRestore = membership?.role === "BUSINESS_OWNER";
  const canSelectFinance = canSetPrice || canReceivePayment;
  const canSelectRows = canManage || canSelectFinance || canDelete;

  function canDeleteTaskRow(task: { createdByUserId: string }) {
    return canDelete || (canCreateTask && task.createdByUserId === user.id);
  }
  const [deletedTasks, setDeletedTasks] = useState<Task[]>([]);
  const [deletedLoading, setDeletedLoading] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Keep the sort and the date range in the URL (replace, no new history entry), so a refresh / back keeps them.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const set = (key: string, value: string) => (value ? params.set(key, value) : params.delete(key));
    set("sort", sortDir === DEFAULT_DATE_SORT ? "" : sortDir);
    set("dateFrom", dateFrom);
    set("dateTo", dateTo);
    const next = params.toString();
    if (next === window.location.search.replace(/^\?/, "")) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`);
  }, [sortDir, dateFrom, dateTo]);

  // Only the taskId itself: the sort / date range also change the URL and must not reopen a closed task.
  const taskIdParam = searchParams.get("taskId");
  useEffect(() => {
    const id = taskIdParam;
    if (!id || !data.tasks.length) return;
    const found = tasks.find((task) => task.id === id);
    if (found) setDetails(found);
  }, [data.tasks, taskIdParam]);

  useEffect(() => {
    if (tab !== "deleted" || !canRestore || !business?.id) return;
    let active = true;
    setDeletedLoading(true);
    void listDeletedBusinessTasks(business.id).then((result) => {
      if (!active) return;
      setDeletedTasks(result.data);
      setDeletedLoading(false);
    });
    return () => {
      active = false;
    };
  }, [tab, canRestore, business?.id, data.tasks]);

  const pendingCount = data.tasks.filter((task) => isPendingApproval(task.status)).length;
  const reviewCount = data.tasks.filter((task) => task.needsManagerReview && task.status !== "ARCHIVED").length;
  const tasks = useMemo(
    () => data.tasks.map((task) => (patches[task.id] ? { ...task, ...patches[task.id] } : task)),
    [data.tasks, patches],
  );

  const rows = useMemo(() => {
    if (tab === "deleted") {
      return sortTasksByDate(deletedTasks.filter((task) => {
        if (query && !`${task.title} ${task.description}`.includes(query)) return false;
        return true;
      }), sortDir, today);
    }
    return sortTasksByDate(tasks.filter((task) => {
      if (isTaskSoftDeleted(task)) return false;
      const mine = isEmployeeOnTask(task, membershipEmployeeId) || task.createdByUserId === user.id;
      const shared = taskParticipantIds(task).length > 1;
      if (tab === "mine" && !mine) return false;
      if (tab === "shared" && !shared) return false;
      if (tab === "approval" && !isPendingApproval(task.status)) return false;
      if (tab === "review" && !task.needsManagerReview) return false;
      if (tab === "progress" && task.status !== "IN_PROGRESS") return false;
      if (tab === "overdue" && !isOverdue(task, today, data.taskStatuses)) return false;
      if (tab === "done" && task.status !== "COMPLETED" && task.status !== "DONE") return false;
      if (tab === "all" && isPendingApproval(task.status) && !canManage) return false;
      if (tab !== "approval" && tab !== "all" && isPendingApproval(task.status) && task.createdByUserId !== user.id) return false;
      if (!canManage && tab !== "approval" && isArchivedTaskStatus(task.status)) return false;
      if (query && !task.title.includes(query) && !task.description.includes(query)) return false;
      if (statusChip && !taskMatchesStatusFilter(task, statusChip, data.taskStatuses)) return false;
      if (status && task.status !== status) return false;
      if (employeeId && !isEmployeeOnTask(task, employeeId)) return false;
      if (projectId && task.projectId !== projectId) return false;
      if (typeFilter && (typeFilter === NO_TASK_TYPE ? hasTaskType(task.taskType) : task.taskType !== typeFilter)) return false;
      if (!taskMatchesDateFilters(task, { dateFrom, dateTo, monthYear })) return false;
      if (dueFilter === "overdue" && !isOverdue(task, today, data.taskStatuses)) return false;
      if (dueFilter === "dueToday" && task.dueDate !== today) return false;
      if (dueFilter === "todo" && !taskMatchesTodoFilter(task)) return false;
      if (completedMonth) {
        if (!isTaskWorkDone(task, data.taskStatuses)) return false;
        if (!taskMatchesCompletedMonthFilter(task, completedMonth, data.taskStatuses)) return false;
      }
      if (paymentStatus && task.paymentStatus !== paymentStatus) return false;
      if (minPrice && (task.priceBeforeVat ?? -1) < Number(minPrice)) return false;
      if (maxPrice && (task.priceBeforeVat ?? Number.POSITIVE_INFINITY) > Number(maxPrice)) return false;
      return true;
    }), sortDir, today);
  }, [canManage, completedMonth, data.taskStatuses, dateFrom, dateTo, deletedTasks, dueFilter, employeeId, maxPrice, membershipEmployeeId, minPrice, monthYear, paymentStatus, projectId, query, sortDir, status, statusChip, tab, tasks, today, typeFilter, user.id]);
  const dateRangeActive = readDateRange(dateFrom, dateTo).active;
  const toggleSort = () => setSortDir((dir) => (dir === "desc" ? "asc" : "desc"));

  const selectedTasks = rows.filter((task) => selected.includes(task.id));
  const selectedUnpriced = selectedTasks.filter((task) => task.priceIncludingVat === null);
  const selectedPayable = selectedTasks.filter((task) => task.priceIncludingVat !== null && (task.balanceDue ?? 0) > 0);
  const selectedDue = money(selectedPayable.reduce((sum, task) => sum + (task.balanceDue ?? 0), 0));
  const financeSummary = {
    due: money(rows.reduce((sum, task) => sum + (task.priceIncludingVat ?? 0), 0)),
    paid: money(rows.reduce((sum, task) => sum + task.paidAmount, 0)),
    balance: money(rows.reduce((sum, task) => sum + (task.balanceDue ?? 0), 0)),
  };

  function toggleAll(checked: boolean) {
    setSelected(checked ? rows.map((task) => task.id) : []);
  }

  function deleteErrorMessage(code: string) {
    if (code === "FORBIDDEN") return t("tasks.forbidden");
    if (code === "TASK_HAS_PAYMENTS") return t("tasks.hasPayments");
    if (code === "TASK_HAS_WORK_HOURS") return t("tasks.hasWorkHours");
    if (code === "TASK_HAS_DOCUMENTS") return t("tasks.hasDocuments");
    if (code === "TASK_IN_USE") return t("tasks.inUse");
    return t("tasks.network");
  }

  /** Asks first (the shared delete confirmation); deleted tasks can be restored by a manager. */
  async function requestDelete(deleteTarget: Task | "bulk") {
    if (!business?.id) return;
    if (deleteTarget === "bulk" && !selected.length) return;
    const name = deleteTarget === "bulk" ? t("confirmDelete.selectedTasks", { count: String(selected.length) }) : deleteTarget.title;
    if (!(await askDelete(name, { message: t("confirmDelete.taskBody", { name }) }))) return;
    setBusy(true);
    try {
      if (deleteTarget === "bulk") {
        const result = await mutateBusiness({
          businessId: business.id,
          action: "deleteTasks",
          ids: selected,
        });
        const skipped = Array.isArray((result as { skipped?: unknown }).skipped)
          ? (result as { skipped: unknown[] }).skipped
          : [];
        setSelected([]);
        setToast(skipped.length ? t("tasks.bulkPartial") : t("tasks.deleted"));
      } else {
        await mutateBusiness({ businessId: business.id, action: "deleteTask", id: deleteTarget.id });
        if (details?.id === deleteTarget.id) setDetails(null);
        setToast(t("tasks.deleted"));
      }
      await reload({ silent: true });
    } catch (error) {
      setToast(deleteErrorMessage(error instanceof Error ? error.message : "NETWORK"));
    } finally {
      setBusy(false);
    }
  }

  async function restoreDeleted(task: Task) {
    if (!business?.id || !canRestore) return;
    setBusy(true);
    try {
      await mutateBusiness({ businessId: business.id, action: "restoreTask", id: task.id });
      setDeletedTasks((current) => current.filter((item) => item.id !== task.id));
      setToast(t("tasks.restored"));
      await reload({ silent: true });
    } catch (error) {
      setToast(deleteErrorMessage(error instanceof Error ? error.message : "NETWORK"));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner label={t("common.loading")} />;

  async function save(next: TaskDraft) {
    if (!business?.id || !next.title.trim()) return { ok: false as const };
    setBusy(true);
    setFormError(null);
    setDraft(next);
    const result = await saveBusinessTask({
      businessId: business.id,
      id: next.id,
      data: taskDraftPayload(next),
    });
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

  async function run(action: string, task: Task, extra?: Record<string, unknown>) {
    if (!business?.id) return;
    setBusy(true);
    try {
      if (action === "start") await startTask(business.id, task.id);
      else if (action === "finish") {
        const wasDone = doneNow(task);
        await finishTask(business.id, task.id);
        if (!wasDone) undoDone.show(task.id);
      }
      else await mutateBusiness({ businessId: business.id, action, id: task.id, data: extra });
      await reload({ silent: true });
    } catch (error) {
      const code = error instanceof Error ? error.message : "NETWORK";
      setToast(code === "FORBIDDEN" ? t("tasks.forbidden") : t("tasks.network"));
    } finally {
      setBusy(false);
    }
  }

  function patchTask(id: string, patch: Partial<Task> | null) {
    setPatches((current) => {
      if (!patch) {
        const next = { ...current };
        delete next[id];
        return next;
      }
      return { ...current, [id]: { ...current[id], ...patch } };
    });
  }

  /** Who may undo "בוצע": whoever may mark it — managers/owners, the creator, the doers. */
  function canUndoDone(task: Task) {
    return canEditTaskTimes({ uid: user.id, employeeId: membershipEmployeeId, canManage }, task);
  }

  /** Was this task (today, for a repeating one) already marked done? */
  function doneNow(task: Task) {
    return isRepeating(task.repeat) ? isDoneOn(task.occurrenceDone, today) : isDoneTaskStatus(task.status);
  }

  async function undoFromTag(task: Task) {
    if (!business?.id) return;
    const result = await undoTaskDone({ businessId: business.id, id: task.id });
    if (!result.ok) {
      setToast(taskMutationMessage(result.error, t));
      return;
    }
    await reload({ silent: true });
  }

  function canChangeStatus(task: Task) {
    if (isPendingApproval(task.status)) return canManage;
    if (canManage) return true;
    return employeeCanChangeWorkStatus(task, user.id, membershipEmployeeId);
  }

  async function changeStatus(task: Task, status: TaskStatus, statusId?: string) {
    if (!business?.id) return;
    const previous = { status: task.status, statusId: task.statusId, completedAt: task.completedAt, completedByUserId: task.completedByUserId, completedDate: task.completedDate };
    const done = isDoneTaskStatus(status);
    patchTask(task.id, {
      status,
      statusId: statusId ?? task.statusId,
      completedAt: done && !isDoneTaskStatus(task.status) ? new Date() : done ? task.completedAt : null,
      completedByUserId: done && !isDoneTaskStatus(task.status) ? user.id : done ? task.completedByUserId : null,
      completedDate: done ? today : null,
    });
    setBusyId(task.id);
    const wasDone = doneNow(task);
    const result = await changeBusinessTaskStatus({ businessId: business.id, id: task.id, status, statusId });
    setBusyId(null);
    if (!result.ok) {
      patchTask(task.id, previous);
      setToast(taskMutationMessage(result.error, t));
      return;
    }
    await reload({ silent: true });
    patchTask(task.id, null);
    if (done && !wasDone) undoDone.show(task.id);
  }

  async function decideStatus(task: Task, action: "approve" | "reject") {
    if (!business?.id) return;
    const previous = { status: task.status };
    patchTask(task.id, { status: action === "approve" ? "TODO" : "REJECTED" });
    setBusyId(task.id);
    const result = await decideBusinessTask({ businessId: business.id, id: task.id, action });
    setBusyId(null);
    if (!result.ok) {
      patchTask(task.id, previous);
      setToast(taskMutationMessage(result.error, t));
      return;
    }
    await reload({ silent: true });
    patchTask(task.id, null);
  }

  async function applyBulkStatus(statusId: string) {
    const def = data.taskStatuses.find((item) => item.id === statusId);
    if (!def) return;
    const logical = def.id === "PENDING_APPROVAL" ? "PENDING_APPROVAL" : def.type === "COMPLETED" ? "COMPLETED" : def.type === "CANCELLED" ? "CANCELLED" : def.type === "IN_PROGRESS" ? "IN_PROGRESS" : def.type === "WAITING" ? "WAITING" : "TODO";
    for (const task of selectedTasks) {
      if (!canChangeStatus(task)) continue;
      await changeStatus(task, logical, def.id);
    }
    setBulkStatusOpen(false);
    setSelected([]);
  }

  async function applyBulkProject() {
    if (!business?.id || !bulkProjectId) return;
    for (const task of selectedTasks) {
      if (!canManage) continue;
      const result = await saveBusinessTask({
        businessId: business.id,
        id: task.id,
        data: {
          ...taskDraftPayload(draftFromTask(task, today)),
          projectId: bulkProjectId,
          status: isPendingApproval(task.status)
            ? "PENDING_APPROVAL"
            : task.status === "REJECTED"
              ? "REJECTED"
              : isDoneTaskStatus(task.status)
                ? "DONE"
                : displayTaskStatus(task.status),
        },
      });
      if (!result.ok) setToast(taskMutationMessage(result.error, t));
    }
    await reload({ silent: true });
    setBulkProjectOpen(false);
    setSelected([]);
  }

  const statusChips = filterStatusChips(data.taskStatuses);
  const visibleChips = statusChips.slice(0, 5);
  const extraChips = statusChips.slice(5);

  const tabs: Array<{ id: TabId; label: string; hidden?: boolean; badge?: number }> = canManage
    ? [
      { id: "all", label: t("work.allTasksTitle") },
      { id: "mine", label: t("work.myTasks") },
      { id: "approval", label: t("work.kpiPending"), badge: pendingCount },
      { id: "review", label: t("review.pending"), badge: reviewCount, hidden: !reviewCount && tab !== "review" },
      { id: "progress", label: t("status.IN_PROGRESS") },
      { id: "overdue", label: t("status.OVERDUE") },
      { id: "done", label: t("work.filterDone") },
      ...(canRestore ? [{ id: "deleted" as const, label: t("tasks.deletedTab") }] : []),
    ]
    : [
      { id: "mine", label: t("work.myTasks") },
      { id: "shared", label: t("work.sharedTasks") },
      { id: "approval", label: t("work.kpiPending") },
      { id: "done", label: t("work.filterDone") },
    ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={canManage ? t("work.taskControl") : t("work.myTasks")}
        subtitle={canManage ? t("work.taskControlSubtitle") : t("work.myTasksSubtitle")}
        actions={<PrimaryButton onClick={() => setDraft(emptyTaskDraft(today))}>{t("work.newTaskFull")}</PrimaryButton>}
      />

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.filter((item) => !item.hidden).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm ${tab === item.id ? "bg-[#0F172A] text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
          >
            {item.label}
            {item.badge ? <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-semibold text-amber-950">{item.badge}</span> : null}
          </button>
        ))}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          onClick={() => setStatusChip("")}
          className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-sm ${!statusChip ? "bg-[var(--brand-primary)] text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
        >
          {t("common.all")}
        </button>
        {visibleChips.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStatusChip(item.id)}
            className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-sm ${statusChip === item.id ? "bg-[var(--brand-primary)] text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
          >
            {statusDefinitionName(item, locale)}
          </button>
        ))}
        {extraChips.length ? (
          <select
            className="rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-slate-200"
            value={extraChips.some((item) => item.id === statusChip) ? statusChip : ""}
            onChange={(event) => setStatusChip(event.target.value)}
          >
            <option value="">{t("work.moreActions")} ▾</option>
            {extraChips.map((item) => <option key={item.id} value={item.id}>{statusDefinitionName(item, locale)}</option>)}
          </select>
        ) : null}
      </div>

      <FilterBar
        testId="tasks-filters"
        activeCount={[query, employeeId, projectId, typeFilter, status, dateRangeActive, monthYear, paymentStatus, minPrice, maxPrice].filter(Boolean).length}
        onClear={() => {
          setQuery("");
          setEmployeeId("");
          setProjectId("");
          setTypeFilter("");
          setStatus("");
          setDateFrom("");
          setDateTo("");
          setMonthYear("");
          setPaymentStatus("");
          setMinPrice("");
          setMaxPrice("");
        }}
      >
        <FilterField label={t("filters.search")} wide>
          <input className={inputClass} placeholder={t("common.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
        </FilterField>
        {canManage ? (
          <FilterField label={t("common.employee")}>
            <select className={inputClass} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
              <option value="">{t("common.all")}</option>
              {data.employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          </FilterField>
        ) : null}
        <FilterField label={t("common.project")}>
          <select className={inputClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">{t("common.all")}</option>
            {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </FilterField>
        <FilterField label={t("work.taskType")}>
          <select className={inputClass} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} data-testid="tasks-type-filter">
            <option value="">{t("common.all")}</option>
            {taskTypes.map((item) => <option key={item.id} value={item.id}>{typeName(item.id)}{item.active ? "" : ` (${t("taskTypes.off")})`}</option>)}
            <option value={NO_TASK_TYPE}>{t("taskTypes.none")}</option>
          </select>
        </FilterField>
        <FilterField label={t("common.status")}>
          <select className={inputClass} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t("common.all")}</option>
            {["PENDING_APPROVAL", "TODO", "IN_PROGRESS", "WAITING", "COMPLETED", "REJECTED", "ARCHIVED"].map((item) => (
              <option key={item} value={item}>{labelOf(item)}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label={t("work.pickMonthYear")}>
          <MonthField clearable today={today} value={monthYear} onChange={setMonthYear} testId="tasks-month" />
        </FilterField>
        <TaskDateRangeFilter
          from={dateFrom}
          to={dateTo}
          today={today}
          testId="tasks-range"
          onChange={(range) => {
            setDateFrom(range.from);
            setDateTo(range.to);
          }}
        />
        {canViewFinance ? (
          <div className="flex items-end">
            <button type="button" className="h-11 text-sm text-slate-600 underline" onClick={() => setMoreFilters((open) => !open)}>
              {t("work.moreFilters")}
            </button>
          </div>
        ) : null}
      </FilterBar>

      {canViewFinance && moreFilters ? (
        <div className="grid gap-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-3 md:grid-cols-3">
          <select className={inputClass} value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}>
            <option value="">{t("work.paymentStatus")}</option>
            <option value="UNPAID">{t("status.UNPAID")}</option>
            <option value="PARTIALLY_PAID">{t("status.PARTIALLY_PAID")}</option>
            <option value="PAID">{t("status.PAID")}</option>
          </select>
          <input className={inputClass} inputMode="decimal" placeholder={t("work.priceFrom")} value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
          <input className={inputClass} inputMode="decimal" placeholder={t("work.priceTo")} value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
        </div>
      ) : null}

      {canViewFinance && canManage ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{t("work.dueAmount")}</p>
            <p className="text-lg font-semibold">{formatIls(financeSummary.due)}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{t("work.received")}</p>
            <p className="text-lg font-semibold">{formatIls(financeSummary.paid)}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{t("work.balance")}</p>
            <p className="text-lg font-semibold">{formatIls(financeSummary.balance)}</p>
          </div>
        </div>
      ) : null}

      {selected.length ? (
        <div className="hidden items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 md:flex">
          <div>
            <p className="text-sm font-medium">{t("work.selectedCount", { count: String(selected.length) })}</p>
            {selectedUnpriced.length && canReceivePayment ? (
              <p className="text-xs text-amber-700">{t("work.priceBeforePay")}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab !== "deleted" && canManage ? <GhostButton onClick={() => setBulkStatusOpen(true)}>{t("work.changeStatusBulk")}</GhostButton> : null}
            {tab !== "deleted" && canManage ? <GhostButton onClick={() => setBulkProjectOpen(true)}>{t("work.bulkAssignProject")}</GhostButton> : null}
            {tab !== "deleted" && canSetPrice ? <GhostButton onClick={() => setPriceOpen(true)}>{t("work.setAmount")}</GhostButton> : null}
            {tab !== "deleted" && canReceivePayment ? (
              <PrimaryButton disabled={!selectedPayable.length} onClick={() => setPaymentOpen(true)}>{t("work.receivePayment")}</PrimaryButton>
            ) : null}
            {tab !== "deleted" && canDelete ? (
              <GhostButton onClick={() => void requestDelete("bulk")}>
                <span className="inline-flex items-center gap-1 text-rose-700"><Trash2 className="h-3.5 w-3.5" />{t("tasks.deleteSelected")}</span>
              </GhostButton>
            ) : null}
            <div className="relative">
              <GhostButton onClick={() => setMoreOpen((open) => !open)}>{t("work.moreActions")} ⋯</GhostButton>
              {moreOpen ? (
                <div className="absolute end-0 z-20 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                  {tab !== "deleted" && canDelete ? (
                    <button type="button" className="block w-full rounded-lg px-3 py-2 text-start text-sm text-rose-700 hover:bg-rose-50" onClick={() => { setMoreOpen(false); void requestDelete("bulk"); }}>{t("tasks.deleteSelected")}</button>
                  ) : null}
                  <button type="button" className="block w-full rounded-lg px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => { setSelected([]); setMoreOpen(false); }}>{t("work.clearSelection")}</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {rows.length ? (
        <>
          <div className="flex justify-end md:hidden">
            <DateSortButton
              dir={sortDir}
              onToggle={toggleSort}
              label={sortDir === "desc" ? t("tasksSort.newest") : t("tasksSort.oldest")}
              testId="tasks-sort-mobile"
              className="h-9 rounded-full bg-white px-3 text-xs font-medium text-slate-600 ring-1 ring-slate-200"
            />
          </div>
          <div className="grid gap-3 md:hidden">
            {rows.map((task) => (
              <div key={task.id} className="grid gap-1">
              {task.needsManagerReview && business?.id ? (
                <ReviewBadge businessId={business.id} kind="task" id={task.id} canApprove={canManage} onApproved={() => patchTask(task.id, { needsManagerReview: false })} />
              ) : null}
              <TaskWorkCard
                task={task}
                clientTypes={clientTypesOf(data.clients, task)}
                employees={data.employees}
                departments={data.departments}
                today={today}
                onOpen={() => { setDetails(task); setOpenChat(false); }}
                statuses={data.taskStatuses}
                selectable={canSelectRows}
                selected={selected.includes(task.id)}
                onToggle={() => setSelected((current) => current.includes(task.id) ? current.filter((id) => id !== task.id) : [...current, task.id])}
                canPay={canReceivePayment}
                canSetPrice={canSetPrice}
                showFinance={canViewFinance}
                onPay={() => { setSelected([task.id]); setPaymentOpen(true); }}
                onSetPrice={() => { setSelected([task.id]); setPriceOpen(true); }}
                canManage={canManage}
                canChangeStatus={canChangeStatus(task)}
                onUndoDone={canUndoDone(task) ? () => undoFromTag(task) : undefined}
                canEditTimes={tab !== "deleted" && canUndoDone(task)}
                onTimesSaved={() => void reload({ silent: true })}
                statusBusy={busyId === task.id}
                onStatus={(status, statusId) => void changeStatus(task, status, statusId)}
                onDecide={(action) => void decideStatus(task, action)}
              />
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
            <table className="min-w-[1080px] w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-start text-xs text-slate-500">
                <tr>
                  {canSelectRows ? (
                    <th className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={rows.length > 0 && selected.length === rows.length}
                        onChange={(event) => toggleAll(event.target.checked)}
                        aria-label={t("work.selectAll")}
                      />
                    </th>
                  ) : null}
                  {[t("work.task"), t("common.project"), t("work.participants"), t("work.dateColumn"), t("work.time"), t("common.status"), ...(canViewFinance ? [t("work.paymentStatus")] : []), t("common.actions")].map((item) => (
                    item === t("work.dateColumn") ? (
                      <th key={item} className="px-3 py-3 font-medium" aria-sort={sortDir === "desc" ? "descending" : "ascending"}>
                        <DateSortButton dir={sortDir} onToggle={toggleSort} label={item} testId="tasks-sort-date" className="font-medium text-slate-600 hover:text-slate-900" />
                      </th>
                    ) : (
                      <th key={item} className="px-3 py-3 font-medium">{item}</th>
                    )
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((task) => {
                  return (
                    <tr key={task.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                      {canSelectRows ? (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selected.includes(task.id)}
                            onChange={() => setSelected((current) => current.includes(task.id) ? current.filter((id) => id !== task.id) : [...current, task.id])}
                          />
                        </td>
                      ) : null}
                      <td className="px-3 py-3">
                        <button type="button" className="text-start" onClick={() => { setDetails(task); setOpenChat(false); }}>
                          <p className="font-medium">{task.title}</p>
                          {task.clientName ? (
                            <p className="flex flex-wrap items-center gap-1 text-xs text-slate-500">{task.clientName}<ClientTypeTags types={clientTypesOf(data.clients, task)} /></p>
                          ) : null}
                        </button>
                        <span className="flex flex-wrap items-center gap-1">
                          <TaskTypeTag businessId={business?.id} id={task.taskType} />
                          <RepeatTag task={task} today={today} onUndo={canUndoDone(task) ? () => undoFromTag(task) : undefined} />
                        </span>
                        {task.needsManagerReview && business?.id ? (
                          <div className="mt-1">
                            <ReviewBadge businessId={business.id} kind="task" id={task.id} canApprove={canManage} onApproved={() => patchTask(task.id, { needsManagerReview: false })} />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">{projectName(data.projects, task.projectId)}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span>{employeeName(data.employees, task.assigneeId)}</span>
                          <CollaboratorAvatars employees={data.employees} ids={task.collaboratorIds} />
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap"><bdi dir="ltr" className="tabular-nums">{taskTableDateLabel(task, today)}</bdi></td>
                      <td className="px-3 py-3">
                        <TaskTimeCell
                          task={task}
                          day={today}
                          today={today}
                          businessId={business?.id}
                          canEdit={tab !== "deleted" && canUndoDone(task)}
                          onSaved={() => void reload({ silent: true })}
                        />
                      </td>
                      <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                        <TaskStatusPicker
                          task={task}
                          today={today}
                          statuses={data.taskStatuses}
                          canManage={canManage}
                          canChange={canChangeStatus(task)}
                          busy={busyId === task.id}
                          onStatus={(status, statusId) => void changeStatus(task, status, statusId)}
                          onDecide={(action) => void decideStatus(task, action)}
                        />
                      </td>
                      {canViewFinance ? (
                        <td className="px-3 py-3">
                          <PaymentStatusBadge status={task.paymentStatus} />
                        </td>
                      ) : null}
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <GhostButton onClick={() => { setDetails(task); setOpenChat(false); }}>{t("work.taskDetails")}</GhostButton>
                          {canReceivePayment && task.priceIncludingVat !== null && (task.balanceDue ?? 0) > 0 ? (
                            <GhostButton onClick={() => { setSelected([task.id]); setPaymentOpen(true); }}>{t("work.receivePayment")}</GhostButton>
                          ) : null}
                          {tab === "deleted" && canRestore ? (
                            <GhostButton disabled={busy} onClick={() => void restoreDeleted(task)}>{t("tasks.restore")}</GhostButton>
                          ) : null}
                          {tab !== "deleted" && (canManage || task.createdByUserId === user.id) ? (
                            <GhostButton onClick={() => setDraft(draftFromTask(task, today))}>{t("common.edit")}</GhostButton>
                          ) : null}
                          {tab !== "deleted" && canManage && !isPendingApproval(task.status) ? (
                            <>
                              <GhostButton disabled={busy} onClick={() => void run("start", task)}>{t("tasks.start")}</GhostButton>
                              <GhostButton disabled={busy} onClick={() => void run("finish", task)}>{t("tasks.finish")}</GhostButton>
                            </>
                          ) : null}
                          {tab !== "deleted" && canDeleteTaskRow(task) ? (
                            <GhostButton disabled={busy} onClick={() => void requestDelete(task)}>
                              <span className="inline-flex items-center gap-1 text-rose-700"><Trash2 className="h-3.5 w-3.5" />{t("common.delete")}</span>
                            </GhostButton>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : tab === "deleted" ? (
        <EmptyState icon={ClipboardList} title={deletedLoading ? t("common.loading") : t("tasks.noDeleted")} />
      ) : (
        <EmptyState icon={ClipboardList} title={t("work.noTasks")} action={<PrimaryButton onClick={() => setDraft(emptyTaskDraft(today))}>{t("work.createTask")}</PrimaryButton>} />
      )}

      {selected.length && tab !== "deleted" ? (
        <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 border-t border-slate-200 bg-white px-3 py-3 shadow-lg md:hidden">
          <p className="mb-2 text-sm font-medium">{t("work.selectedCount", { count: String(selected.length) })} · {formatIls(selectedDue)}</p>
          <div className="flex flex-wrap gap-2">
            {canManage ? <GhostButton onClick={() => setBulkStatusOpen(true)}>{t("work.changeStatusBulk")}</GhostButton> : null}
            {canSetPrice ? <GhostButton onClick={() => setPriceOpen(true)}>{t("work.setAmount")}</GhostButton> : null}
            {canReceivePayment ? <PrimaryButton disabled={!selectedPayable.length} onClick={() => setPaymentOpen(true)}>{t("work.receivePayment")}</PrimaryButton> : null}
            {canDelete ? (
              <GhostButton onClick={() => void requestDelete("bulk")}>
                <span className="inline-flex items-center gap-1 text-rose-700"><Trash2 className="h-3.5 w-3.5" />{t("common.delete")}</span>
              </GhostButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {undoDone.toast}

      {toast ? (
        <div className="fixed bottom-24 start-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm text-white shadow-lg lg:bottom-8">
          {toast}
        </div>
      ) : null}

      {details && business?.id ? (
        <TaskDetailDrawer
          task={tasks.find((item) => item.id === details.id) ?? details}
          employees={data.employees}
          departments={data.departments}
          projects={data.projects}
          canManage={canManage}
          canViewFinance={permissions.includes("finance.view")}
          canSetPrice={canSetPrice}
          clientTypes={clientTypesOf(data.clients, tasks.find((item) => item.id === details.id) ?? details)}
          currentUserId={user.id}
          today={today}
          canReceivePayment={canReceivePayment}
          vatRate={data.settings.vatRate}
          canChat
          businessId={business.id}
          currentEmployeeId={membershipEmployeeId}
          openChat={openChat}
          onClose={() => { setDetails(null); setOpenChat(false); }}
          onChanged={() => void reload({ silent: true })}
        />
      ) : null}

      {draft && business?.id ? (
        <TaskFormModal
          draft={draft}
          onChange={setDraft}
          onClose={() => { setDraft(null); setFormError(null); }}
          onSave={(next) => save(next)}
          onSaved={() => {
            setDraft(null);
            setToast(t("tasks.saved"));
            void reload({ silent: true });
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
          canEditTeam={canManage || canCreateTask}
          canCreateProject={permissions.includes("projects.manage") || membership?.role === "BUSINESS_OWNER"}
          canCreateDepartment={false}
          canSetPrice={canSetPrice}
          showDepartment={false}
          excludeEmployeeIds={!canManage && membershipEmployeeId ? [membershipEmployeeId] : []}
          vatRate={data.settings.vatRate}
          onCatalogRefresh={() => reload({ silent: true })}
          error={formError}
        />
      ) : null}

      {priceOpen && business?.id && selectedTasks.length ? (
        <PriceModal
          tasks={selectedTasks.length ? selectedTasks : []}
          businessId={business.id}
          vatRate={data.settings.vatRate}
          onClose={() => setPriceOpen(false)}
          onSaved={() => {
            setPriceOpen(false);
            setToast(t("work.amountSaved"));
            void reload({ silent: true });
          }}
        />
      ) : null}

      {bulkStatusOpen ? (
        <Modal title={t("work.changeStatusBulk")} onClose={() => setBulkStatusOpen(false)}>
          <div className="grid gap-1">
            {filterStatusChips(data.taskStatuses).filter((item) => item.id !== "PENDING_APPROVAL").map((item) => (
              <button
                key={item.id}
                type="button"
                className="rounded-xl px-3 py-2 text-start text-sm hover:bg-slate-50"
                onClick={() => void applyBulkStatus(item.id)}
              >
                {statusDefinitionName(item, locale)}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}

      {bulkProjectOpen ? (
        <Modal title={t("work.bulkAssignProject")} onClose={() => setBulkProjectOpen(false)}>
          <Field label={t("common.project")}>
            <select className={inputClass} value={bulkProjectId} onChange={(event) => setBulkProjectId(event.target.value)}>
              <option value="">{t("work.pickProject")}</option>
              {data.projects.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>
          <div className="mt-4 flex justify-end gap-2">
            <GhostButton onClick={() => setBulkProjectOpen(false)}>{t("common.cancel")}</GhostButton>
            <PrimaryButton disabled={!bulkProjectId} onClick={() => void applyBulkProject()}>{t("common.save")}</PrimaryButton>
          </div>
        </Modal>
      ) : null}

      {paymentOpen && business?.id ? (
        <PaymentModal
          tasks={selectedTasks}
          businessId={business.id}
          defaultDate={today}
          projects={data.projects}
          onClose={() => setPaymentOpen(false)}
          onSaved={() => {
            setPaymentOpen(false);
            setSelected([]);
            setToast(t("work.paymentRecorded"));
            void reload({ silent: true });
          }}
        />
      ) : null}
    </div>
  );
}

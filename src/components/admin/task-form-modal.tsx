"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { EmployeeMultiSelect } from "@/components/admin/employee-multi-select";
import { TaskLibraryPicker } from "@/components/admin/task-library-picker";
import { loadTaskFormAssets, persistTaskFormAssets, TaskFormAssets, type FormFileItem, type FormLinkItem } from "@/components/admin/task-form-assets";
import { DatePicker, GhostButton, Modal, PrimaryButton, formLabelClass, inputClass, linkButtonClass } from "@/components/admin/ui";
import { ClientPicker } from "@/components/tasks/client-picker";
import { ProjectField } from "@/components/tasks/project-field";
import { RepeatEditor } from "@/components/tasks/repeat-editor";
import { TaskTypeSelect } from "@/components/tasks/task-type-field";
import { todayInTimeZone } from "@/lib/dates/format";
import { ONCE, type TaskRepeat } from "@/lib/tasks/recurrence";
import { useWorkCatalog } from "@/lib/work-catalog/client";
import { mergeTaskLibrary, type TaskLibraryItem } from "@/lib/admin/task-library";
import { formatIls, parseMoney } from "@/lib/finance/money";
import {
  calculateEnteredPriceWithVat,
  DEFAULT_BUSINESS_VAT_RATE,
  resolveProjectBaseVatMode,
  type ProjectBaseVatMode,
} from "@/lib/finance/vat";
import { type Department, type DepartmentCategory, type Project } from "@/types/department";
import type { Employee } from "@/types/employee";
import { workStatusOptions } from "@/lib/admin/task-status-resolve";
import { statusDefinitionName } from "@/lib/admin/task-status-label";
import { logicalStatusFromType, type TaskStatusDefinition } from "@/types/task-status";
import type { Task, TaskWriteStatus } from "@/types/task";
import type { TaskTemplate } from "@/types/task-template";
import {
  fieldsFromParticipantIds,
  participantWriteFields,
  participantsFromFields,
  shouldAcceptTaskDraftProps,
  taskDraftSyncKey,
} from "@/lib/admin/task-participants";
import { useI18n } from "@/components/providers/i18n-provider";
import { useBusinessContext } from "@/components/providers/business-context";
import { DraftRestoredNotice, UnsavedLabel } from "@/components/ui/unsaved-changes";
import { draftStorageKey } from "@/lib/forms/form-draft";
import { useFormDraft } from "@/lib/forms/use-form-draft";
import { useUnsavedGuard } from "@/lib/forms/use-unsaved-guard";

function enteredAmountFromTask(task: Task) {
  const mode = resolveProjectBaseVatMode(task.priceVatMode);
  if (mode === "INCLUDING_VAT") {
    return task.priceIncludingVat != null ? String(task.priceIncludingVat) : "";
  }
  return task.priceBeforeVat != null ? String(task.priceBeforeVat) : "";
}

export type TaskDraft = {
  id?: string;
  title: string;
  description: string;
  projectId: string;
  departmentId: string;
  assigneeId: string;
  collaboratorIds: string[];
  startDate: string;
  dueDate: string;
  startTime: string;
  endTime: string;
  estimatedHours: string;
  priority: string;
  color: string;
  taskType: string;
  /** Work status on create/edit — COMPLETED allowed for self-documented tasks. */
  status: TaskWriteStatus | "COMPLETED";
  templateId: string;
  saveToLibrary: boolean;
  freeText: boolean;
  /** "למי?" — client doc id (empty when known by name only) and name. */
  clientId: string;
  clientName: string;
  repeat: TaskRepeat;
  billingMode: "INCLUDED" | "BILLABLE";
  /** Entered amount; meaning depends on priceVatMode. */
  priceBeforeVat: string;
  priceVatMode: ProjectBaseVatMode;
};

export function emptyTaskDraft(today: string, startTime = "09:00", endTime = "10:00"): TaskDraft {
  return {
    title: "",
    description: "",
    projectId: "",
    departmentId: "",
    assigneeId: "",
    collaboratorIds: [],
    startDate: today,
    dueDate: today,
    startTime,
    endTime,
    estimatedHours: "",
    priority: "NORMAL",
    color: "BLUE",
    taskType: "GENERAL",
    status: "TODO",
    templateId: "",
    saveToLibrary: false,
    freeText: false,
    clientId: "",
    clientName: "",
    repeat: ONCE,
    billingMode: "INCLUDED",
    priceBeforeVat: "",
    priceVatMode: "EXCLUDING_VAT",
  };
}

export function draftFromTask(task: Task, today: string): TaskDraft {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    projectId: task.projectId ?? "",
    departmentId: task.departmentId ?? "",
    ...fieldsFromParticipantIds([
      task.assigneeId,
      ...task.collaboratorIds,
      ...(task.assigneeEmployeeIds ?? []),
    ]),
    startDate: task.startDate ?? task.scheduledDate ?? today,
    dueDate: task.dueDate ?? today,
    startTime: task.startTime ?? "09:00",
    endTime: task.endTime ?? "10:00",
    estimatedHours: task.estimatedHours?.toString() ?? "",
    priority: task.priority === "MEDIUM" ? "NORMAL" : task.priority,
    color: task.color || "BLUE",
    taskType: task.taskType || "GENERAL",
    status: task.status === "COMPLETED" || task.status === "DONE"
      ? "COMPLETED"
      : task.status === "IN_PROGRESS" || task.status === "WAITING" || task.status === "ARCHIVED"
        ? task.status
        : "TODO",
    templateId: task.templateId ?? "",
    saveToLibrary: false,
    freeText: false,
    clientId: task.clientId ?? "",
    clientName: task.clientName ?? "",
    repeat: task.repeat ?? ONCE,
    billingMode: task.billingMode === "BILLABLE" || task.priceIncludingVat != null ? "BILLABLE" : "INCLUDED",
    priceBeforeVat: enteredAmountFromTask(task),
    priceVatMode: resolveProjectBaseVatMode(task.priceVatMode),
  };
}

export function taskDraftPayload(draft: TaskDraft) {
  const team = participantWriteFields({
    assigneeId: draft.assigneeId,
    collaboratorIds: draft.collaboratorIds,
  });
  return {
    title: draft.title,
    description: draft.description,
    projectId: draft.projectId || null,
    departmentId: draft.departmentId || null,
    assigneeId: team.assigneeId,
    collaboratorIds: team.collaboratorIds,
    participantIds: team.participantIds,
    estimatedHours: draft.estimatedHours ? Number(draft.estimatedHours) : null,
    startDate: draft.startDate,
    dueDate: draft.dueDate,
    scheduledDate: draft.startDate,
    startTime: draft.startTime,
    endTime: draft.endTime,
    color: draft.color || "BLUE",
    taskType: draft.taskType || "GENERAL",
    priority: draft.priority,
    status: draft.status,
    templateId: draft.templateId || null,
    saveToLibrary: draft.saveToLibrary,
    clientId: draft.clientId || null,
    clientName: draft.clientName || null,
    repeat: draft.repeat,
    billingMode: draft.billingMode,
    ...(draft.billingMode === "BILLABLE"
      ? {
        priceVatMode: draft.priceVatMode,
        vatMode: draft.priceVatMode,
        ...(draft.priceBeforeVat.trim() ? { priceBeforeVat: Number(draft.priceBeforeVat) } : {}),
      }
      : { priceBeforeVat: null, priceVatMode: "EXCLUDING_VAT" }),
  };
}

export function TaskFormModal({
  draft,
  onChange,
  onClose,
  onSave,
  onSaved,
  busy,
  businessId,
  employees,
  departments,
  departmentCategories: _departmentCategories = [],
  projects,
  projectsError,
  categoriesError: _categoriesError,
  taskTemplates = [],
  libraryTasks = [],
  canEditTeam,
  canCreateProject: _canCreateProject,
  canCreateDepartment: _canCreateDepartment = false,
  canSetPrice,
  showDepartment: _showDepartment = false,
  showStatus = true,
  excludeEmployeeIds = [],
  taskStatuses = [],
  vatRate = DEFAULT_BUSINESS_VAT_RATE,
  onCatalogRefresh,
  error,
}: {
  draft: TaskDraft;
  onChange: (next: TaskDraft) => void;
  onClose: () => void;
  /** Receives the latest draft from draftRef so save never reads a stale parent closure. */
  onSave: (draft: TaskDraft) => Promise<{ ok: boolean; id?: string } | void> | { ok: boolean; id?: string } | void;
  onSaved?: () => void;
  busy: boolean;
  businessId: string;
  employees: Employee[];
  departments: Department[];
  departmentCategories?: DepartmentCategory[];
  projects: Project[];
  projectsError?: string | null;
  categoriesError?: string | null;
  taskTemplates?: TaskTemplate[];
  libraryTasks?: Task[];
  canEditTeam: boolean;
  canCreateProject: boolean;
  canCreateDepartment: boolean;
  canSetPrice?: boolean;
  /** When false (employee task form), department field is hidden. */
  showDepartment?: boolean;
  /** Work status picker (uses system taskStatuses; hides approval). */
  showStatus?: boolean;
  /** Employee ids to hide from the participant picker (e.g. signed-in worker). */
  excludeEmployeeIds?: string[];
  taskStatuses?: TaskStatusDefinition[];
  vatRate?: number;
  onCatalogRefresh: () => Promise<void>;
  error?: string | null;
}) {
  const { t, locale } = useI18n();
  const statusOptions = useMemo(
    () => workStatusOptions(taskStatuses, false),
    [taskStatuses],
  );
  void _canCreateDepartment;
  void _showDepartment;
  void departments;
  // Kept for callers; "+ פרויקט חדש" now lives in ProjectField for everyone who can create a task.
  void _departmentCategories;
  void _categoriesError;
  void _canCreateProject;
  const [replacing, setReplacing] = useState(!draft.id);
  // "More details" opens by itself when an edited task already uses those fields.
  // Opens by itself when there is something to see there (e.g. a project picked in advance from its card).
  const [moreOpen, setMoreOpen] = useState(() => Boolean(draft.projectId || (draft.id && (draft.description || draft.billingMode === "BILLABLE"))));
  const catalog = useWorkCatalog(businessId);
  const today = todayInTimeZone();
  const [files, setFiles] = useState<FormFileItem[]>([]);
  const [links, setLinks] = useState<FormLinkItem[]>([]);
  const [assetBusy, setAssetBusy] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [boundTaskId, setBoundTaskId] = useState(draft.id ?? "");
  const [uploadProgress, setUploadProgress] = useState("");
  const openedTaskId = useRef(draft.id ?? "");
  const draftRef = useRef(draft);
  const pendingDraftKeyRef = useRef<string | null>(null);
  const sync = shouldAcceptTaskDraftProps(pendingDraftKeyRef.current, draft);
  pendingDraftKeyRef.current = sync.pendingKey;
  if (sync.accept) {
    draftRef.current = draft;
  }
  const libraryItems = useMemo(() => mergeTaskLibrary(taskTemplates, libraryTasks), [libraryTasks, taskTemplates]);

  // Unsaved work is kept in the browser per user + task (a new task: per preset project).
  const { user, membership } = useBusinessContext();
  // "+ סוג חדש" in the type list: owners and managers.
  const canManageTypes = membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const [draftBaseline, setDraftBaseline] = useState<TaskDraft>(draft);
  const [newTaskScope] = useState(() => (draft.projectId ? `new-${draft.projectId}` : "new"));
  const taskDraft = useFormDraft({
    key: draftStorageKey({ userId: user?.id, businessId, form: "task", recordId: draft.id || newTaskScope }),
    value: draft,
    baseline: draftBaseline,
    onRestore: (restored) => {
      patchDraft(restored);
      if (restored.title) setReplacing(false);
    },
  });
  useUnsavedGuard(taskDraft.dirty, t("forms.unsaved.confirmLeave"));

  function requestClose() {
    if (taskDraft.dirty && !window.confirm(t("forms.unsaved.confirmClose"))) return;
    taskDraft.clear();
    onClose();
  }
  const moreSummary = [
    draft.projectId ? projects.find((item) => item.id === draft.projectId)?.name ?? "" : "",
    draft.billingMode === "BILLABLE" ? t("finance.billingBillable") : "",
    draft.description ? t("common.notes") : "",
  ].filter(Boolean).join(" · ");

  /** Always merge onto the latest draft — never spread a stale render closure. */
  function patchDraft(patch: Partial<TaskDraft>) {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    pendingDraftKeyRef.current = taskDraftSyncKey(next);
    onChange(next);
  }

  useEffect(() => {
    if (draft.id) setBoundTaskId(draft.id);
  }, [draft.id]);

  useEffect(() => {
    if (!draft.id) return;
    if (!openedTaskId.current) {
      openedTaskId.current = draft.id;
      return;
    }
    if (openedTaskId.current !== draft.id) return;
    let active = true;
    void loadTaskFormAssets(businessId, draft.id).then((result) => {
      if (!active) return;
      setFiles(result.files);
      setLinks(result.links);
    });
    return () => {
      active = false;
    };
  }, [businessId, draft.id]);

  async function persistAssets(taskId: string) {
    setUploadProgress(t("work.uploadProgress"));
    const result = await persistTaskFormAssets({
      businessId,
      taskId,
      files,
      links,
      onFilesChange: setFiles,
    });
    setLinks([...links]);
    return result;
  }

  async function handleSave() {
    const current = draftRef.current;
    if (!current.title.trim() || busy || assetBusy) return;
    // Priority, colour and estimate are not asked in this window: a new task gets the defaults,
    // an edited task keeps whatever it already had.
    const latest = current.id ? current : { ...current, priority: "NORMAL", color: "BLUE", estimatedHours: "" };
    setAssetBusy(true);
    setAssetError("");
    const result = await onSave(latest);
    if (!result || !result.ok) {
      setAssetBusy(false);
      setUploadProgress("");
      return;
    }
    const taskId = result.id || boundTaskId || latest.id;
    // Saved: this is the new "saved state", and the browser draft is no longer needed.
    setDraftBaseline({ ...latest, id: taskId || latest.id });
    taskDraft.clear();
    if (!taskId) {
      setAssetBusy(false);
      onSaved?.();
      return;
    }
    setBoundTaskId(taskId);
    if (result.id && result.id !== draftRef.current.id) patchDraft({ id: result.id });
    const pending = files.some((item) => item.file && item.status !== "ready") || links.some((item) => !item.linkId || item.dirty);
    if (!pending) {
      setAssetBusy(false);
      setUploadProgress("");
      onSaved?.();
      return;
    }
    const persisted = await persistAssets(taskId);
    setAssetBusy(false);
    setUploadProgress("");
    if (!persisted.ok) {
      setAssetError(t("work.partialUpload"));
      return;
    }
    onSaved?.();
  }

  async function retryAssets() {
    const taskId = boundTaskId || draft.id;
    if (!taskId || assetBusy) return;
    setAssetBusy(true);
    setAssetError("");
    const persisted = await persistAssets(taskId);
    setAssetBusy(false);
    setUploadProgress("");
    if (!persisted.ok) {
      setAssetError(t("work.partialUpload"));
      return;
    }
    onSaved?.();
  }

  function applyLibraryItem(item: TaskLibraryItem) {
    patchDraft({
      title: item.title,
      description: item.description,
      taskType: item.taskType,
      // Keep existing draft departmentId (null/empty on create; preserve on edit). Do not reintroduce library department.
      templateId: item.templateId ?? "",
      saveToLibrary: false,
      freeText: false,
    });
    setReplacing(false);
  }

  function startFreeText() {
    patchDraft({
      title: "",
      description: "",
      templateId: "",
      saveToLibrary: false,
      freeText: true,
    });
    setReplacing(false);
  }

  const participants = participantsFromFields({
    assigneeId: draft.assigneeId,
    collaboratorIds: draft.collaboratorIds,
  });

  function setParticipants(ids: string[]) {
    patchDraft(fieldsFromParticipantIds(ids));
  }

  return (
    <Modal
      title={taskWindowTitle(draft.id ? t("work.editTask") : t("work.newTaskFull"), draft.clientName)}
      onClose={requestClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          {taskDraft.dirty ? <div className="sm:me-auto"><UnsavedLabel /></div> : null}
          <GhostButton onClick={requestClose}>{t("common.cancel")}</GhostButton>
          {assetError && (boundTaskId || draft.id) ? (
            <PrimaryButton disabled={busy || assetBusy} onClick={() => void retryAssets()}>{t("work.retryFailed")}</PrimaryButton>
          ) : (
            <PrimaryButton disabled={busy || assetBusy || !draft.title.trim()} onClick={() => void handleSave()}>
              {busy || assetBusy ? t("work.saving") : draft.id ? t("work.saveTask") : t("taskForm.create")}
            </PrimaryButton>
          )}
        </div>
      }
    >
      <div className="space-y-5" data-testid="task-form">
        {taskDraft.restored ? (
          <DraftRestoredNotice onDiscard={() => { taskDraft.clear(); patchDraft(draftBaseline); setReplacing(!draftBaseline.id); }} />
        ) : null}
        {/* 1 · למי? — client + its type on one row */}
        <FormStep n={1} title={t("taskForm.q.who")}>
          <div className="md:col-span-2">
            <ClientPicker
              businessId={businessId}
              clients={catalog.clients}
              value={{ clientId: draft.clientId || null, clientName: draft.clientName }}
              onClientsChange={catalog.setClients}
              onChange={(client) => {
                const currentProject = draftRef.current.projectId;
                const group = catalog.clients.find((item) => (client.clientId ? item.clientId === client.clientId : item.name === client.clientName));
                // A project of another client no longer fits.
                const keepProject = !currentProject || !client.clientName || Boolean(group?.projects.some((item) => item.id === currentProject));
                // The task type is never picked from the client's type: the user chooses it.
                patchDraft({ clientId: client.clientId ?? "", clientName: client.clientName, projectId: keepProject ? currentProject : "" });
              }}
            />
          </div>
        </FormStep>

        {/* 2 · מה צריך לעשות? */}
        <FormStep n={2} title={t("taskForm.q.what")}>
          <div className="md:col-span-2">
            {!replacing ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600">{t("work.currentTask")}: <span className="font-medium text-slate-900">{draft.title || "—"}</span></p>
                <button type="button" onClick={() => setReplacing(true)} className={linkButtonClass}>{t("work.replaceTask")}</button>
              </div>
            ) : (
              <TaskLibraryPicker businessId={businessId} items={libraryItems} onSelect={applyLibraryItem} onFreeText={startFreeText} />
            )}
          </div>
          <label className="block md:col-span-2">
            <span className={formLabelClass}>{t("docs.taskName")} *</span>
            <input
              className={inputClass}
              data-testid="task-title-input"
              placeholder={t("docs.taskName")}
              value={draft.title}
              onChange={(event) => patchDraft({
                title: event.target.value,
                templateId: draftRef.current.freeText ? "" : draftRef.current.templateId,
              })}
            />
          </label>
          <div className="md:col-span-2">
            <span className={formLabelClass}>{t("work.taskType")}</span>
            <TaskTypeSelect
              businessId={businessId}
              value={draft.taskType}
              canManage={canManageTypes}
              onChange={(taskType) => patchDraft({ taskType })}
            />
            <p className="mt-1.5 text-xs text-slate-500">{t("taskForm.taskTypeHint")}</p>
          </div>
          {draft.freeText ? (
            <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
              <input type="checkbox" checked={draft.saveToLibrary} onChange={(event) => patchDraft({ saveToLibrary: event.target.checked })} />
              {t("work.saveToLibrary")}
            </label>
          ) : null}
        </FormStep>

        {/* 3 · מתי? */}
        <FormStep n={3} title={t("taskForm.q.when")}>
          <div className="md:col-span-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="col-span-2 sm:col-span-1">
              <span className={formLabelClass}>{t("common.date")}</span>
              <DatePicker
                value={draft.startDate}
                onChange={(startDate) => patchDraft({ startDate, dueDate: draftRef.current.dueDate || startDate })}
              />
            </div>
            <label className="block">
              <span className={formLabelClass}>{t("work.startTime")}</span>
              <input className={inputClass} dir="ltr" placeholder="09:00" value={draft.startTime} onChange={(event) => patchDraft({ startTime: event.target.value })} />
            </label>
            <label className="block">
              <span className={formLabelClass}>{t("work.endTime")}</span>
              <input className={inputClass} dir="ltr" placeholder="10:00" value={draft.endTime} onChange={(event) => patchDraft({ endTime: event.target.value })} />
            </label>
          </div>
          <div className="md:col-span-2">
            <RepeatEditor value={draft.repeat} startDate={draft.startDate} today={today} onChange={(repeat) => patchDraft({ repeat })} />
          </div>
        </FormStep>

        {/* 4 · מי מבצע? — full width */}
        <FormStep n={4} title={t("taskForm.q.doer")}>
          <div className="md:col-span-2">
            <span className={formLabelClass}>{t("work.participants")}</span>
            <EmployeeMultiSelect
              employees={employees}
              value={participants}
              excludeIds={excludeEmployeeIds}
              disabled={Boolean(draft.id) && !canEditTeam}
              placeholder={t("work.searchEmployee")}
              onChange={setParticipants}
            />
            <p className="mt-1.5 text-xs text-slate-500">
              {participants.length
                ? t("work.assignPrimary", { name: employees.find((item) => item.id === participants[0])?.displayName || participants[0] })
                : t("work.participantsOptional")}
            </p>
          </div>
        </FormStep>

        {/* פרטים נוספים — a plain text row that opens downward */}
        <section className="border-t border-[var(--line)] pt-4">
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((state) => !state)}
            className="flex w-full items-center gap-2 text-start text-sm font-semibold text-slate-700 hover:text-slate-900"
            data-testid="task-more-toggle"
          >
            <ChevronDown className={`h-4 w-4 shrink-0 text-[var(--brand-primary)] transition ${moreOpen ? "rotate-180" : ""}`} />
            <span>{t("taskForm.more")}</span>
            {moreSummary ? <span className="min-w-0 truncate text-xs font-normal text-slate-500">· {moreSummary}</span> : null}
          </button>
          {moreOpen ? (
            <div className="mt-4 grid gap-x-4 gap-y-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <span className={formLabelClass}>{t("common.project")}</span>
                <ProjectField
                  businessId={businessId}
                  projects={projects}
                  clients={catalog.clients}
                  client={{ clientId: draft.clientId || null, clientName: draft.clientName }}
                  value={draft.projectId}
                  onChange={(projectId, client) => patchDraft(client
                    ? { projectId, clientId: client.clientId ?? "", clientName: client.clientName }
                    : { projectId })}
                  onCreated={async () => {
                    await Promise.all([catalog.reload(), onCatalogRefresh()]);
                  }}
                />
                {projectsError ? (
                  <p className="mt-1.5 text-sm text-red-600">{projectsError === "FORBIDDEN" ? t("work.noProjectAccess") : t("work.projectsLoadFailed")}</p>
                ) : null}
              </div>
              {showStatus ? (
                <label className="block">
                  <span className={formLabelClass}>{t("common.status")}</span>
                  <select
                    className={inputClass}
                    data-testid="task-status-select"
                    value={
                      statusOptions.find((item) => {
                        const logical = logicalStatusFromType(item.type, item.id);
                        return logical === draft.status
                          || (draft.status === "DONE" && logical === "COMPLETED")
                          || (draft.status === "COMPLETED" && item.type === "COMPLETED");
                      })?.id
                      ?? (draft.status === "DONE" ? "COMPLETED" : draft.status)
                    }
                    onChange={(event) => {
                      const def = statusOptions.find((item) => item.id === event.target.value);
                      if (!def) return;
                      const logical = logicalStatusFromType(def.type, def.id);
                      patchDraft({
                        status: logical === "COMPLETED" ? "COMPLETED" : logical === "IN_PROGRESS" || logical === "WAITING" ? logical : "TODO",
                      });
                    }}
                  >
                    {statusOptions.map((item) => (
                      <option key={item.id} value={item.id}>{statusDefinitionName(item, locale)}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              {canSetPrice ? (
                <div className="md:col-span-2">
                  <span className={formLabelClass}>{t("finance.taskBilling")}</span>
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
                    <label className="inline-flex items-center gap-2">
                      <input type="radio" name="task-billing-mode" checked={draft.billingMode !== "BILLABLE"} onChange={() => patchDraft({ billingMode: "INCLUDED", priceBeforeVat: "", priceVatMode: "EXCLUDING_VAT" })} />
                      {t("finance.billingIncluded")}
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input type="radio" name="task-billing-mode" checked={draft.billingMode === "BILLABLE"} onChange={() => patchDraft({ billingMode: "BILLABLE" })} />
                      {t("finance.billingBillable")}
                    </label>
                  </div>
                  {draft.billingMode === "BILLABLE" ? (
                    <div className="mt-3 grid gap-x-4 gap-y-3 md:grid-cols-2">
                      <label className="block">
                        <span className={formLabelClass}>{t("finance.taskAmount")}</span>
                        <input className={inputClass} inputMode="decimal" value={draft.priceBeforeVat} onChange={(event) => patchDraft({ priceBeforeVat: event.target.value })} placeholder="₪" />
                      </label>
                      <div className="flex flex-col justify-end gap-2 text-sm text-slate-700">
                        <label className="inline-flex items-center gap-2">
                          <input type="radio" name="task-price-vat-mode" checked={draft.priceVatMode === "INCLUDING_VAT"} onChange={() => patchDraft({ priceVatMode: "INCLUDING_VAT" })} />
                          {t("finance.vatModeIncluding")}
                        </label>
                        <label className="inline-flex items-center gap-2">
                          <input type="radio" name="task-price-vat-mode" checked={draft.priceVatMode === "EXCLUDING_VAT"} onChange={() => patchDraft({ priceVatMode: "EXCLUDING_VAT" })} />
                          {t("finance.vatModeExcluding")}
                        </label>
                      </div>
                      {(() => {
                        const parsed = parseMoney(draft.priceBeforeVat);
                        if (parsed === null || parsed < 0) return null;
                        const preview = calculateEnteredPriceWithVat(parsed, vatRate, draft.priceVatMode);
                        return (
                          <div className="grid gap-1 text-sm text-slate-700 sm:grid-cols-3 md:col-span-2">
                            <p>{t("finance.beforeVat")}: <span className="font-medium">{formatIls(preview.priceBeforeVat)}</span></p>
                            <p>{t("finance.vatAmount")}: <span className="font-medium">{formatIls(preview.vatAmount)}</span></p>
                            <p>{t("finance.inclVatShort")}: <span className="font-medium">{formatIls(preview.priceIncludingVat)}</span></p>
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-500">{t("finance.billingIncludedHint")}</p>
                  )}
                </div>
              ) : null}
              <label className="block md:col-span-2">
                <span className={formLabelClass}>{t("common.notes")}</span>
                <textarea className={`${inputClass} h-24 py-2`} value={draft.description} onChange={(event) => patchDraft({ description: event.target.value })} />
              </label>
              <div className="md:col-span-2">
                <TaskFormAssets
                  businessId={businessId}
                  taskId={boundTaskId || draft.id}
                  canManage
                  files={files}
                  links={links}
                  onFilesChange={setFiles}
                  onLinksChange={setLinks}
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>
      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
      {assetError ? <p className="mt-2 text-sm text-rose-600">{assetError}</p> : null}
      {uploadProgress ? <p className="mt-2 text-sm text-slate-500">{uploadProgress}</p> : null}
    </Modal>
  );
}

/** "משימה חדשה · [לקוח]" / "עריכת משימה · [לקוח]" — the client is added once one is picked. */
export function taskWindowTitle(base: string, clientName: string | null | undefined) {
  // The button text "+ משימה חדשה" is also the window title: no "+" in a title.
  const title = base.replace(/^\+\s*/, "");
  const client = clientName?.trim();
  return client ? `${title} · ${client}` : title;
}

/** One question of the form: a small bold title with an amber number, its fields under it, a thin line above. */
function FormStep({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[var(--line)] pt-5 first:border-t-0 first:pt-0">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
        <span aria-hidden className="brand-gold-bg flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold">{n}</span>
        {title}
      </h3>
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">{children}</div>
    </section>
  );
}

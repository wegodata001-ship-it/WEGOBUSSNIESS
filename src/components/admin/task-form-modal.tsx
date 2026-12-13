"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, CalendarDays, ChevronDown, ClipboardList, FolderKanban, SlidersHorizontal, StickyNote, Users, Wallet } from "lucide-react";
import { ColorPicker, PriorityPicker, TaskTypePicker } from "@/components/admin/form-chips";
import { EmployeeMultiSelect } from "@/components/admin/employee-multi-select";
import { TaskLibraryPicker } from "@/components/admin/task-library-picker";
import { loadTaskFormAssets, persistTaskFormAssets, TaskFormAssets, type FormFileItem, type FormLinkItem } from "@/components/admin/task-form-assets";
import { DatePicker, Field, GhostButton, Modal, ModalSection, PrimaryButton, inputClass } from "@/components/admin/ui";
import { ClientPicker } from "@/components/tasks/client-picker";
import { ProjectField } from "@/components/tasks/project-field";
import { RepeatEditor } from "@/components/tasks/repeat-editor";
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
import type { TaskKind } from "@/lib/admin/palette";
import {
  fieldsFromParticipantIds,
  participantWriteFields,
  participantsFromFields,
  shouldAcceptTaskDraftProps,
  taskDraftSyncKey,
} from "@/lib/admin/task-participants";
import { useI18n } from "@/components/providers/i18n-provider";

const ESTIMATES = [0.25, 0.5, 1, 2];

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
  const [moreOpen, setMoreOpen] = useState(() => Boolean(draft.id && (draft.projectId || draft.description || draft.billingMode === "BILLABLE")));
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
    const latest = draftRef.current;
    if (!latest.title.trim() || busy || assetBusy) return;
    setAssetBusy(true);
    setAssetError("");
    const result = await onSave(latest);
    if (!result || !result.ok) {
      setAssetBusy(false);
      setUploadProgress("");
      return;
    }
    const taskId = result.id || boundTaskId || latest.id;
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
      title={draft.id ? t("work.editTask") : t("work.newTaskFull")}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <GhostButton onClick={onClose}>{t("common.cancel")}</GhostButton>
          {assetError && (boundTaskId || draft.id) ? (
            <PrimaryButton disabled={busy || assetBusy} onClick={() => void retryAssets()}>{t("work.retryFailed")}</PrimaryButton>
          ) : (
            <PrimaryButton disabled={busy || assetBusy || !draft.title.trim()} onClick={() => void handleSave()}>
              {busy || assetBusy ? t("work.saving") : t("work.saveTask")}
            </PrimaryButton>
          )}
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {/* 1 · למי? — first box, top-right in RTL */}
        <ModalSection title={t("taskForm.q.who")} icon={<Building2 className="h-3.5 w-3.5" />}>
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
              patchDraft({ clientId: client.clientId ?? "", clientName: client.clientName, projectId: keepProject ? currentProject : "" });
            }}
          />
        </ModalSection>

        {/* 2 · מה צריך לעשות? */}
        <ModalSection title={t("taskForm.q.what")} icon={<ClipboardList className="h-3.5 w-3.5" />}>
          {!replacing ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-600">{t("work.currentTask")}: <span className="font-medium text-slate-900">{draft.title || "—"}</span></p>
              <GhostButton onClick={() => setReplacing(true)}>{t("work.replaceTask")}</GhostButton>
            </div>
          ) : (
            <TaskLibraryPicker items={libraryItems} onSelect={applyLibraryItem} onFreeText={startFreeText} />
          )}
          <input
            className={inputClass}
            data-testid="task-title-input"
            aria-label={t("docs.taskName")}
            placeholder={`${t("docs.taskName")} *`}
            value={draft.title}
            onChange={(event) => patchDraft({
              title: event.target.value,
              templateId: draftRef.current.freeText ? "" : draftRef.current.templateId,
            })}
          />
          {draft.freeText ? (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={draft.saveToLibrary} onChange={(event) => patchDraft({ saveToLibrary: event.target.checked })} />
              {t("work.saveToLibrary")}
            </label>
          ) : null}
        </ModalSection>

        {/* 3 · מתי? */}
        <ModalSection title={t("taskForm.q.when")} icon={<CalendarDays className="h-3.5 w-3.5" />}>
          <DatePicker
            value={draft.startDate}
            onChange={(startDate) => patchDraft({ startDate, dueDate: draftRef.current.dueDate || startDate })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("work.startTime")}>
              <input className={inputClass} dir="ltr" placeholder="09:00" value={draft.startTime} onChange={(event) => patchDraft({ startTime: event.target.value })} />
            </Field>
            <Field label={t("work.endTime")}>
              <input className={inputClass} dir="ltr" placeholder="10:00" value={draft.endTime} onChange={(event) => patchDraft({ endTime: event.target.value })} />
            </Field>
          </div>
          <RepeatEditor value={draft.repeat} startDate={draft.startDate} today={today} onChange={(repeat) => patchDraft({ repeat })} />
        </ModalSection>

        {/* 4 · מי מבצע? + זמן משוער */}
        <ModalSection title={t("taskForm.q.doer")} icon={<Users className="h-3.5 w-3.5" />}>
          <EmployeeMultiSelect
            employees={employees}
            value={participants}
            excludeIds={excludeEmployeeIds}
            disabled={Boolean(draft.id) && !canEditTeam}
            placeholder={t("work.searchEmployee")}
            onChange={setParticipants}
          />
          <p className="text-xs text-slate-500">
            {participants.length
              ? t("work.assignPrimary", { name: employees.find((item) => item.id === participants[0])?.displayName || participants[0] })
              : t("work.participantsOptional")}
          </p>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-600">{t("taskForm.estimate")}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {ESTIMATES.map((hours) => (
                <button
                  key={hours}
                  type="button"
                  aria-pressed={Number(draft.estimatedHours) === hours}
                  onClick={() => patchDraft({ estimatedHours: Number(draft.estimatedHours) === hours ? "" : String(hours) })}
                  className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium ${
                    Number(draft.estimatedHours) === hours ? "border-transparent bg-[var(--brand-primary)] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {hours < 1 ? t("taskForm.minutesShort", { n: String(hours * 60) }) : t("taskForm.hoursShort", { n: String(hours) })}
                </button>
              ))}
              <input
                className={`${inputClass} w-24`}
                inputMode="decimal"
                aria-label={t("taskForm.estimate")}
                placeholder={t("taskForm.hoursPlaceholder")}
                value={draft.estimatedHours}
                onChange={(event) => patchDraft({ estimatedHours: event.target.value.replace(/[^\d.]/g, "") })}
              />
            </div>
          </div>
        </ModalSection>
      </div>

      <div className="mt-3 rounded-2xl border border-slate-200">
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((state) => !state)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-slate-700"
          data-testid="task-more-toggle"
        >
          <span className="inline-flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-[var(--brand-primary)]" /> {t("taskForm.more")}</span>
          <span className="text-xs font-normal text-slate-500">{moreSummary}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${moreOpen ? "rotate-180" : ""}`} />
        </button>
        {moreOpen ? (
          <div className="grid gap-3 border-t border-slate-100 p-3 md:p-4">
            <ModalSection title={t("common.project")} icon={<FolderKanban className="h-3.5 w-3.5" />}>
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
                <p className="text-sm text-red-600">{projectsError === "FORBIDDEN" ? t("work.noProjectAccess") : t("work.projectsLoadFailed")}</p>
              ) : null}
            </ModalSection>
            <ModalSection title={t("taskForm.section.details")} icon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
              <Field label={t("work.taskType")}>
                <TaskTypePicker value={draft.taskType} onChange={(taskType: TaskKind) => patchDraft({ taskType })} />
              </Field>
              <Field label={t("work.taskColor")}>
                <ColorPicker value={draft.color} onChange={(color) => patchDraft({ color })} />
              </Field>
              <Field label={t("common.priority")}>
                <PriorityPicker value={draft.priority} onChange={(priority) => patchDraft({ priority })} />
              </Field>
              {showStatus ? (
                <Field label={t("common.status")}>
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
                </Field>
              ) : null}
            </ModalSection>
            {canSetPrice ? (
              <ModalSection title={t("finance.taskBilling")} icon={<Wallet className="h-3.5 w-3.5" />}>
                <div className="flex flex-col gap-2 text-sm">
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
                  <>
                    <Field label={t("finance.taskAmount")}>
                      <input className={inputClass} inputMode="decimal" value={draft.priceBeforeVat} onChange={(event) => patchDraft({ priceBeforeVat: event.target.value })} placeholder="₪" />
                    </Field>
                    <div className="mt-2 flex flex-col gap-2 text-sm">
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
                        <div className="mt-3 grid gap-1 text-sm text-slate-700 sm:grid-cols-3">
                          <p>{t("finance.beforeVat")}: <span className="font-medium">{formatIls(preview.priceBeforeVat)}</span></p>
                          <p>{t("finance.vatAmount")}: <span className="font-medium">{formatIls(preview.vatAmount)}</span></p>
                          <p>{t("finance.inclVatShort")}: <span className="font-medium">{formatIls(preview.priceIncludingVat)}</span></p>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">{t("finance.billingIncludedHint")}</p>
                )}
              </ModalSection>
            ) : null}
            <ModalSection title={t("taskForm.section.notes")} icon={<StickyNote className="h-3.5 w-3.5" />}>
              <textarea className={`${inputClass} h-24 py-2`} aria-label={t("common.notes")} value={draft.description} onChange={(event) => patchDraft({ description: event.target.value })} />
              <TaskFormAssets
                businessId={businessId}
                taskId={boundTaskId || draft.id}
                canManage
                files={files}
                links={links}
                onFilesChange={setFiles}
                onLinksChange={setLinks}
              />
            </ModalSection>
          </div>
        ) : null}
      </div>
      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
      {assetError ? <p className="mt-2 text-sm text-rose-600">{assetError}</p> : null}
      {uploadProgress ? <p className="mt-2 text-sm text-slate-500">{uploadProgress}</p> : null}
    </Modal>
  );
}

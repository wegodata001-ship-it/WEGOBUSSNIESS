"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, FileUp, Link2, Plus, Trash2, UserRoundCheck } from "lucide-react";
import { EmployeeMultiSelect } from "@/components/admin/employee-multi-select";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { listValueLabel, useLeadLists } from "@/components/crm/lead-lists";
import { useAuth } from "@/components/providers/auth-provider";
import { hasPermission, isSuperAdmin } from "@/lib/permissions/engine";
import type { Permission } from "@/types/permissions";
import { useI18n } from "@/components/providers/i18n-provider";
import { CLIENT_TYPES, type ClientType } from "@/lib/clients/client-types";
import { convertLeadRequest, fetchSimilarClients, type ConvertResult, type SimilarClient } from "@/lib/crm/client";
import { listBusinessDocs } from "@/lib/data/business-docs";
import { listDepartmentCategories } from "@/lib/data/department-categories";
import { listDocuments } from "@/lib/data/documents";
import type { MessageKey } from "@/lib/i18n/types";
import { useTaskTypes } from "@/lib/tasks/task-types-client";
import { isBuiltInTaskType } from "@/lib/tasks/task-types";
import type { BusinessDocumentRecord } from "@/types/business-doc";
import type { DepartmentCategory } from "@/types/department";
import type { BusinessDocument } from "@/types/document";
import type { Employee } from "@/types/employee";
import type { Lead } from "@/types/lead";

const STEPS = ["client", "quote", "project", "tasks", "team"] as const;
type Step = (typeof STEPS)[number];

type TaskRow = { key: number; title: string; taskType: string; assigneeId: string; date: string; startTime: string; endTime: string; estimatedHours: string };

function today() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function convertErrorKey(error: string): MessageKey {
  const known: Record<string, MessageKey> = {
    CLIENT_NAME_REQUIRED: "leadConvert.error.clientName",
    PROJECT_NAME_REQUIRED: "leadConvert.error.projectName",
    DUPLICATE_PROJECT: "leadConvert.error.duplicateProject",
    INVALID_CATEGORY: "leadConvert.error.category",
    TASK_TITLE_REQUIRED: "leadConvert.error.taskTitle",
    TASK_TIME: "leadConvert.error.taskTime",
    FILE_REQUIRED: "leadConvert.error.file",
    FILE_TOO_LARGE: "leadConvert.error.fileSize",
    FILE_TYPE: "leadConvert.error.fileType",
    ALREADY_CONVERTED: "leadConvert.error.already",
    FORBIDDEN: "empty.noAccess",
    FORBIDDEN_PROJECT: "leadConvert.error.noProjectAccess",
    FORBIDDEN_TASKS: "leadConvert.error.noTaskAccess",
    TASKS_NEED_PROJECT: "leadConvert.error.tasksNeedProject",
  };
  return known[error] ?? "crm.saveFailed";
}

/**
 * "הפיכה ללקוח": client details (from the lead) with a duplicate check, an optional quote,
 * project and starting tasks, and who handles the client. One request at the end.
 */
export function LeadConvertWizard({
  businessId,
  lead,
  employees,
  openSteps,
  onClose,
  onDone,
}: {
  businessId: string;
  lead: Lead;
  employees: Employee[];
  /** How many planned follow-up steps the lead still has. */
  openSteps: number;
  onClose: () => void;
  onDone: (result: Extract<ConvertResult, { ok: true }>) => void;
}) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  // Rights from the session when it is ready (outside a session — e.g. a test page — none).
  const auth = useAuth();
  const ready = auth.status === "ready" ? auth : null;
  const can = (permission: Permission) => Boolean(ready && (isSuperAdmin(ready.user) || hasPermission(ready.permissions, permission)));
  const membership = ready?.membership ?? null;
  const manager = membership?.role === "BUSINESS_OWNER" || membership?.role === "MANAGER";
  const canManageProjects = manager || can("projects.manage");
  const canCreateTasks = manager || can("tasks.create") || can("tasks.edit");
  const canSeeDocs = manager || can("documents.view") || can("documents.manage");
  const { types: taskTypes } = useTaskTypes(businessId);

  const [step, setStep] = useState<Step>("client");
  const [client, setClient] = useState(() => ({
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    taxId: "",
    address: "",
    contactName: lead.name,
    category: listValueLabel(t, lists, "categories", lead.categoryId),
    industry: listValueLabel(t, lists, "industries", lead.industryId),
    notes: [lead.interest, lead.notes].filter(Boolean).join("\n"),
    clientTypes: [] as ClientType[],
  }));
  const [existing, setExisting] = useState<SimilarClient | null>(null);
  const [similar, setSimilar] = useState<SimilarClient[]>([]);
  const [ignoreDuplicates, setIgnoreDuplicates] = useState(false);
  const [quoteMode, setQuoteMode] = useState<"none" | "upload" | "pick">("none");
  const [file, setFile] = useState<File | null>(null);
  const [pickedQuote, setPickedQuote] = useState("");
  const [withProject, setWithProject] = useState(false);
  const [project, setProject] = useState(() => ({
    name: lead.name ? `${lead.name}${lead.interest ? ` – ${lead.interest}` : ""}`.slice(0, 120) : "",
    categoryId: "",
    managerEmployeeId: "",
    startDate: today(),
    description: [lead.interest, lead.notes].filter(Boolean).join("\n"),
  }));
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [assigned, setAssigned] = useState<string[]>(lead.assignedEmployeeId ? [lead.assignedEmployeeId] : []);
  const [openStepsMode, setOpenStepsMode] = useState<"close" | "transfer">("transfer");
  const [categories, setCategories] = useState<DepartmentCategory[]>([]);
  const [quotes, setQuotes] = useState<Array<{ id: string; kind: "document" | "businessDoc"; label: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void listDepartmentCategories(businessId).then((result) => setCategories((result.data ?? []).filter((item) => item.isActive !== false))).catch(() => undefined);
    if (!canSeeDocs) return;
    void Promise.all([listDocuments(businessId), listBusinessDocs(businessId)]).then(([archive, built]) => {
      const fromArchive = ((archive.data ?? []) as BusinessDocument[])
        .filter((doc) => doc.category === "QUOTE")
        .map((doc) => ({ id: doc.id, kind: "document" as const, label: `${doc.name}${doc.clientName ? ` · ${doc.clientName}` : ""}` }));
      const fromBuilt = ((built.data ?? []) as BusinessDocumentRecord[])
        .filter((doc) => doc.kind === "QUOTE")
        .map((doc) => ({ id: doc.id, kind: "businessDoc" as const, label: `${doc.number ? `#${doc.number} ` : ""}${doc.title || doc.clientName}${doc.clientName ? ` · ${doc.clientName}` : ""}` }));
      setQuotes([...fromBuilt, ...fromArchive]);
    }).catch(() => undefined);
  }, [businessId, canSeeDocs]);

  // Duplicate check while the details are typed (phone / ח.פ / name).
  useEffect(() => {
    if (existing) return;
    const timer = window.setTimeout(() => {
      void fetchSimilarClients(businessId, { name: client.name, phone: client.phone, taxId: client.taxId }).then(setSimilar);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [businessId, client.name, client.phone, client.taxId, existing]);

  const visibleSteps = useMemo(() => STEPS.filter((item) => item !== "tasks" || (withProject && canCreateTasks)), [canCreateTasks, withProject]);
  const index = visibleSteps.indexOf(step);
  const last = index === visibleSteps.length - 1;
  const setC = <K extends keyof typeof client>(key: K, value: (typeof client)[K]) => setClient((current) => ({ ...current, [key]: value }));
  const setP = <K extends keyof typeof project>(key: K, value: (typeof project)[K]) => setProject((current) => ({ ...current, [key]: value }));

  function validate(current: Step) {
    if (current === "client" && !existing && !client.name.trim()) return t("leadConvert.error.clientName");
    if (current === "client" && !existing && similar.length && !ignoreDuplicates) return t("leadConvert.error.decideDuplicate");
    if (current === "quote" && quoteMode === "upload" && !file) return t("leadConvert.error.file");
    if (current === "quote" && quoteMode === "pick" && !pickedQuote) return t("leadConvert.error.pickQuote");
    if (current === "project" && withProject && !project.name.trim()) return t("leadConvert.error.projectName");
    if (current === "tasks" && tasks.some((row) => !row.title.trim() && (row.taskType || row.assigneeId || row.startTime))) return t("leadConvert.error.taskTitle");
    if (current === "tasks" && tasks.some((row) => row.startTime && row.endTime && row.endTime <= row.startTime)) return t("leadConvert.error.taskTime");
    return "";
  }

  function next() {
    const problem = validate(step);
    setError(problem);
    if (problem) return;
    if (!last) setStep(visibleSteps[index + 1]!);
  }

  async function finish() {
    for (const item of visibleSteps) {
      const problem = validate(item);
      if (problem) {
        setStep(item);
        setError(problem);
        return;
      }
    }
    setBusy(true);
    setError("");
    const quote = quoteMode === "upload" ? { kind: "upload" } : quoteMode === "pick" ? (() => {
      const picked = quotes.find((item) => `${item.kind}:${item.id}` === pickedQuote);
      return picked ? { kind: picked.kind, id: picked.id } : null;
    })() : null;
    const result = await convertLeadRequest(businessId, lead.id, {
      client: { ...client, existingId: existing?.id ?? null },
      ignoreDuplicates,
      quote,
      project: withProject ? { ...project, managerEmployeeId: project.managerEmployeeId || null } : null,
      tasks: withProject && canCreateTasks
        ? tasks.map((row) => ({ ...row, assigneeId: row.assigneeId || null, date: row.date || null, startTime: row.startTime || null, endTime: row.endTime || null, estimatedHours: row.estimatedHours ? Number(row.estimatedHours) : null }))
        : [],
      assignedEmployeeIds: assigned,
      openSteps: openStepsMode,
    }, quoteMode === "upload" ? file : null);
    setBusy(false);
    if (!result.ok) {
      if (result.error === "SIMILAR_CLIENTS") {
        setSimilar(result.matches ?? []);
        setIgnoreDuplicates(false);
        setStep("client");
        setError(t("leadConvert.error.decideDuplicate"));
        return;
      }
      setError(t(convertErrorKey(result.error)));
      return;
    }
    onDone(result);
  }

  const reasonLabel = (reason: SimilarClient["reasons"][number]) => t(`leadConvert.reason.${reason}` as MessageKey);
  const taskTypeLabel = (id: string, name: string) => (isBuiltInTaskType(id) ? t(`taskType.${id}` as MessageKey) : name);

  return (
    <Modal title={`${t("leadConvert.title")} · ${lead.name || lead.phone}`} onClose={onClose}>
      <div className="space-y-5" data-testid="convert-wizard">
        <ol className="flex gap-1 overflow-x-auto" data-testid="convert-steps">
          {visibleSteps.map((item, position) => (
            <li key={item} className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => { if (position < index) { setError(""); setStep(item); } }}
                data-active={item === step}
                className={`flex w-full flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[11px] ${item === step ? "font-semibold text-slate-900" : position < index ? "text-emerald-700" : "text-slate-400"}`}
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${item === step ? "brand-gold-bg" : position < index ? "bg-emerald-50 text-emerald-700" : "bg-slate-100"}`}>
                  {position < index ? <Check className="h-3.5 w-3.5" /> : position + 1}
                </span>
                <span className="truncate">{t(`leadConvert.step.${item}` as MessageKey)}</span>
              </button>
            </li>
          ))}
        </ol>

        {step === "client" ? (
          <section className="space-y-4" data-testid="convert-step-client">
            {existing ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" data-testid="convert-linked">
                <span className="flex items-center gap-2"><Link2 className="h-4 w-4" /> {t("leadConvert.linkTo", { name: existing.name })}</span>
                <button type="button" className="text-xs font-semibold underline" onClick={() => setExisting(null)}>{t("leadConvert.createNewInstead")}</button>
              </div>
            ) : similar.length ? (
              <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3" data-testid="convert-similar">
                <p className="flex items-center gap-2 text-sm font-semibold text-amber-800"><AlertTriangle className="h-4 w-4" /> {t("leadConvert.similarTitle")}</p>
                <ul className="space-y-1.5">
                  {similar.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <b className="text-slate-900">{item.name}</b>
                        {item.phone ? <bdi className="ms-2 text-xs text-slate-500" dir="ltr">{item.phone}</bdi> : null}
                        <span className="ms-2 text-xs text-amber-700">{item.reasons.map(reasonLabel).join(" · ")}</span>
                      </span>
                      <button type="button" data-testid="convert-link-existing" onClick={() => { setExisting(item); setIgnoreDuplicates(false); setError(""); }} className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand-primary)] px-2.5 text-xs font-semibold text-white">
                        <Link2 className="h-3.5 w-3.5" /> {t("leadConvert.linkExisting")}
                      </button>
                    </li>
                  ))}
                </ul>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={ignoreDuplicates} onChange={(event) => setIgnoreDuplicates(event.target.checked)} data-testid="convert-ignore-duplicates" />
                  {t("leadConvert.createAnyway")}
                </label>
              </div>
            ) : null}

            {!existing ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("clients.nameLabel")}><input className={inputClass} value={client.name} onChange={(event) => setC("name", event.target.value)} data-testid="convert-name" /></Field>
                <Field label={t("common.phone")}><input className={inputClass} dir="ltr" value={client.phone} onChange={(event) => setC("phone", event.target.value)} data-testid="convert-phone" /></Field>
                <Field label={t("common.email")}><input className={inputClass} dir="ltr" value={client.email} onChange={(event) => setC("email", event.target.value)} /></Field>
                <Field label={t("leadConvert.taxId")}><input className={inputClass} dir="ltr" inputMode="numeric" value={client.taxId} onChange={(event) => setC("taxId", event.target.value)} data-testid="convert-taxid" /></Field>
                <Field label={t("leadConvert.address")}><input className={inputClass} value={client.address} onChange={(event) => setC("address", event.target.value)} /></Field>
                <Field label={t("leadConvert.contactName")}><input className={inputClass} value={client.contactName} onChange={(event) => setC("contactName", event.target.value)} /></Field>
                <Field label={t("leadList.category")}><input className={inputClass} value={client.category} onChange={(event) => setC("category", event.target.value)} /></Field>
                <Field label={t("leadList.industry")}><input className={inputClass} value={client.industry} onChange={(event) => setC("industry", event.target.value)} /></Field>
                <div className="sm:col-span-2">
                  <Field label={t("common.notes")}><textarea className={`${inputClass} h-20 py-2`} value={client.notes} onChange={(event) => setC("notes", event.target.value)} /></Field>
                </div>
              </div>
            ) : null}
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-slate-700">{t("leadConvert.services")}</legend>
              <div className="flex flex-wrap gap-2">
                {CLIENT_TYPES.map((type) => {
                  const on = client.clientTypes.includes(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={on}
                      data-testid={`convert-service-${type}`}
                      onClick={() => setC("clientTypes", on ? client.clientTypes.filter((item) => item !== type) : [...client.clientTypes, type])}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm ${on ? "border-[var(--brand-primary)] bg-[rgb(var(--brand-primary-rgb)/0.08)] font-semibold text-slate-900" : "border-slate-200 bg-white text-slate-600"}`}
                    >
                      {on ? <Check className="h-4 w-4" /> : null}
                      {t(`clientType.${type}` as MessageKey)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </section>
        ) : null}

        {step === "quote" ? (
          <section className="space-y-3" data-testid="convert-step-quote">
            <p className="text-sm text-slate-500">{t("leadConvert.optional")}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(["none", "upload", ...(canSeeDocs ? ["pick"] as const : [])] as const).map((mode) => (
                <label key={mode} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${quoteMode === mode ? "border-[var(--brand-primary)] bg-[rgb(var(--brand-primary-rgb)/0.06)]" : "border-slate-200 bg-white"}`}>
                  <input type="radio" name="quote" checked={quoteMode === mode} onChange={() => setQuoteMode(mode)} data-testid={`convert-quote-${mode}`} />
                  {t(`leadConvert.quote.${mode}` as MessageKey)}
                </label>
              ))}
            </div>
            {quoteMode === "upload" ? (
              <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600 hover:border-[var(--brand-gold)]">
                <FileUp className="h-6 w-6 text-[var(--brand-gold-deep)]" />
                {file ? <b className="text-slate-900">{file.name}</b> : t("leadConvert.quote.drop")}
                <input type="file" className="sr-only" accept=".pdf,.doc,.docx,image/*" data-testid="convert-quote-file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              </label>
            ) : null}
            {quoteMode === "pick" ? (
              <select className={inputClass} value={pickedQuote} onChange={(event) => setPickedQuote(event.target.value)} data-testid="convert-quote-select">
                <option value="">{t("leadConvert.quote.choose")}</option>
                {quotes.map((item) => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.label}</option>)}
              </select>
            ) : null}
            {quoteMode !== "none" ? <p className="text-xs text-slate-500">{t("leadConvert.quote.help")}</p> : null}
          </section>
        ) : null}

        {step === "project" ? (
          <section className="space-y-3" data-testid="convert-step-project">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <input type="checkbox" checked={withProject} onChange={(event) => setWithProject(event.target.checked)} data-testid="convert-with-project" />
              {t("leadConvert.openProject")}
            </label>
            {withProject ? (
              <>
                {!canManageProjects ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">{t("leadConvert.projectReview")}</p> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("leadConvert.projectName")}><input className={inputClass} value={project.name} onChange={(event) => setP("name", event.target.value)} data-testid="convert-project-name" /></Field>
                  <Field label={t("leadConvert.projectCategory")}>
                    <select className={inputClass} value={project.categoryId} onChange={(event) => setP("categoryId", event.target.value)} data-testid="convert-project-category">
                      <option value="">{t("leadList.none")}</option>
                      {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </Field>
                  <Field label={t("leadConvert.projectManager")}>
                    <select className={inputClass} value={project.managerEmployeeId} onChange={(event) => setP("managerEmployeeId", event.target.value)}>
                      <option value="">{t("common.unassigned")}</option>
                      {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
                    </select>
                  </Field>
                  <Field label={t("leadConvert.startDate")}><input type="date" className={inputClass} value={project.startDate} onChange={(event) => setP("startDate", event.target.value)} /></Field>
                  <div className="sm:col-span-2">
                    <Field label={t("leadConvert.description")}><textarea className={`${inputClass} h-20 py-2`} value={project.description} onChange={(event) => setP("description", event.target.value)} /></Field>
                  </div>
                </div>
              </>
            ) : <p className="text-sm text-slate-500">{t("leadConvert.optional")}</p>}
          </section>
        ) : null}

        {step === "tasks" ? (
          <section className="space-y-3" data-testid="convert-step-tasks">
            <p className="text-sm text-slate-500">{t("leadConvert.tasksHelp")}</p>
            {tasks.map((row) => {
              const set = (patch: Partial<TaskRow>) => setTasks((current) => current.map((item) => (item.key === row.key ? { ...item, ...patch } : item)));
              return (
                <div key={row.key} className="grid gap-2 rounded-2xl border border-[var(--line)] p-3 sm:grid-cols-6" data-testid="convert-task-row">
                  <input className={`${inputClass} sm:col-span-4`} placeholder={t("leadConvert.taskTitle")} value={row.title} onChange={(event) => set({ title: event.target.value })} data-testid="convert-task-title" />
                  <select className={`${inputClass} sm:col-span-2`} value={row.taskType} onChange={(event) => set({ taskType: event.target.value })} aria-label={t("leadConvert.taskType")}>
                    <option value="">{t("leadConvert.taskType")}</option>
                    {taskTypes.filter((item) => item.active !== false).map((item) => <option key={item.id} value={item.id}>{taskTypeLabel(item.id, item.name)}</option>)}
                  </select>
                  <select className={`${inputClass} sm:col-span-2`} value={row.assigneeId} onChange={(event) => set({ assigneeId: event.target.value })} aria-label={t("leadAction.assignee")}>
                    <option value="">{t("common.unassigned")}</option>
                    {employees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
                  </select>
                  <input type="date" className={`${inputClass} sm:col-span-2`} value={row.date} onChange={(event) => set({ date: event.target.value })} aria-label={t("leadDaily.day")} />
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:col-span-2">
                    <input type="time" className={inputClass} value={row.startTime} onChange={(event) => set({ startTime: event.target.value })} aria-label={t("leadPlan.start")} />
                    <input type="time" className={inputClass} value={row.endTime} onChange={(event) => set({ endTime: event.target.value })} aria-label={t("leadPlan.end")} />
                    <button type="button" onClick={() => setTasks((current) => current.filter((item) => item.key !== row.key))} aria-label={t("common.delete")} className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-red-600 hover:bg-red-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              data-testid="convert-add-task"
              onClick={() => setTasks((current) => [...current, { key: Date.now() + current.length, title: "", taskType: "", assigneeId: assigned[0] ?? "", date: project.startDate, startTime: "", endTime: "", estimatedHours: "" }])}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 text-sm text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" /> {t("leadConvert.addTask")}
            </button>
          </section>
        ) : null}

        {step === "team" ? (
          <section className="space-y-4" data-testid="convert-step-team">
            <Field label={t("leadConvert.handlers")}>
              <EmployeeMultiSelect employees={employees} value={assigned} onChange={setAssigned} placeholder={t("leadConvert.handlersPlaceholder")} />
            </Field>
            {openSteps ? (
              <fieldset className="space-y-2 rounded-2xl border border-[var(--line)] p-3">
                <legend className="px-1 text-sm font-semibold text-slate-900">{t("leadConvert.openStepsTitle", { count: String(openSteps) })}</legend>
                {(["transfer", "close"] as const).map((mode) => (
                  <label key={mode} className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="radio" name="open-steps" className="mt-1" checked={openStepsMode === mode} onChange={() => setOpenStepsMode(mode)} data-testid={`convert-steps-${mode}`} />
                    <span>
                      <b className="text-slate-900">{t(`leadConvert.openSteps.${mode}` as MessageKey)}</b>
                      <span className="block text-xs text-slate-500">{t(`leadConvert.openSteps.${mode}Help` as MessageKey)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            <div className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-700" data-testid="convert-summary">
              <p className="mb-1 font-semibold text-slate-900">{t("leadConvert.summary")}</p>
              <ul className="list-inside list-disc space-y-0.5">
                <li>{existing ? t("leadConvert.linkTo", { name: existing.name }) : t("leadConvert.newClient", { name: client.name })}</li>
                {quoteMode !== "none" ? <li>{t("leadConvert.summaryQuote")}</li> : null}
                {withProject ? <li>{t("leadConvert.summaryProject", { name: project.name })}</li> : null}
                {withProject && tasks.filter((row) => row.title.trim()).length ? <li>{t("leadConvert.summaryTasks", { count: String(tasks.filter((row) => row.title.trim()).length) })}</li> : null}
                <li>{t("leadConvert.summaryWon")}</li>
              </ul>
            </div>
          </section>
        ) : null}

        {error ? <p className="text-sm text-red-600" data-testid="convert-error">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <GhostButton onClick={() => (index > 0 ? (setError(""), setStep(visibleSteps[index - 1]!)) : onClose())}>
            {index > 0 ? t("leadConvert.back") : t("common.cancel")}
          </GhostButton>
          {last ? (
            <PrimaryButton disabled={busy} onClick={() => void finish()} testId="convert-finish">
              <UserRoundCheck className="h-4 w-4" />
              {busy ? t("crm.saving") : t("leadConvert.finish")}
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={next} testId="convert-next">{t("leadConvert.next")}</PrimaryButton>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Shown after converting: links to the client card and the project. */
export function ConvertDoneNotice({ result, onClose }: { result: Extract<ConvertResult, { ok: true }>; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Modal title={t("leadConvert.doneTitle")} onClose={onClose}>
      <div className="space-y-4" data-testid="convert-done">
        <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-5 w-5" /> {t("leadConvert.doneText", { name: result.clientName })}</p>
        {result.needsManagerReview ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">{t("leadConvert.projectReview")}</p> : null}
        {result.taskErrors.length ? <p className="text-xs text-red-600">{t("leadConvert.taskErrors", { count: String(result.taskErrors.length) })}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Link href={`/clients/${result.clientId}`} className="inline-flex h-10 items-center rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white" data-testid="convert-open-client">
            {t("leadConvert.openClient")}
          </Link>
          {result.projectId ? (
            <Link href={`/projects/${result.projectId}`} className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700" data-testid="convert-open-project">
              {t("leadConvert.openProject")}
            </Link>
          ) : null}
          <GhostButton onClick={onClose}>{t("common.close")}</GhostButton>
        </div>
      </div>
    </Modal>
  );
}

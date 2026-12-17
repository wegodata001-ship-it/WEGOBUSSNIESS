"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Eye, FileArchive, Paperclip } from "lucide-react";
import { Field, GhostButton, Modal, PageHeader, PrimaryButton, StatusBadge, inputClass } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { deleteBusinessDocument, documentDownloadUrl, mutateBusiness, uploadBusinessDocument } from "@/lib/admin/api";
import { projectName, useBusinessCatalog } from "@/lib/admin/catalog";
import { labelOf } from "@/lib/admin/labels";
import { fetchTaskAttachmentUrl } from "@/lib/business/api";
import { ARCHIVE_SOURCES, documentSource, filterArchive, previewKind, type ArchiveRow, type ArchiveSource } from "@/lib/docs/archive-sources";
import type { MessageKey } from "@/lib/i18n/types";
import { DOCUMENT_CATEGORIES } from "@/types/document";
import { useWindowDraft } from "@/components/ui/use-window-draft";

export function DocumentsView({ embedded = false }: { embedded?: boolean }) {
  const { t } = useI18n();
  const { business } = useBusinessContext();
  const { data, loading, reload } = useBusinessCatalog(business?.id ?? null);
  const [projectId, setProjectId] = useState("");
  const [clientName, setClientName] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState<ArchiveSource | "">("");
  const [clientId, setClientId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [linked, setLinked] = useState<ArchiveRow[]>([]);
  const [preview, setPreview] = useState<{ row: ArchiveRow; url: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [layout, setLayout] = useState<"table" | "cards">("cards");
  // Draft: the typed name and note only — never the file (project / client / category are also the page filters).
  const win = useWindowDraft({
    form: "archiveUpload",
    recordId: "new",
    enabled: open,
    value: { name, note },
    baseline: { name: "", note: "" },
    onRestore: (draft) => {
      setName(draft.name);
      setNote(draft.note);
    },
    onClose: () => {
      setOpen(false);
      setName("");
      setNote("");
      setFile(null);
    },
  });

  // Links from a project / client card: /documents?view=archive&projectId=… or &clientId=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const project = params.get("projectId");
    const client = params.get("clientId");
    if (project) setProjectId(project);
    if (client) setClientId(client);
  }, []);

  const businessId = business?.id ?? null;
  const loadLinked = useCallback(async () => {
    if (!businessId) return;
    const response = await fetch(`/api/business/documents/linked-files?businessId=${encodeURIComponent(businessId)}`, { credentials: "include", cache: "no-store" });
    const payload = await response.json().catch(() => ({})) as { data?: Array<Omit<ArchiveRow, "createdAt" | "uploaderName" | "category"> & { createdAt: string | null }> };
    if (!response.ok || !Array.isArray(payload.data)) return;
    setLinked(payload.data.map((row) => ({ ...row, createdAt: row.createdAt ? new Date(row.createdAt) : null, uploaderName: "", category: "" })));
  }, [businessId]);
  useEffect(() => { void loadLinked(); }, [loadLinked]);

  const uploaderName = useCallback((row: Pick<ArchiveRow, "uploadedByEmployeeId" | "uploadedByUserId">) => {
    const employee = data.employees.find((item) => (row.uploadedByEmployeeId && item.id === row.uploadedByEmployeeId) || (row.uploadedByUserId && item.userId === row.uploadedByUserId));
    return employee ? employee.displayName || employee.name : "";
  }, [data.employees]);

  const allRows = useMemo<ArchiveRow[]>(() => [
    ...data.documents.map((doc): ArchiveRow => ({
      key: `doc:${doc.id}`,
      source: documentSource(doc),
      origin: "document",
      id: doc.id,
      name: doc.name || doc.fileName,
      contentType: doc.contentType,
      size: doc.size,
      projectId: doc.projectId,
      clientId: doc.clientId ?? null,
      clientName: doc.clientName,
      taskId: null,
      taskTitle: "",
      uploadedByUserId: doc.uploadedByUserId,
      uploadedByEmployeeId: null,
      uploaderName: "",
      createdAt: doc.createdAt,
      category: doc.category,
    })),
    ...linked,
  ].map((row) => ({ ...row, uploaderName: uploaderName(row) })), [data.documents, linked, uploaderName]);

  const rows = useMemo(() => filterArchive(allRows, { source, projectId, clientId, clientText: clientName, employeeId, category }, {
    clientNameOf: (id) => data.clients.find((item) => item.id === id)?.name ?? "",
    employeeUserId: (id) => data.employees.find((item) => item.id === id)?.userId ?? null,
  }), [allRows, category, clientId, clientName, data.clients, data.employees, employeeId, projectId, source]);

  if (loading) return <Spinner label={t("docs.loading")} />;

  async function upload() {
    if (!business?.id || !file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("businessId", business.id);
      form.set("file", file);
      form.set("name", name || file.name);
      form.set("projectId", projectId);
      form.set("clientName", clientName || (clientId ? data.clients.find((item) => item.id === clientId)?.name ?? "" : ""));
      form.set("clientId", clientId);
      form.set("category", category || "OTHER");
      form.set("note", note);
      await uploadBusinessDocument(form);
      win.forget();
      setOpen(false);
      setName("");
      setNote("");
      setFile(null);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  /** A short-lived link through the file's own module (its rules decide who may open it). */
  async function fileUrl(row: ArchiveRow) {
    if (!business?.id) return "";
    if (row.origin === "document") return (await documentDownloadUrl(business.id, row.id).catch(() => ({ url: "" }))).url ?? "";
    if (row.origin === "taskFile" && row.taskId) return (await fetchTaskAttachmentUrl(business.id, row.taskId, row.id)).url;
    if (row.origin === "systemFile" && row.projectId) {
      const response = await fetch(
        `/api/business/projects/${encodeURIComponent(row.projectId)}/system-files?businessId=${encodeURIComponent(business.id)}&fileId=${encodeURIComponent(row.id)}`,
        { credentials: "include", cache: "no-store" },
      );
      const payload = await response.json().catch(() => ({})) as { url?: string };
      return response.ok ? payload.url ?? "" : "";
    }
    return "";
  }

  async function openFile(row: ArchiveRow) {
    const url = await fileUrl(row);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  async function showPreview(row: ArchiveRow) {
    if (!previewKind(row.contentType, row.name)) return void openFile(row);
    const url = await fileUrl(row);
    if (url) setPreview({ row, url });
  }

  function clientLabel(row: ArchiveRow) {
    if (row.clientName) return row.clientName;
    return row.clientId ? data.clients.find((item) => item.id === row.clientId)?.name ?? "" : "";
  }

  function dateLabel(value: Date | null) {
    return value ? value.toLocaleDateString("en-GB") : "";
  }

  function sourceTag(row: ArchiveRow) {
    const tone = row.origin === "taskFile" ? "bg-sky-50 text-sky-700 ring-sky-200" : row.source === "quote" ? "bg-amber-50 text-amber-700 ring-amber-200" : row.source === "update" ? "bg-violet-50 text-violet-700 ring-violet-200" : "bg-slate-100 text-slate-600 ring-slate-200";
    return (
      <span data-testid="archive-source-tag" data-source={row.source} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${tone}`}>
        {row.origin === "taskFile" ? <Paperclip className="h-3 w-3" aria-hidden /> : null}
        {row.origin === "taskFile" ? t("archive.taskFileTag") : t(`archive.source.${row.source}` as MessageKey)}
      </span>
    );
  }

  function fileActions(row: ArchiveRow, compact = false) {
    const canPreview = Boolean(previewKind(row.contentType, row.name));
    return (
      <div className="flex flex-wrap gap-1">
        {canPreview ? <GhostButton onClick={() => void showPreview(row)}><span className="inline-flex items-center gap-1" data-testid="archive-preview"><Eye className="h-3.5 w-3.5" aria-hidden />{t("archive.preview")}</span></GhostButton> : null}
        <GhostButton onClick={() => void openFile(row)}><span className="inline-flex items-center gap-1" data-testid="archive-download"><Download className="h-3.5 w-3.5" aria-hidden />{t("archive.download")}</span></GhostButton>
        {row.origin === "document" ? (
          <>
            <GhostButton onClick={() => {
              const next = window.prompt(t("archive.promptName"), row.name);
              if (next && business?.id) void mutateBusiness({ businessId: business.id, action: "updateDocument", id: row.id, data: { name: next } }).then(reload);
            }}>{t("archive.rename")}</GhostButton>
            {compact ? null : (
              <GhostButton onClick={() => {
                const next = window.prompt(t("archive.promptCategory"), row.category);
                if (next && business?.id) void mutateBusiness({ businessId: business.id, action: "updateDocument", id: row.id, data: { category: next } }).then(reload);
              }}>{t("archive.moveCategory")}</GhostButton>
            )}
            <GhostButton disabled={busy} onClick={() => {
              if (!business?.id) return;
              void deleteBusinessDocument(business.id, row.id).then(reload);
            }}>{t("common.delete")}</GhostButton>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {embedded ? (
        <div className="flex justify-end"><PrimaryButton onClick={() => setOpen(true)}>+ {t("archive.upload")}</PrimaryButton></div>
      ) : (
      <PageHeader
        title={t("archive.title")}
        subtitle={t("archive.subtitle")}
        actions={<PrimaryButton onClick={() => setOpen(true)}>+ {t("archive.upload")}</PrimaryButton>}
      />
      )}
      <div className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="archive-filters">
        <select className={inputClass} data-testid="archive-filter-source" aria-label={t("archive.sourceLabel")} value={source} onChange={(event) => setSource(event.target.value as ArchiveSource | "")}>
          <option value="">{t("archive.allSources")}</option>
          {ARCHIVE_SOURCES.map((item) => <option key={item} value={item}>{t(`archive.source.${item}` as MessageKey)}</option>)}
        </select>
        <select className={inputClass} data-testid="archive-filter-project" aria-label={t("common.project")} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">{t("meetings.allProjects")}</option>
          {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className={inputClass} data-testid="archive-filter-client" aria-label={t("common.client")} value={clientId} onChange={(event) => setClientId(event.target.value)}>
          <option value="">{t("archive.allClients")}</option>
          {data.clients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className={inputClass} data-testid="archive-filter-employee" aria-label={t("common.employee")} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
          <option value="">{t("archive.allEmployees")}</option>
          {data.employees.map((item) => <option key={item.id} value={item.id}>{item.displayName || item.name}</option>)}
        </select>
        <input className={inputClass} placeholder={t("archive.clientText")} value={clientName} onChange={(event) => setClientName(event.target.value)} />
        <select className={inputClass} aria-label={t("common.category")} value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">{t("projects.allCategories")}</option>
          {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{labelOf(item)}</option>)}
        </select>
        <GhostButton onClick={() => setLayout(layout === "table" ? "cards" : "table")}>{layout === "table" ? t("archive.cardsView") : t("archive.tableView")}</GhostButton>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={FileArchive} title={t("archive.empty")} action={<PrimaryButton onClick={() => setOpen(true)}>+ {t("archive.upload")}</PrimaryButton>} />
      ) : (
        <>
          <div className={`grid gap-3 md:grid-cols-2 xl:grid-cols-3 ${layout === "table" ? "md:hidden" : ""}`}>
            {rows.map((row) => (
              <article key={row.key} data-testid="archive-row" data-origin={row.origin} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-words font-medium">{row.name}</p>
                  {sourceTag(row)}
                </div>
                <dl className="mt-2 space-y-0.5 text-xs text-slate-500">
                  {row.taskTitle ? <div data-testid="archive-row-task">{t("archive.taskLine", { title: row.taskTitle })}</div> : null}
                  <div>{[row.projectId ? projectName(data.projects, row.projectId) : "", clientLabel(row), row.origin === "document" ? labelOf(row.category) : ""].filter(Boolean).join(" · ") || "—"}</div>
                  {row.uploaderName || row.createdAt ? <div>{t("archive.uploadedLine", { name: row.uploaderName || "—", date: dateLabel(row.createdAt) })}</div> : null}
                </dl>
                <div className="mt-3">{fileActions(row, true)}</div>
              </article>
            ))}
          </div>
          {layout === "table" ? (
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-3 text-start">{t("common.name")}</th>
                    <th className="px-3 py-3 text-start">{t("archive.sourceLabel")}</th>
                    <th className="px-3 py-3 text-start">{t("common.project")}</th>
                    <th className="px-3 py-3 text-start">{t("common.client")}</th>
                    <th className="px-3 py-3 text-start">{t("archive.uploadedBy")}</th>
                    <th className="px-3 py-3 text-start">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className="border-t border-slate-100" data-testid="archive-table-row">
                      <td className="px-3 py-3">
                        <div className="font-medium">{row.name}</div>
                        {row.taskTitle ? <div className="text-xs text-slate-500">{t("archive.taskLine", { title: row.taskTitle })}</div> : null}
                      </td>
                      <td className="px-3 py-3"><div className="flex flex-col items-start gap-1">{sourceTag(row)}{row.origin === "document" ? <StatusBadge value={row.category} label={labelOf(row.category)} /> : null}</div></td>
                      <td className="px-3 py-3">{row.projectId ? projectName(data.projects, row.projectId) : "—"}</td>
                      <td className="px-3 py-3">{clientLabel(row) || "—"}</td>
                      <td className="px-3 py-3 text-xs text-slate-500">{row.uploaderName || "—"}<br />{dateLabel(row.createdAt)}</td>
                      <td className="px-3 py-3">{fileActions(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}

      {preview ? (
        <Modal title={preview.row.name} onClose={() => setPreview(null)}>
          <div className="space-y-3" data-testid="archive-preview-modal">
            {previewKind(preview.row.contentType, preview.row.name) === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.url} alt={preview.row.name} className="mx-auto max-h-[70vh] max-w-full rounded-xl object-contain" />
            ) : (
              <iframe src={preview.url} title={preview.row.name} className="h-[70vh] w-full rounded-xl border border-slate-200 bg-white" />
            )}
            <div className="flex justify-end">
              <GhostButton onClick={() => window.open(preview.url, "_blank", "noopener,noreferrer")}><span className="inline-flex items-center gap-1"><Download className="h-3.5 w-3.5" aria-hidden />{t("archive.download")}</span></GhostButton>
            </div>
          </div>
        </Modal>
      ) : null}

      {open ? (
        <Modal title={t("archive.upload")} onClose={win.requestClose}>
          <div className="grid gap-3">
            {win.notice}
            <Field label={t("common.name")}><input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <Field label={t("common.file")}><input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></Field>
            <Field label={t("common.project")}>
              <select className={inputClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                <option value="">{t("projects.none")}</option>
                {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label={t("common.client")}><input className={inputClass} value={clientName} onChange={(event) => setClientName(event.target.value)} /></Field>
            <Field label={t("common.category")}>
              <select className={inputClass} value={category} onChange={(event) => setCategory(event.target.value)}>
                {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{labelOf(item)}</option>)}
              </select>
            </Field>
            <Field label={t("common.note")}><textarea className={`${inputClass} h-20 py-2`} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {win.unsavedLabel ? <div className="me-auto">{win.unsavedLabel}</div> : null}
              <GhostButton onClick={win.requestClose}>{t("common.cancel")}</GhostButton>
              <PrimaryButton disabled={busy || !file} onClick={() => void upload()}>{t("archive.upload")}</PrimaryButton>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

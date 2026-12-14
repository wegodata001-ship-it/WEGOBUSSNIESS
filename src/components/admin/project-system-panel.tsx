"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Field, GhostButton, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useBusinessContext } from "@/components/providers/business-context";
import { useI18n } from "@/components/providers/i18n-provider";
import { DraftRestoredNotice, UnsavedChangesBar } from "@/components/ui/unsaved-changes";
import { EDIT_ACCESS_LINK_EVENT } from "@/components/projects/project-access-block";
import { draftStorageKey } from "@/lib/forms/form-draft";
import { useFormDraft } from "@/lib/forms/use-form-draft";
import { useUnsavedGuard } from "@/lib/forms/use-unsaved-guard";
import { EmptyState } from "@/components/ui/empty-state";
import { ReleaseTag } from "@/components/projects/release-tag";
import { mutateBusiness } from "@/lib/admin/api";
import { employeeName } from "@/lib/admin/catalog";
import { resolveProjectSystemFormSync } from "@/lib/admin/project-system-form-state";
import { PROJECT_SYSTEM_ALLOWED_EXT, PROJECT_SYSTEM_FILE_MAX_BYTES } from "@/lib/admin/project-system-rules";
import type { Employee } from "@/types/employee";
import type { Project } from "@/types/department";
import {
  emptyProjectSystemDetails,
  PROJECT_DB_KINDS,
  PROJECT_HOSTING_KINDS,
  type ProjectSystemDetails,
  type ProjectSystemFile,
} from "@/types/project-system";
import { ExternalLink, FileArchive, KeyRound } from "lucide-react";
import { DateField } from "@/components/ui/date-fields";
import { confirmDelete } from "@/components/ui/confirm-delete";

type Props = {
  businessId: string;
  project: Project;
  employees: Employee[];
  canManage: boolean;
  onSaved: () => void;
};

const ACCEPT = Array.from(PROJECT_SYSTEM_ALLOWED_EXT).map((ext) => `.${ext}`).join(",");

export function ProjectSystemPanel({
  businessId,
  project,
  employees,
  canManage,
  onSaved,
}: Props) {
  const { t } = useI18n();
  const { user } = useBusinessContext();
  const [form, setForm] = useState<ProjectSystemDetails>(() => project.systemDetails ?? emptyProjectSystemDetails());
  /** What the server has for this project — the form is "dirty" when it differs. */
  const [baseline, setBaseline] = useState<ProjectSystemDetails>(form);
  const draft = useFormDraft({
    key: canManage ? draftStorageKey({ userId: user?.id, businessId, form: "projectSystem", recordId: project.id }) : null,
    value: form,
    baseline,
    onRestore: setForm,
  });
  const dirty = canManage && draft.dirty;
  useUnsavedGuard(dirty, t("forms.unsaved.confirmLeave"));
  // The system link is edited in the access block at the top of the card; shown here read-only.
  const systemUrl = project.systemDetails?.systemUrl ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [files, setFiles] = useState<ProjectSystemFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const boundProjectIdRef = useRef<string | null>(project.id);

  useEffect(() => {
    const sync = resolveProjectSystemFormSync({
      previousProjectId: boundProjectIdRef.current,
      nextProjectId: project.id,
      dirty,
      incoming: project.systemDetails,
      current: form,
    });
    if (sync.didReset) {
      boundProjectIdRef.current = project.id;
      setForm(sync.form);
      setBaseline(sync.form);
      setSaved(false);
      setError("");
    }
    // Intentionally ignore project.systemDetails identity changes while editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const loadExtras = useCallback(async () => {
    const filesRes = await fetch(`/api/business/projects/${encodeURIComponent(project.id)}/system-files?businessId=${encodeURIComponent(businessId)}`, { credentials: "include" });
    const filesPayload = await filesRes.json().catch(() => ({})) as { files?: ProjectSystemFile[] };
    if (filesRes.ok) setFiles(filesPayload.files ?? []);
  }, [businessId, project.id]);

  useEffect(() => {
    void loadExtras();
  }, [loadExtras]);

  function patch<K extends keyof ProjectSystemDetails>(key: K, value: ProjectSystemDetails[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  async function save() {
    if (!canManage) return;
    setBusy(true);
    setError("");
    const snapshot = form;
    try {
      await mutateBusiness({
        businessId,
        action: "updateProjectSystemDetails",
        id: project.id,
        data: {
          systemName: snapshot.systemName,
          systemDescription: snapshot.systemDescription,
          // systemUrl is set from the access block; username lives in the access rows.
          adminUrl: snapshot.adminUrl,
          githubUrl: snapshot.githubUrl,
          databaseKind: snapshot.databaseKind,
          databaseNotes: snapshot.databaseNotes,
          hostingKind: snapshot.hostingKind,
          hostingNotes: snapshot.hostingNotes,
          domain: snapshot.domain,
          domainRenewalDate: snapshot.domainRenewalDate,
          ownerEmployeeId: snapshot.ownerEmployeeId,
          technicalNotes: snapshot.technicalNotes,
        },
      });
      setForm(snapshot);
      setBaseline(snapshot);
      draft.clear();
      setSaved(true);
      onSaved();
    } catch (err) {
      // Keep typed values intact on failure (the draft stays in the browser too).
      setForm(snapshot);
      const code = err instanceof Error ? err.message : "SAVE_FAILED";
      setError(code === "PASSWORD_PLAINTEXT_FORBIDDEN"
        ? t("projects.system.passwordDisabled")
        : t("projects.system.saveFailed"));
      setSaved(false);
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File | null) {
    if (!file || !canManage) return;
    if (file.size > PROJECT_SYSTEM_FILE_MAX_BYTES) {
      setError(t("projects.system.fileTooLarge"));
      return;
    }
    setUploading(true);
    setError("");
    try {
      const body = new FormData();
      body.set("businessId", businessId);
      body.set("file", file);
      const response = await fetch(`/api/business/projects/${encodeURIComponent(project.id)}/system-files`, {
        method: "POST",
        credentials: "include",
        body,
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (payload.error === "SECRET_FILE_DENIED") setError(t("projects.system.secretDenied"));
        else if (payload.error === "FILE_TYPE") setError(t("projects.system.fileType"));
        else setError(t("projects.system.uploadFailed"));
        return;
      }
      await loadExtras();
    } finally {
      setUploading(false);
    }
  }

  async function removeFile(fileId: string) {
    if (!canManage) return;
    const target = files.find((item) => item.id === fileId);
    if (!(await confirmDelete(target?.name || target?.fileName || ""))) return;
    const response = await fetch(
      `/api/business/projects/${encodeURIComponent(project.id)}/system-files?businessId=${encodeURIComponent(businessId)}&fileId=${encodeURIComponent(fileId)}`,
      { method: "DELETE", credentials: "include" },
    );
    if (response.ok) await loadExtras();
  }

  async function downloadFile(fileId: string) {
    const response = await fetch(
      `/api/business/projects/${encodeURIComponent(project.id)}/system-files?businessId=${encodeURIComponent(businessId)}&fileId=${encodeURIComponent(fileId)}`,
      { credentials: "include" },
    );
    const payload = await response.json().catch(() => ({})) as { url?: string };
    if (response.ok && payload.url) window.open(payload.url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-5">
      {draft.restored && canManage ? (
        <DraftRestoredNotice onDiscard={() => { draft.clear(); setForm(baseline); }} />
      ) : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Field label={t("projects.system.name")}>
          <input className={inputClass} disabled={!canManage} value={form.systemName} onChange={(e) => patch("systemName", e.target.value)} />
        </Field>
        <Field label={t("projects.system.owner")}>
          <select
            className={inputClass}
            disabled={!canManage}
            value={form.ownerEmployeeId ?? ""}
            onChange={(e) => patch("ownerEmployeeId", e.target.value || null)}
          >
            <option value="">{t("projects.none")}</option>
            {employees.filter((item) => item.active !== false && item.status !== "INACTIVE").map((item) => (
              <option key={item.id} value={item.id}>{employeeName(employees, item.id)}</option>
            ))}
          </select>
        </Field>
        <Field label={t("projects.system.description")}>
          <textarea className={`${inputClass} h-24 py-2`} disabled={!canManage} value={form.systemDescription} onChange={(e) => patch("systemDescription", e.target.value)} />
        </Field>
        <Field label={t("projects.system.notes")}>
          <textarea className={`${inputClass} h-24 py-2`} disabled={!canManage} value={form.technicalNotes} onChange={(e) => patch("technicalNotes", e.target.value)} />
          <NoSecretsHint />
        </Field>
        <div>
          {/* Not a <Field> (label): the edit button inside must not fire on a click on the caption. */}
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{t("projects.system.url")}</span>
          <div className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm" data-testid="system-url-readonly">
            {systemUrl ? (
              <a href={systemUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="flex min-w-0 items-center gap-1.5 text-[var(--brand-primary)] hover:underline">
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span className="truncate">{systemUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
              </a>
            ) : (
              <span className="text-slate-500">{t("pc.system.noUrl")}</span>
            )}
          </div>
          {canManage ? (
            <button
              type="button"
              className="mt-1 text-xs font-medium text-[var(--brand-primary)] hover:underline"
              onClick={() => {
                document.getElementById("project-access")?.scrollIntoView({ behavior: "smooth", block: "start" });
                window.dispatchEvent(new Event(EDIT_ACCESS_LINK_EVENT));
              }}
            >
              {t("pc.system.urlReadOnly")}
            </button>
          ) : null}
        </div>
        <Field label={t("projects.system.adminUrl")}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input className={inputClass} disabled={!canManage} value={form.adminUrl ?? ""} onChange={(e) => patch("adminUrl", e.target.value || null)} placeholder="https://" />
            {form.adminUrl ? (
              <a href={form.adminUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 px-3 text-sm text-[var(--brand-primary)]">
                {t("common.open")}
              </a>
            ) : null}
          </div>
        </Field>
        <div className="flex items-start gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2,#fbf6ee)] px-3 py-2.5 text-sm text-slate-600 xl:col-span-2">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
          <span>{t("pc.access.movedHint")}</span>
        </div>
        <Field label={t("projects.system.github")}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input className={inputClass} disabled={!canManage} value={form.githubUrl ?? ""} onChange={(e) => patch("githubUrl", e.target.value || null)} placeholder="https://github.com/..." />
            {form.githubUrl ? (
              <a href={form.githubUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 px-3 text-sm text-[var(--brand-primary)]">
                {t("common.open")}
              </a>
            ) : null}
          </div>
        </Field>
        <Field label={t("projects.system.domain")}>
          <input className={inputClass} disabled={!canManage} value={form.domain} onChange={(e) => patch("domain", e.target.value)} />
        </Field>
        <Field label={t("projects.system.domainRenewal")}>
          <DateField clearable disabled={!canManage} value={form.domainRenewalDate ?? ""} onChange={(next) => patch("domainRenewalDate", next || null)} />
        </Field>
        <Field label={t("projects.system.database")}>
          <select className={inputClass} disabled={!canManage} value={form.databaseKind ?? ""} onChange={(e) => patch("databaseKind", (e.target.value || null) as ProjectSystemDetails["databaseKind"])}>
            <option value="">{t("projects.none")}</option>
            {PROJECT_DB_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </Field>
        <Field label={t("projects.system.databaseNotes")}>
          <input className={inputClass} disabled={!canManage} value={form.databaseNotes} onChange={(e) => patch("databaseNotes", e.target.value)} />
          <NoSecretsHint />
        </Field>
        <Field label={t("projects.system.hosting")}>
          <select className={inputClass} disabled={!canManage} value={form.hostingKind ?? ""} onChange={(e) => patch("hostingKind", (e.target.value || null) as ProjectSystemDetails["hostingKind"])}>
            <option value="">{t("projects.none")}</option>
            {PROJECT_HOSTING_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </Field>
        <Field label={t("projects.system.hostingNotes")}>
          <input className={inputClass} disabled={!canManage} value={form.hostingNotes} onChange={(e) => patch("hostingNotes", e.target.value)} />
          <NoSecretsHint />
        </Field>
      </div>

      {error ? <p className="text-sm text-rose-600" role="alert">{error}</p> : null}
      {saved && !dirty ? <p className="text-sm text-emerald-700" role="status">{t("projects.system.saved")}</p> : null}
      <UnsavedChangesBar visible={dirty}>
        <PrimaryButton disabled={busy} onClick={() => void save()}>
          {busy ? t("work.saving") : t("common.save")}
        </PrimaryButton>
      </UnsavedChangesBar>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">{t("projects.system.files")}</h3>
          {canManage ? (
            <label className="inline-flex cursor-pointer items-center rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">
              {uploading ? t("common.loading") : t("projects.system.upload")}
              <input type="file" accept={ACCEPT} className="hidden" disabled={uploading} onChange={(e) => void upload(e.target.files?.[0] ?? null)} />
            </label>
          ) : null}
        </div>
        <p className="mb-3 text-xs text-slate-500">{t("projects.system.filesHint")}</p>
        {files.length ? files.map((file) => (
          <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2 text-sm first:border-0">
            <span className="flex min-w-0 items-center gap-2">
              <button type="button" className="truncate text-start text-[var(--brand-primary)]" onClick={() => void downloadFile(file.id)}>{file.name || file.fileName}</button>
              {file.kind === "RELEASE" ? <ReleaseTag /> : null}
            </span>
            {/* A release document is removed together with its release ("updates & fixes" tab). */}
            {canManage && file.kind !== "RELEASE" ? <GhostButton onClick={() => void removeFile(file.id)}>{t("common.delete")}</GhostButton> : null}
          </div>
        )) : <EmptyState icon={FileArchive} title={t("projects.system.noFiles")} />}
      </div>

    </div>
  );
}

/** Under free-text fields that tend to collect secrets. */
function NoSecretsHint() {
  const { t } = useI18n();
  return <p className="mt-1 text-xs text-slate-500" data-testid="no-secrets-hint">{t("pc.system.noSecrets")}</p>;
}

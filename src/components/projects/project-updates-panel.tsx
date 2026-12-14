"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, FileText, Link2, Rocket, Trash2, Wrench } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { DateField } from "@/components/ui/date-fields";
import { EmptyState } from "@/components/ui/empty-state";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import {
  RELEASE_DOC_ACCEPT,
  isReleaseDocument,
  unassignedFixes,
  type ProjectFix,
  type ProjectRelease,
} from "@/lib/admin/project-updates-rules";
import { parseDurationInput } from "@/lib/work-log/rules";
import type { MessageKey } from "@/lib/i18n/types";
import type { Employee } from "@/types/employee";
import type { Task } from "@/types/task";
import { useWindowDraft } from "@/components/ui/use-window-draft";

export type ProjectUpdatesState = {
  fixes: ProjectFix[];
  releases: ProjectRelease[];
  canAdd: boolean;
  canDelete: boolean;
};

const ERROR_KEYS: Record<string, MessageKey> = {
  DOCUMENT_REQUIRED: "pc.updates.docRequired",
  DOCUMENT_TYPE: "pc.updates.docType",
  FILE_TOO_LARGE: "pc.updates.docTooLarge",
  SECRET_FILE_DENIED: "projects.system.secretDenied",
  NAME_REQUIRED: "pc.updates.nameRequired",
  DESCRIPTION_REQUIRED: "pc.updates.descriptionRequired",
  BAD_LINK: "pc.access.badLink",
  BAD_MINUTES: "pc.updates.badTime",
  FORBIDDEN: "pc.updates.forbidden",
};

function updatesUrl(businessId: string, projectId: string) {
  return `/api/business/projects/${encodeURIComponent(projectId)}/updates?businessId=${encodeURIComponent(businessId)}`;
}

/** Fixes and releases of a project; shared by the tab and the overview ("last update"). */
export function useProjectUpdates(businessId: string | null, projectId: string) {
  const [state, setState] = useState<ProjectUpdatesState | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    if (!businessId || !projectId) return;
    try {
      const response = await fetch(updatesUrl(businessId, projectId), { credentials: "include", cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as ProjectUpdatesState & { error?: string };
      if (!response.ok) {
        setFailed(true);
        return;
      }
      setFailed(false);
      setState({ fixes: payload.fixes ?? [], releases: payload.releases ?? [], canAdd: Boolean(payload.canAdd), canDelete: Boolean(payload.canDelete) });
    } catch {
      setFailed(true);
    }
  }, [businessId, projectId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { updates: state, failed, reload };
}

export function formatUpdateDate(date: string, locale: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || "—";
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-IL-u-nu-latn" : "he-IL-u-nu-latn", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

type FixDraft = { date: string; description: string; doerEmployeeId: string; duration: string; taskId: string };
type ReleaseDraft = { date: string; name: string; notes: string; link: string; fixIds: string[]; file: File | null };

export function ProjectUpdatesPanel({
  businessId,
  projectId,
  today,
  myEmployeeId,
  employees,
  tasks,
  updates,
  failed,
  reload,
}: {
  businessId: string;
  projectId: string;
  today: string;
  myEmployeeId: string | null;
  employees: Employee[];
  tasks: Task[];
  updates: ProjectUpdatesState | null;
  failed: boolean;
  reload: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [fixDraft, setFixDraft] = useState<FixDraft | null>(null);
  const [releaseDraft, setReleaseDraft] = useState<ReleaseDraft | null>(null);
  const blankFix: FixDraft = { date: today, description: "", doerEmployeeId: myEmployeeId ?? "", duration: "", taskId: "" };
  const blankRelease: ReleaseDraft = { date: today, name: "", notes: "", link: "", fixIds: [], file: null };
  const fixWin = useWindowDraft<FixDraft>({
    form: "projectFix",
    recordId: projectId,
    enabled: Boolean(fixDraft),
    value: fixDraft ?? blankFix,
    baseline: blankFix,
    onRestore: (draft) => setFixDraft(draft),
    onClose: () => setFixDraft(null),
  });
  // The attached document is never part of the draft — only the typed fields.
  const { file: _releaseFile, ...releaseFields } = releaseDraft ?? blankRelease;
  void _releaseFile;
  const { file: _blankFile, ...blankReleaseFields } = blankRelease;
  void _blankFile;
  const releaseWin = useWindowDraft<Omit<ReleaseDraft, "file">>({
    form: "projectRelease",
    recordId: projectId,
    enabled: Boolean(releaseDraft),
    value: releaseFields,
    baseline: blankReleaseFields,
    // Fixes taken by another release since the draft was written are left out.
    onRestore: (draft) => setReleaseDraft((current) => ({
      ...draft,
      fixIds: draft.fixIds.filter((id) => unassignedFixes(updates?.fixes ?? []).some((fix) => fix.id === id)),
      file: current?.file ?? null,
    })),
    onClose: () => setReleaseDraft(null),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const nameOf = useCallback(
    (id: string | null) => (id ? employees.find((item) => item.id === id)?.displayName || "—" : "—"),
    [employees],
  );
  const taskTitle = useCallback((id: string | null) => (id ? tasks.find((task) => task.id === id)?.title ?? "" : ""), [tasks]);
  const fixById = useMemo(() => new Map((updates?.fixes ?? []).map((fix) => [fix.id, fix])), [updates?.fixes]);
  const freeFixes = useMemo(() => unassignedFixes(updates?.fixes ?? []), [updates?.fixes]);
  const activeEmployees = employees.filter((item) => item.active !== false && item.status !== "INACTIVE");

  function errorText(code: string) {
    return t(ERROR_KEYS[code] ?? "pc.updates.failed");
  }

  async function postJson(body: Record<string, unknown>) {
    try {
      const response = await fetch(`/api/business/projects/${encodeURIComponent(projectId)}/updates`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, ...body }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      return response.ok ? null : payload.error || "FAILED";
    } catch {
      return "NETWORK";
    }
  }

  const parsedDuration = fixDraft?.duration.trim() ? parseDurationInput(fixDraft.duration) : null;
  const durationInvalid = Boolean(fixDraft?.duration.trim()) && parsedDuration === null;

  async function saveFix() {
    if (!fixDraft || durationInvalid) return;
    setBusy(true);
    setError("");
    const failure = await postJson({
      action: "addFix",
      fix: {
        date: fixDraft.date,
        description: fixDraft.description,
        doerEmployeeId: fixDraft.doerEmployeeId || null,
        minutes: parsedDuration,
        taskId: fixDraft.taskId || null,
      },
    });
    setBusy(false);
    if (failure) {
      setError(errorText(failure));
      return;
    }
    fixWin.forget();
    setFixDraft(null);
    await reload();
  }

  async function saveRelease() {
    if (!releaseDraft?.file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("businessId", businessId);
      body.set("action", "addRelease");
      body.set("release", JSON.stringify({
        date: releaseDraft.date,
        name: releaseDraft.name,
        notes: releaseDraft.notes,
        link: releaseDraft.link,
        fixIds: releaseDraft.fixIds,
      }));
      body.set("file", releaseDraft.file);
      const response = await fetch(`/api/business/projects/${encodeURIComponent(projectId)}/updates`, { method: "POST", credentials: "include", body });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(errorText(payload.error || "FAILED"));
        return;
      }
      releaseWin.forget();
      setReleaseDraft(null);
      await reload();
    } catch {
      setError(errorText("NETWORK"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(kind: "fix" | "release", id: string, label: string) {
    if (!window.confirm(t(kind === "release" ? "pc.updates.deleteReleaseConfirm" : "pc.updates.deleteFixConfirm", { name: label }))) return;
    setBusy(true);
    setError("");
    const failure = await postJson({ action: "delete", kind, id });
    setBusy(false);
    if (failure) {
      setError(errorText(failure));
      return;
    }
    await reload();
  }

  async function openDocument(fileId: string) {
    const response = await fetch(
      `/api/business/projects/${encodeURIComponent(projectId)}/system-files?businessId=${encodeURIComponent(businessId)}&fileId=${encodeURIComponent(fileId)}`,
      { credentials: "include" },
    );
    const payload = (await response.json().catch(() => ({}))) as { url?: string };
    if (response.ok && payload.url) window.open(payload.url, "_blank", "noopener,noreferrer");
    else setError(t("pc.updates.docOpenFailed"));
  }

  if (failed && !updates) return <p className="text-sm text-slate-500">{t("pc.updates.loadFailed")}</p>;
  if (!updates) return <div className="h-32 animate-pulse rounded-2xl bg-[var(--surface-2)]" />;

  const docFile = releaseDraft?.file ?? null;
  const docOk = Boolean(docFile && isReleaseDocument(docFile.name));

  return (
    <div className="space-y-4" data-testid="project-updates">
      {updates.canAdd ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { setError(""); setFixDraft({ date: today, description: "", doerEmployeeId: myEmployeeId ?? "", duration: "", taskId: "" }); }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-sm font-semibold text-slate-800 hover:bg-[var(--surface-2)]"
            data-testid="add-fix"
          >
            <Wrench className="h-4 w-4 text-[var(--brand-gold-deep)]" /> {t("pc.updates.addFix")}
          </button>
          <button
            type="button"
            onClick={() => { setError(""); setReleaseDraft({ date: today, name: "", notes: "", link: "", fixIds: [], file: null }); }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brand-navy)] px-3 text-sm font-semibold text-white hover:bg-[var(--brand-navy-2)] dark:bg-[var(--brand-primary)]"
            data-testid="add-release"
          >
            <Rocket className="h-4 w-4 text-[var(--brand-gold-light)] dark:text-white" /> {t("pc.updates.addRelease")}
          </button>
        </div>
      ) : null}
      {error && !fixDraft && !releaseDraft ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Releases: a timeline of cards */}
        <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-[var(--shadow)]">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
            <Rocket className="h-4 w-4 text-[var(--brand-primary)]" /> {t("pc.updates.releases")}
          </h2>
          {updates.releases.length ? (
            <ol className="relative space-y-4 ps-6 before:absolute before:inset-y-1 before:start-[7px] before:w-0.5 before:rounded-full before:bg-[var(--line-strong)]">
              {updates.releases.map((release, index) => (
                <li key={release.id} className="relative" data-testid="release-card">
                  <span
                    aria-hidden
                    className={`absolute -start-6 top-3 h-4 w-4 rounded-full border-2 border-[var(--surface)] ${index === 0 ? "bg-[var(--brand-primary)]" : "bg-[var(--brand-gold)]"}`}
                  />
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-500">{formatUpdateDate(release.date, locale)}</p>
                        <p className="truncate text-base font-bold text-slate-900">{release.name}</p>
                      </div>
                      {updates.canDelete ? (
                        <button type="button" disabled={busy} onClick={() => void remove("release", release.id, release.name)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={t("common.delete")}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                    {release.fixIds.length ? (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {release.fixIds.map((id) => {
                          const fix = fixById.get(id);
                          return fix ? (
                            <li key={id} className="flex gap-2"><Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--brand-gold-deep)]" />{fix.description}</li>
                          ) : null;
                        })}
                      </ul>
                    ) : null}
                    {release.notes ? <p className="mt-2 whitespace-pre-line text-sm text-slate-600">{release.notes}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {release.fileId ? (
                        <button type="button" onClick={() => void openDocument(release.fileId!)} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]">
                          <FileText className="h-4 w-4" /> {t("pc.updates.openDoc")}
                        </button>
                      ) : null}
                      {release.link ? (
                        <a href={release.link} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--line-strong)] px-3 text-sm font-medium text-slate-700 hover:bg-[var(--surface-3)]">
                          <ExternalLink className="h-4 w-4" /> {t("pc.updates.openLink")}
                        </a>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : <EmptyState icon={Rocket} title={t("pc.updates.noReleases")} />}
        </section>

        {/* Fixes: newest first */}
        <section className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-[var(--shadow)]">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
            <Wrench className="h-4 w-4 text-[var(--brand-gold-deep)]" /> {t("pc.updates.fixes")}
          </h2>
          {updates.fixes.length ? (
            <ul className="divide-y divide-[var(--line)]">
              {updates.fixes.map((fix) => {
                const release = fix.releaseId ? updates.releases.find((item) => item.id === fix.releaseId) : null;
                const meta = [
                  formatUpdateDate(fix.date, locale),
                  fix.doerEmployeeId ? nameOf(fix.doerEmployeeId) : "",
                  fix.minutes ? formatHoursMinutes(fix.minutes) : "",
                ].filter(Boolean);
                return (
                  <li key={fix.id} className="flex items-start gap-3 py-3" data-testid="fix-row">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${release ? "bg-[var(--brand-sage)]" : "bg-[var(--brand-gold)]"}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-line text-sm text-slate-900">{fix.description}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                        {meta.map((item, index) => <span key={index} dir={index === 2 ? "ltr" : undefined}>{item}</span>)}
                        {fix.taskId && taskTitle(fix.taskId) ? (
                          <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" />{taskTitle(fix.taskId)}</span>
                        ) : null}
                        {release ? (
                          <span className="rounded-full bg-[rgb(94_122_104/0.14)] px-2 py-0.5 font-medium text-[var(--brand-sage)] dark:text-[#a7c4b0]">{release.name}</span>
                        ) : null}
                        {fix.legacy ? <span className="rounded-full bg-[var(--surface-3)] px-2 py-0.5">{t("pc.updates.legacyLog")}</span> : null}
                      </p>
                    </div>
                    {updates.canDelete ? (
                      <button type="button" disabled={busy} onClick={() => void remove("fix", fix.id, fix.description.slice(0, 40))} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={t("common.delete")}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState icon={Wrench} title={t("pc.updates.noFixes")} />}
        </section>
      </div>

      {fixDraft ? (
        <Modal
          title={t("pc.updates.addFix")}
          onClose={fixWin.requestClose}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              {fixWin.unsavedLabel ? <div className="sm:me-auto">{fixWin.unsavedLabel}</div> : null}
              <GhostButton onClick={fixWin.requestClose}>{t("common.cancel")}</GhostButton>
              <PrimaryButton disabled={busy || !fixDraft.description.trim() || durationInvalid} onClick={() => void saveFix()}>
                {busy ? t("work.saving") : t("common.save")}
              </PrimaryButton>
            </div>
          }
        >
          <div className="grid gap-4 md:grid-cols-2" data-testid="fix-form">
            {fixWin.notice ? <div className="md:col-span-2">{fixWin.notice}</div> : null}
            <Field label={t("pc.updates.date")}>
              <DateField value={fixDraft.date} today={today} onChange={(date) => setFixDraft({ ...fixDraft, date: date || today })} />
            </Field>
            <Field label={t("pc.updates.doer")}>
              <select className={inputClass} value={fixDraft.doerEmployeeId} onChange={(event) => setFixDraft({ ...fixDraft, doerEmployeeId: event.target.value })}>
                <option value="">—</option>
                {activeEmployees.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
              </select>
            </Field>
            <div className="md:col-span-2">
              <Field label={t("pc.updates.fixDescription")}>
                <textarea className={`${inputClass} h-24 py-2`} value={fixDraft.description} onChange={(event) => setFixDraft({ ...fixDraft, description: event.target.value })} autoFocus />
              </Field>
            </div>
            <Field label={t("pc.updates.timeOptional")}>
              <input className={inputClass} dir="ltr" inputMode="decimal" placeholder="1:30" value={fixDraft.duration} onChange={(event) => setFixDraft({ ...fixDraft, duration: event.target.value })} />
              {durationInvalid ? <p className="mt-1 text-xs text-red-600">{t("pc.updates.badTime")}</p> : null}
            </Field>
            <Field label={t("pc.updates.taskOptional")}>
              <select className={inputClass} value={fixDraft.taskId} onChange={(event) => setFixDraft({ ...fixDraft, taskId: event.target.value })}>
                <option value="">—</option>
                {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
              </select>
            </Field>
            {error ? <p className="text-sm text-red-600 md:col-span-2" role="alert">{error}</p> : null}
          </div>
        </Modal>
      ) : null}

      {releaseDraft ? (
        <Modal
          title={t("pc.updates.addRelease")}
          onClose={releaseWin.requestClose}
          footer={
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              {!docOk ? <p className="text-xs text-slate-500 sm:me-auto">{t("pc.updates.docNeededHint")}</p> : releaseWin.unsavedLabel ? <div className="sm:me-auto">{releaseWin.unsavedLabel}</div> : null}
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <GhostButton onClick={releaseWin.requestClose}>{t("common.cancel")}</GhostButton>
                <PrimaryButton disabled={busy || !docOk || !releaseDraft.name.trim()} onClick={() => void saveRelease()}>
                  {busy ? t("work.saving") : t("common.save")}
                </PrimaryButton>
              </div>
            </div>
          }
        >
          <div className="grid gap-4 md:grid-cols-2" data-testid="release-form">
            {releaseWin.notice ? <div className="md:col-span-2">{releaseWin.notice}</div> : null}
            <Field label={t("pc.updates.date")}>
              <DateField value={releaseDraft.date} today={today} onChange={(date) => setReleaseDraft({ ...releaseDraft, date: date || today })} />
            </Field>
            <Field label={t("pc.updates.releaseName")}>
              <input className={inputClass} value={releaseDraft.name} placeholder={t("pc.updates.releaseNamePlaceholder")} onChange={(event) => setReleaseDraft({ ...releaseDraft, name: event.target.value })} autoFocus />
            </Field>
            <div className="md:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">{t("pc.updates.includedFixes")}</span>
              {freeFixes.length ? (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-2">
                  {freeFixes.map((fix) => {
                    const checked = releaseDraft.fixIds.includes(fix.id);
                    return (
                      <label key={fix.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--surface-3)]">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={checked}
                          onChange={() => setReleaseDraft({
                            ...releaseDraft,
                            fixIds: checked ? releaseDraft.fixIds.filter((id) => id !== fix.id) : [...releaseDraft.fixIds, fix.id],
                          })}
                        />
                        <span className="min-w-0">
                          <span className="block text-slate-800">{fix.description}</span>
                          <span className="block text-xs text-slate-500">{formatUpdateDate(fix.date, locale)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : <p className="text-sm text-slate-500">{t("pc.updates.noFreeFixes")}</p>}
            </div>
            <div className="md:col-span-2">
              <Field label={t("pc.updates.releaseNotes")}>
                <textarea className={`${inputClass} h-24 py-2`} value={releaseDraft.notes} onChange={(event) => setReleaseDraft({ ...releaseDraft, notes: event.target.value })} />
              </Field>
            </div>
            <Field label={t("pc.updates.linkOptional")}>
              <input className={inputClass} dir="ltr" placeholder="https://" value={releaseDraft.link} onChange={(event) => setReleaseDraft({ ...releaseDraft, link: event.target.value })} />
            </Field>
            <Field label={t("pc.updates.document")}>
              <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-sm ${docOk ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40" : "border-[var(--brand-primary)] bg-[rgb(var(--brand-primary-rgb)/0.06)] text-slate-700"}`} data-testid="release-doc">
                <FileText className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">{docFile ? docFile.name : t("pc.updates.pickDocument")}</span>
                <input
                  type="file"
                  accept={RELEASE_DOC_ACCEPT}
                  className="hidden"
                  onChange={(event) => setReleaseDraft({ ...releaseDraft, file: event.target.files?.[0] ?? null })}
                />
              </label>
              {docFile && !docOk ? <p className="mt-1 text-xs text-red-600">{t("pc.updates.docType")}</p> : null}
            </Field>
            {error ? <p className="text-sm text-red-600 md:col-span-2" role="alert">{error}</p> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

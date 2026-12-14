"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink, Eye, EyeOff, KeyRound, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { ACCESS_USER_TYPE_SUGGESTIONS, type AccessRowView } from "@/lib/admin/project-access-rules";
import type { MessageKey } from "@/lib/i18n/types";
import { confirmDelete } from "@/components/ui/confirm-delete";

/** Window event: open this block on the system-link editor. */
export const EDIT_ACCESS_LINK_EVENT = "wego:edit-project-access-link";

type AccessState = { encryptionReady: boolean; systemUrl: string | null; rows: AccessRowView[] };
type RowDraft = { id: string | null; userType: string; username: string; password: string; link: string; note: string; clearPassword: boolean; hasPassword: boolean; legacy: boolean };

const MASK = "••••••••";
/** A shown password hides itself again after this long. */
const REVEAL_MS = 30_000;

const ERROR_KEYS: Record<string, MessageKey> = {
  ENCRYPTION_NOT_CONFIGURED: "pc.access.keyMissingSave",
  BAD_LINK: "pc.access.badLink",
  ROW_EMPTY: "pc.access.rowEmpty",
  PASSWORD_TOO_LONG: "pc.access.passwordTooLong",
  FORBIDDEN: "pc.access.forbidden",
  TOO_MANY_ROWS: "pc.access.tooMany",
};

async function call<T>(projectId: string, body: Record<string, unknown>): Promise<({ ok: true } & T) | { ok: false; error: string }> {
  try {
    const response = await fetch(`/api/business/projects/${encodeURIComponent(projectId)}/credentials`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok || payload.error) return { ok: false, error: payload.error || "FAILED" };
    return { ok: true, ...payload };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

/**
 * "פרטי גישה למערכת" — top of the project card, managers only (the caller does not render it
 * for anyone else, and the API refuses them). Passwords come from the server one at a time,
 * on "show" / "copy", and every such request is recorded.
 */
export function ProjectAccessBlock({
  businessId,
  projectId,
  onUrlChange,
}: {
  businessId: string;
  projectId: string;
  /** The system link changed (the "system details" tab shows it read-only). */
  onUrlChange?: () => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<AccessState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(true);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ key: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<RowDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const load = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/business/projects/${encodeURIComponent(projectId)}/credentials?businessId=${encodeURIComponent(businessId)}`,
        { credentials: "include", cache: "no-store" },
      );
      const payload = (await response.json().catch(() => ({}))) as AccessState & { error?: string };
      if (!response.ok) {
        setLoadError(true);
        return;
      }
      setLoadError(false);
      setState({ encryptionReady: Boolean(payload.encryptionReady), systemUrl: payload.systemUrl ?? null, rows: payload.rows ?? [] });
    } catch {
      setLoadError(true);
    }
  }, [businessId, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  // "Edit in the access block above" (system details tab) opens the block on the link editor.
  const systemUrl = state?.systemUrl ?? null;
  useEffect(() => {
    function onEditLink() {
      setOpen(true);
      setLinkDraft(systemUrl ?? "");
    }
    window.addEventListener(EDIT_ACCESS_LINK_EVENT, onEditLink);
    return () => window.removeEventListener(EDIT_ACCESS_LINK_EVENT, onEditLink);
  }, [systemUrl]);

  // Forget shown passwords when leaving the project / page.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of Object.values(pending)) clearTimeout(timer);
    };
  }, [projectId]);

  function showFlash(key: string, text: string) {
    setFlash({ key, text });
    setTimeout(() => setFlash((current) => (current?.key === key ? null : current)), 1800);
  }

  function hide(rowId: string) {
    clearTimeout(timers.current[rowId]);
    setRevealed((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
  }

  async function fetchPassword(rowId: string, purpose: "view" | "copy") {
    setBusyRow(rowId);
    setError("");
    const result = await call<{ password: string }>(projectId, { businessId, action: "reveal", rowId, purpose });
    setBusyRow(null);
    if (!result.ok) {
      setError(t(ERROR_KEYS[result.error] ?? "pc.access.failed"));
      return null;
    }
    return result.password;
  }

  async function toggleShow(rowId: string) {
    if (revealed[rowId] !== undefined) {
      hide(rowId);
      return;
    }
    const password = await fetchPassword(rowId, "view");
    if (password === null) return;
    setRevealed((current) => ({ ...current, [rowId]: password }));
    clearTimeout(timers.current[rowId]);
    timers.current[rowId] = setTimeout(() => hide(rowId), REVEAL_MS);
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      showFlash(key, t("pc.access.copied"));
    } catch {
      setError(t("pc.access.copyFailed"));
    }
  }

  async function copyPassword(rowId: string) {
    // Always through the server, so the copy is recorded too.
    const password = await fetchPassword(rowId, "copy");
    if (password !== null) await copyText(`pw:${rowId}`, password);
  }

  function openDraft(row?: AccessRowView) {
    setError("");
    setDraft({
      id: row?.id ?? null,
      userType: row?.userType ?? "",
      username: row?.username ?? "",
      password: "",
      link: row?.link ?? "",
      note: row?.note ?? "",
      clearPassword: false,
      hasPassword: Boolean(row?.hasPassword),
      legacy: Boolean(row?.legacy),
    });
  }

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    setError("");
    const result = await call<{ id: string }>(projectId, {
      businessId,
      action: "save",
      rowId: draft.id,
      row: {
        userType: draft.userType,
        username: draft.username,
        password: draft.password,
        link: draft.link,
        note: draft.note,
        clearPassword: draft.clearPassword,
      },
    });
    setSaving(false);
    if (!result.ok) {
      setError(t(ERROR_KEYS[result.error] ?? "pc.access.failed"));
      return;
    }
    if (draft.id) hide(draft.id);
    setDraft(null);
    await load();
  }

  async function removeRow(row: AccessRowView) {
    if (!(await confirmDelete([row.userType, row.username].filter(Boolean).join(" · ")))) return;
    setBusyRow(row.id);
    const result = await call(projectId, { businessId, action: "delete", rowId: row.id });
    setBusyRow(null);
    if (!result.ok) {
      setError(t(ERROR_KEYS[result.error] ?? "pc.access.failed"));
      return;
    }
    hide(row.id);
    await load();
  }

  async function saveLink() {
    if (linkDraft === null) return;
    setSaving(true);
    setError("");
    const result = await call<{ systemUrl: string | null }>(projectId, { businessId, action: "setUrl", url: linkDraft });
    setSaving(false);
    if (!result.ok) {
      setError(t(ERROR_KEYS[result.error] ?? "pc.access.failed"));
      return;
    }
    setLinkDraft(null);
    setState((current) => (current ? { ...current, systemUrl: result.systemUrl } : current));
    onUrlChange?.();
  }

  if (loadError) return null;

  const rows = state?.rows ?? [];
  const copyButton = (key: string, value: string, label: string) => (
    <button
      type="button"
      onClick={() => void copyText(key, value)}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-[var(--surface-3)] hover:text-slate-800"
      aria-label={label}
      title={label}
    >
      {flash?.key === key ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </button>
  );

  const passwordCell = (row: AccessRowView) => {
    if (!row.hasPassword) return <span className="text-slate-400">—</span>;
    const shown = revealed[row.id];
    const busy = busyRow === row.id;
    return (
      <span className="flex items-center gap-1">
        <span dir="ltr" className={`min-w-0 truncate font-mono text-sm ${shown !== undefined ? "text-slate-900" : "tracking-widest text-slate-500"}`}>
          {shown !== undefined ? shown : MASK}
        </span>
        <button
          type="button"
          disabled={busy || !state?.encryptionReady}
          onClick={() => void toggleShow(row.id)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-[var(--surface-3)] hover:text-slate-800 disabled:opacity-40"
          aria-label={shown !== undefined ? t("pc.access.hide") : t("pc.access.show")}
          title={shown !== undefined ? t("pc.access.hide") : t("pc.access.show")}
          data-testid="access-show"
        >
          {shown !== undefined ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
        <button
          type="button"
          disabled={busy || !state?.encryptionReady}
          onClick={() => void copyPassword(row.id)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-[var(--surface-3)] hover:text-slate-800 disabled:opacity-40"
          aria-label={t("pc.access.copyPassword")}
          title={t("pc.access.copyPassword")}
        >
          {flash?.key === `pw:${row.id}` ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>
      </span>
    );
  };

  const rowActions = (row: AccessRowView) => (
    <span className="flex items-center gap-1">
      <button type="button" onClick={() => openDraft(row)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-[var(--surface-3)] hover:text-slate-800" aria-label={t("common.edit")} title={t("common.edit")}>
        <Pencil className="h-4 w-4" />
      </button>
      <button type="button" disabled={busyRow === row.id} onClick={() => void removeRow(row)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40" aria-label={t("common.delete")} title={t("common.delete")}>
        <Trash2 className="h-4 w-4" />
      </button>
    </span>
  );

  const typeLabel = (row: AccessRowView) => row.userType || (row.legacy ? t("pc.access.legacyType") : "—");

  return (
    <section
      id="project-access"
      className="scroll-mt-24 overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]"
      data-testid="project-access-block"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[linear-gradient(180deg,rgb(229_169_60/0.14),rgb(200_90_50/0.05))] px-4 py-3">
        <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-w-0 items-center gap-2 text-start" aria-expanded={open}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-navy)] text-[var(--brand-gold-light)]">
            <KeyRound className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-base font-semibold text-slate-900">{t("pc.access.title")}</span>
            <span className="block truncate text-xs text-slate-500">{t("pc.access.subtitle", { count: String(rows.length) })}</span>
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition ${open ? "rotate-180" : ""}`} />
        </button>
        {open && state ? (
          <button
            type="button"
            onClick={() => openDraft()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            data-testid="access-add"
          >
            <Plus className="h-4 w-4" /> <span className="hidden sm:inline">{t("pc.access.addRow")}</span>
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="space-y-4 p-4">
          {!state ? (
            <div className="h-20 animate-pulse rounded-xl bg-[var(--surface-2)]" />
          ) : (
            <>
              {!state.encryptionReady ? (
                <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200" role="status">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {t("pc.access.keyMissing")}
                </p>
              ) : null}

              {/* System link */}
              <div className="flex flex-col gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5 sm:flex-row sm:items-center">
                <span className="shrink-0 text-xs font-semibold text-slate-500">{t("pc.access.systemLink")}</span>
                {linkDraft !== null ? (
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                    <input className={`${inputClass} h-10`} dir="ltr" value={linkDraft} onChange={(event) => setLinkDraft(event.target.value)} placeholder="https://" autoFocus />
                    <div className="flex gap-2">
                      <PrimaryButton disabled={saving} onClick={() => void saveLink()}>{t("common.save")}</PrimaryButton>
                      <GhostButton onClick={() => setLinkDraft(null)}>{t("common.cancel")}</GhostButton>
                    </div>
                  </div>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    {state.systemUrl ? (
                      <>
                        <a
                          href={state.systemUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          dir="ltr"
                          className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
                        >
                          <ExternalLink className="h-4 w-4 shrink-0" />
                          <span className="truncate">{state.systemUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
                        </a>
                        {copyButton("url", state.systemUrl, t("pc.access.copyLink"))}
                      </>
                    ) : <span className="text-sm text-slate-500">{t("pc.access.noLink")}</span>}
                    <button
                      type="button"
                      onClick={() => setLinkDraft(state.systemUrl ?? "")}
                      className="ms-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-[var(--surface-3)] hover:text-slate-800"
                      aria-label={t("pc.access.editLink")}
                      title={t("pc.access.editLink")}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {rows.length ? (
                <>
                  {/* Desktop: table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-slate-500">
                        <tr className="border-b border-[var(--line)]">
                          <th className="px-2 py-2 text-start font-medium">{t("pc.access.userType")}</th>
                          <th className="px-2 py-2 text-start font-medium">{t("pc.access.username")}</th>
                          <th className="px-2 py-2 text-start font-medium">{t("pc.access.password")}</th>
                          <th className="px-2 py-2 text-start font-medium">{t("pc.access.link")}</th>
                          <th className="px-2 py-2 text-start font-medium">{t("pc.access.note")}</th>
                          <th className="w-20 px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.id} className="border-b border-[var(--line)] last:border-0" data-testid="access-row">
                            <td className="px-2 py-2.5 align-middle">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgb(30_43_69/0.08)] px-2.5 py-1 text-xs font-semibold text-slate-800 dark:bg-white/10">{typeLabel(row)}</span>
                            </td>
                            <td className="px-2 py-2.5 align-middle">
                              {row.username ? (
                                <span className="flex items-center gap-1">
                                  <span dir="ltr" className="min-w-0 truncate font-mono text-sm text-slate-800">{row.username}</span>
                                  {copyButton(`u:${row.id}`, row.username, t("pc.access.copyUsername"))}
                                </span>
                              ) : <span className="text-slate-400">—</span>}
                            </td>
                            <td className="px-2 py-2.5 align-middle">{passwordCell(row)}</td>
                            <td className="max-w-[14rem] px-2 py-2.5 align-middle">
                              {row.link ? (
                                <a href={row.link} target="_blank" rel="noopener noreferrer" dir="ltr" className="inline-flex max-w-full items-center gap-1 truncate text-[var(--brand-primary)] hover:underline">
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{row.link.replace(/^https?:\/\//, "")}</span>
                                </a>
                              ) : <span className="text-slate-400">—</span>}
                            </td>
                            <td className="max-w-[16rem] px-2 py-2.5 align-middle text-slate-600">{row.note || <span className="text-slate-400">—</span>}</td>
                            <td className="px-2 py-2.5 align-middle">{rowActions(row)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Phone: one card per row */}
                  <div className="grid gap-3 md:hidden">
                    {rows.map((row) => (
                      <div key={row.id} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3" data-testid="access-card">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center rounded-full bg-[rgb(30_43_69/0.08)] px-2.5 py-1 text-xs font-semibold text-slate-800 dark:bg-white/10">{typeLabel(row)}</span>
                          {rowActions(row)}
                        </div>
                        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-sm">
                          <dt className="text-xs text-slate-500">{t("pc.access.username")}</dt>
                          <dd className="flex min-w-0 items-center gap-1">
                            {row.username ? (
                              <>
                                <span dir="ltr" className="min-w-0 truncate font-mono">{row.username}</span>
                                {copyButton(`u:${row.id}`, row.username, t("pc.access.copyUsername"))}
                              </>
                            ) : "—"}
                          </dd>
                          <dt className="text-xs text-slate-500">{t("pc.access.password")}</dt>
                          <dd className="min-w-0">{passwordCell(row)}</dd>
                          {row.link ? (
                            <>
                              <dt className="text-xs text-slate-500">{t("pc.access.link")}</dt>
                              <dd className="min-w-0">
                                <a href={row.link} target="_blank" rel="noopener noreferrer" dir="ltr" className="block truncate text-[var(--brand-primary)]">{row.link.replace(/^https?:\/\//, "")}</a>
                              </dd>
                            </>
                          ) : null}
                          {row.note ? (
                            <>
                              <dt className="text-xs text-slate-500">{t("pc.access.note")}</dt>
                              <dd className="text-slate-600">{row.note}</dd>
                            </>
                          ) : null}
                        </dl>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="rounded-xl border border-dashed border-[var(--line-strong)] px-3 py-4 text-center text-sm text-slate-500">{t("pc.access.noRows")}</p>
              )}
              {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
              <p className="text-xs text-slate-500">{t("pc.access.auditNote")}</p>
            </>
          )}
        </div>
      ) : null}

      {draft ? (
        <Modal
          title={draft.id ? t("pc.access.editRow") : t("pc.access.addRow")}
          onClose={() => setDraft(null)}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <GhostButton onClick={() => setDraft(null)}>{t("common.cancel")}</GhostButton>
              <PrimaryButton disabled={saving} onClick={() => void saveDraft()}>{saving ? t("work.saving") : t("common.save")}</PrimaryButton>
            </div>
          }
        >
          <div className="grid gap-4 md:grid-cols-2" data-testid="access-form">
            {!state?.encryptionReady ? (
              <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 md:col-span-2 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {t("pc.access.keyMissingSave")}
              </p>
            ) : null}
            <Field label={t("pc.access.userType")}>
              <input className={inputClass} list="access-user-types" value={draft.userType} onChange={(event) => setDraft({ ...draft, userType: event.target.value })} placeholder={t("pc.access.userTypePlaceholder")} />
              <datalist id="access-user-types">
                {ACCESS_USER_TYPE_SUGGESTIONS.map((key) => <option key={key} value={t(`pc.access.type.${key}` as MessageKey)} />)}
              </datalist>
            </Field>
            <Field label={t("pc.access.username")}>
              <input className={inputClass} dir="ltr" autoComplete="off" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} />
            </Field>
            <Field label={t("pc.access.password")}>
              <input
                className={inputClass}
                dir="ltr"
                type="password"
                autoComplete="new-password"
                disabled={!state?.encryptionReady || draft.clearPassword}
                value={draft.password}
                onChange={(event) => setDraft({ ...draft, password: event.target.value })}
                placeholder={draft.hasPassword ? t("pc.access.passwordKeep") : ""}
              />
              {draft.hasPassword && !draft.legacy ? (
                <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={draft.clearPassword} onChange={(event) => setDraft({ ...draft, clearPassword: event.target.checked, password: "" })} />
                  {t("pc.access.passwordRemove")}
                </label>
              ) : null}
            </Field>
            <Field label={t("pc.access.linkOptional")}>
              <input className={inputClass} dir="ltr" value={draft.link} onChange={(event) => setDraft({ ...draft, link: event.target.value })} placeholder="https://" />
            </Field>
            <div className="md:col-span-2">
              <Field label={t("pc.access.note")}>
                <input className={inputClass} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
              </Field>
            </div>
            {draft.legacy ? <p className="text-xs text-slate-500 md:col-span-2">{t("pc.access.legacyHint")}</p> : null}
            {error ? <p className="text-sm text-red-600 md:col-span-2" role="alert">{error}</p> : null}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

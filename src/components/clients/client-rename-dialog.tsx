"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Field, GhostButton, Modal, PrimaryButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { CLIENT_USE_KINDS } from "@/lib/clients/client-usage";
import type { MessageKey } from "@/lib/i18n/types";
import {
  clientRenamePreviewRequest,
  renameClientEverywhereRequest,
  type ClientRenameCounts,
} from "@/lib/work-catalog/client";

/**
 * Owner / manager: rename a client that is already in use, in every record at once.
 * Shows how many records will change before anything is written, then asks once more.
 */
export function ClientRenameDialog({
  businessId,
  client,
  onClose,
  onRenamed,
}: {
  businessId: string;
  client: { id: string; name: string };
  onClose: () => void;
  onRenamed: (name: string) => void;
}) {
  const { t } = useI18n();
  // The name the window opened with — stays shown after the rename (the parent updates `client`).
  const [oldName] = useState(client.name);
  const [name, setName] = useState(client.name);
  const [preview, setPreview] = useState<ClientRenameCounts | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const trimmed = name.trim();
  const changed = Boolean(trimmed) && trimmed !== client.name;

  function failure(code: string) {
    if (code === "DUPLICATE_NAME") return t("clients.duplicateName");
    if (code === "FORBIDDEN") return t("clients.renameForbidden");
    return t("work.saveFailed");
  }

  // Preview follows the typed name (the duplicate check needs it); a short pause between keys.
  useEffect(() => {
    if (done !== null) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setChecking(true);
      void clientRenamePreviewRequest(businessId, client.id, trimmed || client.name).then((result) => {
        if (!alive) return;
        setChecking(false);
        if (result.ok) {
          setPreview(result);
          setError("");
        } else {
          setPreview(null);
          setError(failure(result.error));
        }
      });
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `failure` only reads translations
  }, [businessId, client.id, client.name, trimmed, done]);

  async function rename() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await renameClientEverywhereRequest(businessId, client.id, trimmed);
    setBusy(false);
    setConfirming(false);
    if (!result.ok) {
      setError(failure(result.error));
      return;
    }
    setDone(result.total);
    onRenamed(result.name);
  }

  const canUpdate = changed && Boolean(preview) && !checking && !error && !busy;
  const footer = done !== null ? (
    <div className="flex justify-end">
      <PrimaryButton onClick={onClose}>{t("common.close")}</PrimaryButton>
    </div>
  ) : confirming && preview ? (
    <div className="grid gap-3" data-testid="client-rename-confirm">
      <p className="text-sm font-medium text-slate-800">
        {t("clients.renameConfirm", { old: oldName, new: trimmed, count: String(preview.total) })}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <GhostButton onClick={() => setConfirming(false)} disabled={busy}>{t("common.cancel")}</GhostButton>
        <PrimaryButton onClick={() => void rename()} disabled={busy}>{t("clients.renameConfirmYes")}</PrimaryButton>
      </div>
    </div>
  ) : (
    <div className="flex flex-wrap justify-end gap-2">
      <GhostButton onClick={onClose}>{t("common.cancel")}</GhostButton>
      <PrimaryButton onClick={() => setConfirming(true)} disabled={!canUpdate}>{t("clients.renameUpdate")}</PrimaryButton>
    </div>
  );

  const body = (
    <Modal title={t("clients.renameEverywhere")} onClose={onClose} footer={footer}>
      <div className="grid gap-4" data-testid="client-rename-dialog">
        <Field label={t("clients.oldName")}>
          <p className="app-field flex h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{oldName}</p>
        </Field>
        <Field label={t("clients.newName")}>
          <input
            autoFocus
            className={inputClass}
            value={name}
            disabled={done !== null || confirming}
            onChange={(event) => setName(event.target.value)}
            data-testid="client-rename-input"
          />
        </Field>
        {done !== null ? (
          <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {t("clients.renameDone", { count: String(done) })}
          </p>
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-3" aria-live="polite" data-testid="client-rename-preview">
            <p className="mb-2 text-sm font-semibold text-slate-800">{t("clients.renameWillUpdate")}</p>
            {preview ? (
              <ul className="grid gap-1 text-sm">
                {CLIENT_USE_KINDS.map((kind) => (
                  <li key={kind} className="flex items-center justify-between gap-3">
                    <span className="text-slate-600">{t(`clients.use.${kind}` as MessageKey)}</span>
                    <span className="font-semibold tabular-nums text-slate-900">{preview.counts[kind]}</span>
                  </li>
                ))}
                <li className="mt-1 flex items-center justify-between gap-3 border-t border-slate-200 pt-2 font-semibold">
                  <span>{t("clients.renameTotal", { count: String(preview.total) })}</span>
                </li>
              </ul>
            ) : checking ? (
              <p className="text-sm text-slate-500">{t("clients.renameChecking")}</p>
            ) : null}
            <p className="mt-3 text-xs leading-5 text-slate-500">{t("clients.renameOnlyName")}</p>
          </section>
        )}
        {done === null && trimmed === client.name ? (
          <p className="text-xs text-slate-500">{t("clients.renameSameName")}</p>
        ) : null}
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      </div>
    </Modal>
  );

  // The task window clips its content; the dialog sits above everything.
  return typeof document === "undefined" ? body : createPortal(body, document.body);
}

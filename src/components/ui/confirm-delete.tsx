"use client";

import { AlertTriangle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/components/providers/i18n-provider";

/**
 * "Delete [name]? This cannot be undone." — the one confirmation before any delete.
 * Call `await confirmDelete(name)` anywhere; <ConfirmDeleteHost/> (in the app shell) shows it.
 * Like every window it closes only from its own X / cancel — not Esc, not a click outside.
 */

type Request = {
  name: string;
  /** A different question (e.g. voiding a payment), already translated. */
  message?: string;
  /** A different label for the red button, already translated. */
  confirmLabel?: string;
  resolve: (ok: boolean) => void;
};

let show: ((request: Request) => void) | null = null;

export function confirmDelete(name: string, options: { message?: string; confirmLabel?: string } = {}): Promise<boolean> {
  if (!show) {
    // No host on this page (should not happen inside the app): fall back to the browser's own box.
    return Promise.resolve(typeof window !== "undefined" && window.confirm(options.message ?? name));
  }
  const open = show;
  return new Promise<boolean>((resolve) => open({ name, ...options, resolve }));
}

export function ConfirmDeleteHost() {
  const { t } = useI18n();
  const [request, setRequest] = useState<Request | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    show = (next) => setRequest((current) => {
      current?.resolve(false);
      return next;
    });
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (request) cancelRef.current?.focus();
  }, [request]);

  if (!request || typeof document === "undefined") return null;

  function finish(ok: boolean) {
    request?.resolve(ok);
    setRequest(null);
  }

  const name = request.name.trim() || t("confirmDelete.thisItem");
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center" data-testid="confirm-delete">
      <div aria-hidden className="absolute inset-0 bg-slate-900/50" data-window-backdrop />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        aria-describedby="confirm-delete-body"
        className="modal-shell relative w-full max-w-sm rounded-t-3xl border border-[var(--line)] bg-[var(--surface,#fff)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:pb-5"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="confirm-delete-title" className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
              <AlertTriangle className="h-5 w-5" />
            </span>
            {t("confirmDelete.title")}
          </h2>
          <button type="button" onClick={() => finish(false)} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl text-sm text-slate-500 hover:bg-slate-50" aria-label={t("common.close")}>
            ✕
          </button>
        </div>
        <p id="confirm-delete-body" className="text-sm leading-6 text-slate-700">
          {request.message ?? t("confirmDelete.body", { name })}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => finish(false)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            data-testid="confirm-delete-ok"
            onClick={() => finish(true)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            {request.confirmLabel ?? t("common.delete")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

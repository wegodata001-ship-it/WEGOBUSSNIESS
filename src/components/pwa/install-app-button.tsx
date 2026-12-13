"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { BrandLogo } from "@/components/ui/brand-logo";
import { promptInstall, useInstallMode } from "@/lib/pwa/install";

/**
 * "Install the app" — shown only when it can actually help:
 * the browser offers installation, or this is an iPhone/iPad that is not yet installed.
 * Hidden inside the installed app.
 */
export function InstallAppButton({
  variant,
  onDone,
}: {
  /** "menu": a row in the user menu. "link": a small link (login page). */
  variant: "menu" | "link";
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const mode = useInstallMode();
  const [iosOpen, setIosOpen] = useState(false);

  if (!mode && !iosOpen) return null;

  const label = mode === "ios" ? t("pwa.installIos") : t("pwa.install");

  async function onClick() {
    if (mode === "prompt") {
      await promptInstall();
      onDone?.();
      return;
    }
    setIosOpen(true);
  }

  return (
    <>
      {mode ? (
        variant === "menu" ? (
          <button
            type="button"
            onClick={() => void onClick()}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            data-testid="install-app"
          >
            <Download className="h-4 w-4" />
            {label}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void onClick()}
            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text)] hover:underline"
            data-testid="install-app"
          >
            <Download className="h-3.5 w-3.5" />
            {label}
          </button>
        )
      ) : null}
      {iosOpen ? (
        <IosInstallDialog
          onClose={() => {
            setIosOpen(false);
            onDone?.();
          }}
        />
      ) : null}
    </>
  );
}

function IosInstallDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const steps = [
    { icon: Share, text: t("pwa.iosStepShare") },
    { icon: SquarePlus, text: t("pwa.iosStepAdd") },
  ];

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" data-testid="ios-install-dialog">
      <button type="button" className="absolute inset-0 bg-slate-900/50" aria-label={t("common.close")} onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-title"
        className="relative w-full max-w-sm rounded-t-3xl border border-[var(--line)] bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--text)] shadow-2xl sm:rounded-3xl sm:pb-5"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute end-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
          aria-label={t("common.close")}
        >
          <X className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-3 pe-10">
          <BrandLogo size={44} ring />
          <h2 id="ios-install-title" className="text-lg font-bold">
            {t("pwa.iosTitle")}
          </h2>
        </div>
        <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">{t("pwa.iosIntro")}</p>
        <ol className="mt-4 space-y-2.5">
          {steps.map((step, index) => (
            <li key={step.text} className="flex items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-3 py-3 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full brand-gold-bg text-xs font-bold text-[var(--brand-navy)]">
                {index + 1}
              </span>
              <step.icon className="h-5 w-5 shrink-0 text-[#007aff]" aria-hidden />
              <span>{step.text}</span>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 min-h-11 w-full rounded-xl bg-[var(--brand-primary)] text-sm font-semibold text-[var(--brand-on-primary)]"
        >
          {t("pwa.iosDone")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

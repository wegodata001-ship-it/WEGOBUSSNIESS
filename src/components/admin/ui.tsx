"use client";

import {
  useEffect,
  type ComponentProps,
  type ReactNode,
} from "react";
import { DateField } from "@/components/ui/date-fields";
import { normalizeDatePickerValue } from "@/lib/dates/date-picker-model";
import { isDateOnly, shiftDateOnly, todayInTimeZone } from "@/lib/dates/format";
import { statusTone } from "@/lib/admin/labels";
import { useI18n } from "@/components/providers/i18n-provider";

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="relative ps-4">
        <span aria-hidden className="absolute inset-y-1 start-0 w-1 rounded-full brand-gold-bg" />
        <h1 className="page-title text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = "button",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-[var(--brand-on-primary)] shadow-[0_6px_16px_rgb(var(--brand-primary-rgb)/0.25)] ring-1 ring-[var(--brand-gold)]/30 transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function StatusBadge({ value, label }: { value: string; label: string }) {
  const tone = statusTone(value);
  const classes = {
    green: "bg-emerald-50 text-emerald-700",
    blue: "bg-sky-50 text-sky-700",
    orange: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
    gray: "bg-slate-100 text-slate-600",
  }[tone];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${classes}`}>{label}</span>;
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

/** Label above a form field (task window and the fields inside it). */
export const formLabelClass = "mb-1.5 block text-xs font-semibold text-slate-600";

/** A small text link under a field, e.g. "+ לקוח חדש". */
export const linkButtonClass =
  "inline-flex min-h-8 items-center gap-1 rounded-lg text-xs font-semibold text-[var(--brand-primary)] hover:underline underline-offset-2";

export const inputClass =
  "app-field h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[var(--brand-gold)] focus:ring-2 focus:ring-[var(--brand-gold)]/25";

export function Modal({
  title,
  children,
  footer,
  onClose,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-slate-900/40 px-0 py-0 md:items-start md:overflow-y-auto md:px-4 md:py-8">
      <button
        type="button"
        className="absolute inset-0 z-0"
        aria-label={t("common.close")}
        onClick={onClose}
      />
      <div
        className="relative z-10 flex h-dvh w-full max-w-2xl flex-col overflow-hidden rounded-none border-0 modal-shell bg-white shadow-2xl md:h-auto md:max-h-[min(92dvh,56rem)] md:rounded-3xl md:border md:border-slate-200"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        data-testid="app-modal"
      >
        <div className="modal-head flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] md:px-6 md:pt-5">
          <h2 className="relative ps-3 text-lg font-semibold text-slate-900">
            <span aria-hidden className="absolute inset-y-1 start-0 w-1 rounded-full brand-gold-bg" />
            {title}
          </h2>
          <button type="button" onClick={onClose} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-sm text-slate-500 hover:bg-slate-50 hover:text-slate-800">
            {t("common.close")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-6">{children}</div>
        {footer ? (
          <div
            className="modal-foot shrink-0 border-t border-slate-100 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6"
            data-testid="app-modal-footer"
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A titled inner area of a modal: a slightly deeper cream card, so a window
 * reads as a few clear groups instead of one flat sheet.
 */
export function ModalSection({
  title,
  icon,
  action,
  children,
  className = "",
}: {
  title?: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-slate-50 p-3 md:p-4 ${className}`}>
      {title || action ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title ? (
            <h3 className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-600">
              {icon ? <span className="text-[var(--brand-primary)]">{icon}</span> : null}
              {title}
            </h3>
          ) : <span />}
          {action}
        </div>
      ) : null}
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/**
 * The app-wide date field ("YYYY-MM-DD"): the shared cream calendar — a dropdown on
 * desktop, a bottom sheet on phones. Stored values keep the same format as before.
 */
export function DatePicker({
  value,
  onChange,
  ...rest
}: {
  value: string;
  onChange: (next: string) => void;
} & Omit<ComponentProps<typeof DateField>, "value" | "onChange">) {
  return <DateField testId="custom-date-trigger" {...rest} value={normalizeDatePickerValue(value)} onChange={onChange} />;
}

export function DateNav({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const { t } = useI18n();
  const safeValue = normalizeDatePickerValue(value);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <GhostButton
        onClick={() => onChange(isDateOnly(safeValue) ? shiftDateOnly(safeValue, -1) : safeValue)}
      >
        {t("board.previousDay")}
      </GhostButton>
      <GhostButton onClick={() => onChange(todayInTimeZone())}>{t("common.today")}</GhostButton>
      <GhostButton
        onClick={() => onChange(isDateOnly(safeValue) ? shiftDateOnly(safeValue, 1) : safeValue)}
      >
        {t("board.nextDay")}
      </GhostButton>
      <div className="w-44">
        <DatePicker value={safeValue} onChange={onChange} />
      </div>
    </div>
  );
}

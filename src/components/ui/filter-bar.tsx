"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useI18n } from "@/components/providers/i18n-provider";

/**
 * One consistent filter row: every field has the same small label, height and
 * style. On phones the fields fold behind a "filter" button (with a count of the
 * active filters); "clear filters" shows whenever something is filtered.
 */
export function FilterBar({
  children,
  activeCount = 0,
  onClear,
  className = "",
  testId,
}: {
  children: ReactNode;
  activeCount?: number;
  onClear?: () => void;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const clear = activeCount > 0 && onClear ? (
    <button
      type="button"
      onClick={onClear}
      data-testid={testId ? `${testId}-clear` : undefined}
      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[var(--brand-primary)] hover:bg-amber-50"
    >
      <X className="h-4 w-4" />
      {t("filters.clear")}
    </button>
  ) : null;

  return (
    <div className={`filter-bar rounded-2xl border border-slate-200 bg-white p-3 ${className}`} data-testid={testId}>
      <div className="flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((state) => !state)}
          className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"
        >
          <SlidersHorizontal className="h-4 w-4 text-[var(--brand-primary)]" />
          {t("filters.toggle")}
          {activeCount > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--brand-primary)] px-1.5 text-[11px] font-semibold text-white">
              {activeCount}
            </span>
          ) : null}
        </button>
        {clear}
      </div>
      <div className={`${open ? "mt-3 grid" : "hidden"} grid-cols-1 gap-x-3 gap-y-2.5 sm:grid-cols-2 md:mt-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] md:items-end`}>
        {children}
        {clear ? <div className="hidden md:flex md:items-end">{clear}</div> : null}
      </div>
    </div>
  );
}

/** A labelled cell of a FilterBar. `wide` spans two columns (e.g. search). */
export function FilterField({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      {children}
    </label>
  );
}

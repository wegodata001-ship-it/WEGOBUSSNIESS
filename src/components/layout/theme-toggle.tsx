"use client";

import { Moon, Sun } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { useTheme } from "@/components/providers/theme-provider";

/**
 * Light / dark switch. `variant="onDark"` is for navy surfaces
 * (sidebar, login hero); the default fits light/dark app surfaces.
 */
export function ThemeToggle({
  variant = "default",
  withLabel = false,
}: {
  variant?: "default" | "onDark";
  withLabel?: boolean;
}) {
  const { resolved, toggle } = useTheme();
  const { t } = useI18n();
  const dark = resolved === "dark";
  const label = dark ? t("theme.toLight") : t("theme.toDark");

  const base =
    variant === "onDark"
      ? "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
      : "border-[var(--line)] bg-[var(--surface)] text-[var(--text-soft)] hover:bg-[var(--surface-2)]";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border transition ${base} ${withLabel ? "w-full px-3 text-sm" : "w-10"}`}
    >
      <span className="relative inline-flex h-4 w-4 items-center justify-center">
        <Sun className={`absolute h-4 w-4 transition-all duration-300 ${dark ? "scale-100 rotate-0 opacity-100 text-[var(--brand-gold-light)]" : "scale-50 -rotate-90 opacity-0"}`} />
        <Moon className={`absolute h-4 w-4 transition-all duration-300 ${dark ? "scale-50 rotate-90 opacity-0" : "scale-100 rotate-0 opacity-100"}`} />
      </span>
      {withLabel ? <span>{label}</span> : null}
    </button>
  );
}

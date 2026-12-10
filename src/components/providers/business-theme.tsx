"use client";

import { useEffect } from "react";
import type { Business } from "@/types/business";

/**
 * Old default colour every business got before the WEGO brand theme.
 * When a business still has it, the WEGO navy/gold theme from globals.css
 * applies (and switches with dark mode). Only a colour someone actually
 * chose for the business overrides the brand.
 */
const LEGACY_DEFAULT_COLORS = new Set(["#2563eb", "#0f766e", ""]);

function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return null;
  const value = Number.parseInt(normalized, 16);
  if (Number.isNaN(value)) return null;
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  };
}

export function BusinessTheme({ business }: { business: Business | null }) {
  useEffect(() => {
    const root = document.documentElement;
    const primary = (business?.primaryColor || "").trim().toLowerCase();
    const custom = primary && !LEGACY_DEFAULT_COLORS.has(primary) && hexToRgb(primary);

    if (!custom) {
      root.style.removeProperty("--brand-primary");
      root.style.removeProperty("--brand-primary-rgb");
      root.style.removeProperty("--brand-primary-hover");
      return;
    }

    root.style.setProperty("--brand-primary", primary);
    root.style.setProperty("--brand-primary-hover", primary);
    root.style.setProperty("--brand-primary-rgb", `${custom.r} ${custom.g} ${custom.b}`);
  }, [business]);

  return null;
}

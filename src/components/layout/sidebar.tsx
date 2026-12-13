"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronUp, LogOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAppSession } from "@/components/providers/auth-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { BrandLogo } from "@/components/ui/brand-logo";
import { APP_NAME } from "@/lib/env";
import { NAV_GROUPS, PLATFORM_NAV, type NavItem } from "@/lib/navigation";
import { hasPermission, isSuperAdmin } from "@/lib/permissions/engine";
import type { MessageKey } from "@/lib/i18n/types";
import type { Permission } from "@/types/permissions";

function canSee(item: NavItem, permissions: readonly Permission[], superAdmin: boolean) {
  if (item.superAdminOnly) return superAdmin;
  if (!item.permission) return true;
  return superAdmin || hasPermission(permissions, item.permission);
}

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const { membership } = useAppSession();
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;
  const label = item.href === "/dashboard" && membership?.role === "EMPLOYEE" ? t("nav.myWork") : t(item.labelKey);

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[15px] transition ${
        active
          ? "bg-[linear-gradient(90deg,rgba(229,169,60,0.22),rgba(229,169,60,0.06))] text-white shadow-[inset_0_0_0_1px_rgba(240,197,110,0.25)]"
          : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
      }`}
    >
      {active ? <span aria-hidden className="absolute inset-y-2 start-0 w-[3px] rounded-full brand-gold-bg" /> : null}
      <Icon className={`h-4 w-4 shrink-0 transition ${active ? "text-[#f0c56e]" : "text-slate-400 group-hover:text-[#f0c56e]"}`} />
      <span>{label}</span>
    </Link>
  );
}

function RoleLabel() {
  const { user, membership } = useAppSession();
  const { t } = useI18n();
  const roleKey = (
    user.platformRole === "SUPER_ADMIN"
      ? "roles.SUPER_ADMIN"
      : membership
        ? `roles.${membership.role}`
        : "roles.EMPLOYEE"
  ) as MessageKey;
  return <span>{t(roleKey)}</span>;
}

/** Shows whether the menu has more items above / below the visible part. */
function useScrollHints() {
  const ref = useRef<HTMLElement | null>(null);
  const [hints, setHints] = useState({ up: false, down: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const up = el.scrollTop > 4;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    setHints((current) => (current.up === up && current.down === down ? current : { up, down }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [update]);

  const scrollBy = (direction: 1 | -1) => {
    ref.current?.scrollBy({ top: direction * Math.max(160, (ref.current?.clientHeight ?? 0) * 0.6), behavior: "smooth" });
  };

  return { ref, hints, scrollBy };
}

function ScrollHint({ direction, visible, label, onClick }: { direction: "up" | "down"; visible: boolean; label: string; onClick: () => void }) {
  const Icon = direction === "down" ? ChevronDown : ChevronUp;
  const edge = direction === "down"
    ? "bottom-0 bg-[linear-gradient(to_top,var(--sidebar)_35%,transparent)] pb-1.5 pt-6"
    : "top-0 bg-[linear-gradient(to_bottom,var(--sidebar)_35%,transparent)] pt-1.5 pb-6";
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center transition-opacity duration-200 ${edge} ${visible ? "opacity-100" : "opacity-0"}`}
      aria-hidden={!visible}
    >
      <button
        type="button"
        onClick={onClick}
        tabIndex={visible ? 0 : -1}
        aria-label={label}
        title={label}
        className={`flex h-7 w-7 items-center justify-center rounded-full border border-[#f0c56e]/40 bg-white/10 text-[#f0c56e] shadow-[0_4px_14px_rgba(0,0,0,0.35)] backdrop-blur transition hover:bg-[#e5a93c]/25 ${visible ? "pointer-events-auto" : ""} ${direction === "down" ? "animate-bounce [animation-duration:1.8s]" : ""}`}
      >
        <Icon className="h-4 w-4" />
      </button>
    </div>
  );
}

export function Sidebar({
  onNavigate,
  onLogout,
}: {
  onNavigate?: () => void;
  onLogout: () => void;
}) {
  const { user, business, permissions } = useAppSession();
  const { t } = useI18n();
  const superAdmin = isSuperAdmin(user);
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canSee(item, permissions, superAdmin)),
  })).filter((group) => group.items.length > 0);
  const platform = PLATFORM_NAV.filter((item) => canSee(item, permissions, superAdmin));
  const scroll = useScrollHints();

  return (
    <aside className="relative flex h-full w-[17.5rem] flex-col overflow-hidden bg-[var(--sidebar)] text-white">
      <div aria-hidden className="pointer-events-none absolute -top-24 end-[-90px] h-56 w-56 rounded-full bg-[#e5a93c]/10 blur-3xl" />
      <div className="relative flex items-center gap-3 border-b border-white/10 px-5 py-5">
        <BrandLogo size={46} ring />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{business?.name || APP_NAME}</p>
          <p className="truncate text-xs font-medium brand-gold-text">WEGO Business</p>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
      <ScrollHint direction="up" visible={scroll.hints.up} label={t("shell.scrollUp")} onClick={() => scroll.scrollBy(-1)} />
      <nav ref={scroll.ref} className="sidebar-scroll relative flex-1 overflow-y-auto overscroll-contain px-3 py-4">
        <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.id}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-[#b8bfcc]/70 uppercase">
              {t(group.labelKey)}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} onNavigate={onNavigate} />
              ))}
            </div>
          </div>
        ))}
        {platform.length > 0 ? (
          <div>
            <p className="mb-1 px-3 text-xs font-semibold tracking-wide text-slate-400 uppercase">
              {t("nav.admin")}
            </p>
            <div className="space-y-0.5">
              {platform.map((item) => (
                <NavLink key={item.href} item={item} onNavigate={onNavigate} />
              ))}
            </div>
          </div>
        ) : null}
        </div>
      </nav>
      <ScrollHint direction="down" visible={scroll.hints.down} label={t("shell.scrollDown")} onClick={() => scroll.scrollBy(1)} />
      </div>

      <div className="relative border-t border-white/10 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full brand-gold-bg text-sm font-bold">
            {(user.displayName || user.email).slice(0, 1)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{user.displayName || user.email}</p>
            <p className="truncate text-xs text-slate-400">
              {t("common.role")}: <RoleLabel />
            </p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 lg:hidden">
          <div className="flex-1">
            <LanguageSwitcher />
          </div>
          <ThemeToggle variant="onDark" />
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-slate-200 transition hover:border-[#f0c56e]/40 hover:bg-white/10"
        >
          <LogOut className="h-4 w-4" />
          {t("nav.logout")}
        </button>
      </div>
    </aside>
  );
}

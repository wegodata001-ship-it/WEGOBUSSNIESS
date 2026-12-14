"use client";

import {
  Building2,
  CalendarCheck,
  Calculator,
  FolderKanban,
  Layers,
  Megaphone,
  MonitorCog,
  Shovel,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { categoryStyles } from "@/lib/admin/category-color";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import { UNCATEGORIZED_FILTER } from "@/lib/admin/department-categories";

export type DepartmentTile = {
  /** Category id, "" for "all", UNCATEGORIZED_FILTER for projects without a department. */
  id: string;
  name: string;
  color: string | null;
  active: number;
  total: number;
  /** Work-log minutes this month; null while loading / not available. */
  monthMinutes: number | null;
};

const ICON_RULES: Array<[RegExp, LucideIcon]> = [
  [/מערכ|نظام|أنظمة|system/i, MonitorCog],
  [/הזמנ|حجز|booking|order/i, CalendarCheck],
  [/עפר|חפיר|בניי|بناء|حفر|earth|build/i, Shovel],
  [/חשבונ|הנה"ח|محاسب|account|book/i, Calculator],
  [/שיווק|تسويق|market/i, Megaphone],
  [/נדל|עקר|عقار|estate/i, Building2],
];
const FALLBACK_ICONS: LucideIcon[] = [FolderKanban, Layers, Tag];

/** An icon that fits the department name, else a steady one picked from the name. */
export function departmentIcon(name: string): LucideIcon {
  for (const [pattern, icon] of ICON_RULES) if (pattern.test(name)) return icon;
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FALLBACK_ICONS[hash % FALLBACK_ICONS.length];
}

/**
 * Big department tiles at the top of the projects page: "all", one per department,
 * and a quiet "no department" tile last. A click selects / clears the department.
 */
export function DepartmentTiles({
  tiles,
  selected,
  onSelect,
  onAssignHint,
}: {
  tiles: DepartmentTile[];
  selected: string;
  onSelect: (id: string) => void;
  onAssignHint?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5" role="radiogroup" aria-label={t("projects.filterCategory")} data-testid="department-tiles">
      {tiles.map((tile) => {
        const isAll = tile.id === "";
        const isNone = tile.id === UNCATEGORIZED_FILTER;
        const active = selected === tile.id;
        const styles = categoryStyles(isAll ? "#c85a32" : isNone ? "#94a3b8" : tile.color);
        const Icon = isAll ? Layers : isNone ? Tag : departmentIcon(tile.name);
        return (
          <div
            key={tile.id || "all"}
            className={`group relative overflow-hidden rounded-2xl border text-start transition ${
              active ? "shadow-[var(--shadow)] ring-2" : "hover:-translate-y-0.5 hover:shadow-[var(--shadow)]"
            } ${isNone && !active ? "border-dashed opacity-90" : ""}`}
            style={{
              borderColor: active ? styles.hex : "var(--line)",
              background: active ? styles.background : "var(--surface)",
              ["--tw-ring-color" as string]: styles.border,
            }}
          >
            {/* Soft colour band of the department */}
            <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: isNone ? "transparent" : styles.hex, opacity: active ? 1 : 0.75 }} />
            <button
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(active && !isAll ? "" : tile.id)}
              className="flex w-full flex-col gap-2 p-3 pt-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-gold)] sm:p-4 sm:pt-5"
              data-testid={`department-tile-${isAll ? "all" : isNone ? "none" : tile.id}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10"
                  style={{ background: styles.badge, color: styles.badgeText }}
                >
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="text-end text-2xl font-bold leading-none tabular-nums text-slate-900">{tile.total}</span>
              </span>
              <span className={`line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-5 ${isNone ? "text-slate-600" : "text-slate-900"}`}>
                {isAll ? t("pc.tiles.all") : tile.name}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span>{t("pc.tiles.activeOfTotal", { active: String(tile.active), total: String(tile.total) })}</span>
                <span aria-hidden>·</span>
                <span className="tabular-nums" dir="ltr">
                  {tile.monthMinutes === null ? "—" : formatHoursMinutes(tile.monthMinutes)}
                </span>
                <span>{t("pc.tiles.hoursMonth")}</span>
              </span>
            </button>
            {isNone && tile.total > 0 && onAssignHint ? (
              <button
                type="button"
                onClick={onAssignHint}
                className="mx-3 mb-3 -mt-1 text-xs font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline sm:mx-4"
              >
                {t("pc.tiles.assign")}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, FolderKanban, Search, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import type { PickerClient } from "@/lib/work-log/client";

export type WorkTarget = {
  clientId: string | null;
  clientName: string;
  projectId: string | null;
  projectName: string;
};

function matches(value: string, query: string) {
  return value.toLowerCase().includes(query);
}

export function targetLabel(target: WorkTarget) {
  if (target.clientName && target.projectName) return `${target.clientName} · ${target.projectName}`;
  return target.projectName || target.clientName;
}

/**
 * One searchable list: each client, with its projects under it. Picking the client line means
 * "client without a specific project".
 */
export function WorkTargetPicker({
  value,
  clients,
  onChange,
  disabled,
  invalid,
}: {
  value: WorkTarget;
  clients: PickerClient[];
  onChange: (next: WorkTarget) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return clients;
    return clients
      .map((group) => {
        if (group.name && matches(group.name, needle)) return group;
        const projects = group.projects.filter((project) => matches(project.name, needle));
        return projects.length ? { ...group, projects } : null;
      })
      .filter((group): group is PickerClient => group !== null);
  }, [clients, query]);

  function pick(next: WorkTarget) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  const label = targetLabel(value);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((state) => !state)}
        className={`${inputClass} flex items-center justify-between gap-2 text-start disabled:opacity-70 ${invalid ? "border-red-200 ring-2 ring-red-200" : ""}`}
      >
        <span className={`truncate ${label ? "" : "text-slate-400"}`}>{label || t("workLog.pickTarget")}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open ? (
        <div className="absolute inset-x-0 z-40 mt-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("workLog.searchTarget")}
              className="h-11 w-full bg-transparent text-sm text-slate-900 outline-none"
            />
            {label ? (
              <button
                type="button"
                onClick={() => pick({ clientId: null, clientName: "", projectId: null, projectName: "" })}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" /> {t("workLog.clearTarget")}
              </button>
            ) : null}
          </div>
          <div role="listbox" className="max-h-72 overflow-y-auto p-1">
            {filtered.length ? filtered.map((group) => (
              <div key={group.key} className="py-0.5">
                {group.name ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!value.projectId && value.clientName === group.name}
                    onClick={() => pick({ clientId: group.clientId, clientName: group.name, projectId: null, projectName: "" })}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm font-semibold hover:bg-slate-50 ${
                      !value.projectId && value.clientName === group.name ? "bg-slate-100 text-slate-900" : "text-slate-800"
                    }`}
                  >
                    <Building2 className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                    <span className="truncate">{group.name}</span>
                    <span className="ms-auto shrink-0 text-[11px] font-normal text-slate-400">{t("workLog.clientOnly")}</span>
                  </button>
                ) : (
                  <p className="px-3 pb-1 pt-2 text-xs font-semibold text-slate-400">{t("workLog.noClient")}</p>
                )}
                {group.projects.map((project) => {
                  const selected = value.projectId === project.id;
                  return (
                    <button
                      key={project.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => pick({ clientId: group.clientId, clientName: group.name, projectId: project.id, projectName: project.name })}
                      className={`flex w-full items-center gap-2 rounded-xl py-2 pe-3 ps-8 text-start text-sm hover:bg-slate-50 ${
                        selected ? "bg-slate-100 font-medium text-slate-900" : "text-slate-700"
                      }`}
                    >
                      <FolderKanban className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{project.name}</span>
                    </button>
                  );
                })}
              </div>
            )) : <p className="px-3 py-4 text-center text-sm text-slate-500">{t("workLog.noTargets")}</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}

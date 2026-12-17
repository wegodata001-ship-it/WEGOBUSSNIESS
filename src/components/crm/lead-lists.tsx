"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { changeLeadListRequest, fetchLeadLists, type LeadListChange } from "@/lib/crm/client";
import { DEFAULT_LEAD_LISTS } from "@/lib/crm/lead-actions";
import type { MessageKey } from "@/lib/i18n/types";
import type { LeadListItem, LeadListName, LeadLists } from "@/types/lead";

type Translate = ReturnType<typeof useI18n>["t"];

/** A value's name: what the business typed, or the translated name of a built-in value. */
export function listItemLabel(t: Translate, list: LeadListName, item: LeadListItem) {
  if (item.label) return item.label;
  const prefix = list === "actionTypes" ? "leadAction.type" : list === "industries" ? "leadList.industry" : "leadList.category";
  return t(`${prefix}.${item.id}` as MessageKey);
}

export function listValueLabel(t: Translate, lists: LeadLists, list: LeadListName, id: string | null | undefined) {
  if (!id) return "";
  const item = lists[list].find((entry) => entry.id === id);
  return item ? listItemLabel(t, list, item) : "";
}

type LeadListsState = {
  lists: LeadLists;
  canEdit: boolean;
  loaded: boolean;
  change: (change: LeadListChange) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  reload: () => Promise<void>;
};

const LeadListsContext = createContext<LeadListsState | null>(null);

export function useLeadListsState(businessId: string | null): LeadListsState {
  const [lists, setLists] = useState<LeadLists>(DEFAULT_LEAD_LISTS);
  const [canEdit, setCanEdit] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!businessId) return;
    const result = await fetchLeadLists(businessId);
    if (result.ok) {
      setLists(result.lists);
      setCanEdit(result.canEdit);
    }
    setLoaded(true);
  }, [businessId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const change = useCallback(async (next: LeadListChange) => {
    if (!businessId) return { ok: false as const, error: "MISSING_BUSINESS" };
    const result = await changeLeadListRequest(businessId, next);
    if (!result.ok) return result;
    setLists(result.lists);
    return { ok: true as const, id: result.id };
  }, [businessId]);

  return useMemo(() => ({ lists, canEdit, loaded, change, reload }), [canEdit, change, lists, loaded, reload]);
}

export function LeadListsProvider({ value, children }: { value: LeadListsState; children: ReactNode }) {
  return <LeadListsContext.Provider value={value}>{children}</LeadListsContext.Provider>;
}

export function useLeadLists() {
  return useContext(LeadListsContext) ?? {
    lists: DEFAULT_LEAD_LISTS,
    canEdit: false,
    loaded: false,
    change: async () => ({ ok: false as const, error: "NO_PROVIDER" }),
    reload: async () => undefined,
  };
}

export function listErrorKey(error: string): MessageKey {
  if (error === "DUPLICATE") return "leadList.error.duplicate";
  if (error === "IN_USE") return "leadList.error.inUse";
  if (error === "EMPTY_LABEL") return "leadList.error.empty";
  if (error === "FORBIDDEN") return "empty.noAccess";
  return "crm.saveFailed";
}

const ADD = "__add__";

/**
 * A drop-down of a business list with "+ new …" inside the list (for those who may manage
 * leads). Turned-off values are hidden unless they are the current value.
 */
export function LeadListSelect({
  list,
  value,
  onChange,
  allowEmpty = true,
  emptyLabel,
  testId,
  className = inputClass,
  filter = false,
}: {
  /** A filter: "" = all, "none" = without a value; nothing can be added from it. */
  filter?: boolean;
  list: LeadListName;
  value: string;
  onChange: (next: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  testId?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const { lists, canEdit, change } = useLeadLists();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const items = lists[list].filter((item) => filter || item.active || item.id === value);
  const addKey: MessageKey = list === "categories" ? "leadList.addCategory" : list === "industries" ? "leadList.addIndustry" : "leadList.addActionType";

  async function save() {
    if (!label.trim()) return;
    setBusy(true);
    setError("");
    const result = await change({ op: "add", list, label: label.trim() });
    setBusy(false);
    if (!result.ok) {
      setError(t(listErrorKey(result.error)));
      return;
    }
    onChange(result.id);
    setAdding(false);
    setLabel("");
  }

  if (adding) {
    return (
      <div className="space-y-1">
        <div className="flex gap-2">
          <input
            autoFocus
            className={inputClass}
            value={label}
            placeholder={t(addKey)}
            data-testid={testId ? `${testId}-new` : undefined}
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save();
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !label.trim()}
            onClick={() => void save()}
            aria-label={t("common.save")}
            data-testid={testId ? `${testId}-save` : undefined}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => { setAdding(false); setLabel(""); setError(""); }}
            aria-label={t("common.cancel")}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {error ? <p className="text-xs text-red-600">{error}</p> : null}
      </div>
    );
  }

  return (
    <select
      className={className}
      value={value}
      data-testid={testId}
      onChange={(event) => {
        if (event.target.value === ADD) {
          setAdding(true);
          return;
        }
        onChange(event.target.value);
      }}
    >
      {allowEmpty ? <option value="">{emptyLabel ?? t("leadList.none")}</option> : null}
      {filter ? <option value="none">{t("leadList.none")}</option> : null}
      {items.map((item) => <option key={item.id} value={item.id}>{listItemLabel(t, list, item)}</option>)}
      {canEdit && !filter ? <option value={ADD}>{`+ ${t(addKey)}`}</option> : null}
    </select>
  );
}

/** Small tags on a lead card. */
export function LeadListTags({ categoryId, industryId }: { categoryId: string | null; industryId: string | null }) {
  const { t } = useI18n();
  const { lists } = useLeadLists();
  const category = listValueLabel(t, lists, "categories", categoryId);
  const industry = listValueLabel(t, lists, "industries", industryId);
  if (!category && !industry) return null;
  return (
    <>
      {category ? (
        <span data-testid="lead-category-tag" className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200/60 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/30">
          {category}
        </span>
      ) : null}
      {industry ? (
        <span data-testid="lead-industry-tag" className="inline-flex items-center rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 ring-1 ring-teal-200/60 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/30">
          {industry}
        </span>
      ) : null}
    </>
  );
}


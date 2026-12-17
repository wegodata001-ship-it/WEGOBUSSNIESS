"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { listErrorKey, listItemLabel, useLeadListsState } from "@/components/crm/lead-lists";
import { useI18n } from "@/components/providers/i18n-provider";
import { confirmDelete } from "@/components/ui/confirm-delete";
import { Spinner } from "@/components/ui/spinner";
import type { LeadListChange } from "@/lib/crm/client";
import type { MessageKey } from "@/lib/i18n/types";
import { LEAD_ACTION_KINDS, type LeadActionKind, type LeadListItem, type LeadListName } from "@/types/lead";

const LISTS: Array<{ id: LeadListName; title: MessageKey; add: MessageKey }> = [
  { id: "categories", title: "leadList.category", add: "leadList.addCategory" },
  { id: "industries", title: "leadList.industry", add: "leadList.addIndustry" },
  { id: "actionTypes", title: "leadAction.typesTitle", add: "leadList.addActionType" },
  { id: "lostReasons", title: "leadList.lostReason", add: "leadList.addLostReason" },
];

/**
 * Full management of the business lead lists: add, rename, turn off / on, set how an action
 * type behaves, delete a value nothing uses. Built-in values can be renamed or turned off.
 */
export function LeadListsSettings({ businessId }: { businessId: string }) {
  const { t } = useI18n();
  const state = useLeadListsState(businessId);
  const [error, setError] = useState("");

  async function run(change: LeadListChange) {
    const result = await state.change(change);
    if (!result.ok) {
      setError(t(listErrorKey(result.error)));
      return false;
    }
    setError("");
    return true;
  }

  if (!state.loaded) return <Spinner label={t("common.loading")} />;
  if (!state.canEdit) return <p className="text-sm text-slate-500">{t("empty.noAccess")}</p>;

  return (
    <div className="space-y-6" data-testid="lead-lists-settings">
      <p className="text-sm text-slate-600">{t("leadList.settingsHelp")}</p>
      {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="lead-lists-error">{error}</p> : null}
      {LISTS.map((list) => (
        <ListEditor key={list.id} list={list.id} title={t(list.title)} addLabel={t(list.add)} items={state.lists[list.id]} run={run} />
      ))}
    </div>
  );
}

function ListEditor({
  list,
  title,
  addLabel,
  items,
  run,
}: {
  list: LeadListName;
  title: string;
  addLabel: string;
  items: LeadListItem[];
  run: (change: LeadListChange) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<LeadActionKind>("OTHER");
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(change: LeadListChange, after?: () => void) {
    setBusy(true);
    const ok = await run(change);
    setBusy(false);
    if (ok) after?.();
  }

  return (
    <section data-testid={`lead-list-${list}`}>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{title}</h3>
      <ul className="divide-y divide-slate-100 rounded-2xl border border-[var(--line)]">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="lead-list-item" data-active={item.active}>
            {editing?.id === item.id ? (
              <>
                <input
                  autoFocus
                  className={`${inputClass} h-9 min-w-0 flex-1`}
                  value={editing.label}
                  onChange={(event) => setEditing({ id: item.id, label: event.target.value })}
                />
                <button type="button" disabled={busy} aria-label={t("common.save")} className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white"
                  onClick={() => void act({ op: "rename", list, id: item.id, label: editing.label }, () => setEditing(null))}>
                  <Check className="h-4 w-4" />
                </button>
                <button type="button" aria-label={t("common.cancel")} className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100" onClick={() => setEditing(null)}>
                  <X className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <span className={`min-w-0 flex-1 truncate text-sm ${item.active ? "text-slate-800" : "text-slate-400 line-through"}`}>
                  {listItemLabel(t, list, item)}
                </span>
                {list === "actionTypes" ? (
                  item.builtin ? (
                    <span className="text-xs text-slate-400">{t(`leadAction.kind.${item.kind ?? "OTHER"}` as MessageKey)}</span>
                  ) : (
                    <select
                      className={`${inputClass} h-9 w-auto text-xs`}
                      value={item.kind ?? "OTHER"}
                      aria-label={t("leadAction.kindLabel")}
                      onChange={(event) => void act({ op: "kind", list: "actionTypes", id: item.id, kind: event.target.value as LeadActionKind })}
                    >
                      {LEAD_ACTION_KINDS.map((value) => <option key={value} value={value}>{t(`leadAction.kind.${value}` as MessageKey)}</option>)}
                    </select>
                  )
                ) : null}
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={item.active}
                    disabled={busy}
                    data-testid="lead-list-toggle"
                    onChange={(event) => void act({ op: "toggle", list, id: item.id, active: event.target.checked })}
                  />
                  {t("leadList.active")}
                </label>
                <button type="button" aria-label={t("common.edit")} className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                  onClick={() => setEditing({ id: item.id, label: listItemLabel(t, list, item) })}>
                  <Pencil className="h-4 w-4" />
                </button>
                {!item.builtin ? (
                  <button type="button" aria-label={t("common.delete")} data-testid="lead-list-delete" className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-red-600 hover:bg-red-50"
                    onClick={async () => {
                      if (await confirmDelete(listItemLabel(t, list, item))) await act({ op: "delete", list, id: item.id });
                    }}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </>
            )}
          </li>
        ))}
        {!items.length ? <li className="px-3 py-3 text-sm text-slate-400">{t("leadList.emptyList")}</li> : null}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          className={`${inputClass} h-10 min-w-0 flex-1`}
          value={label}
          placeholder={addLabel}
          data-testid={`lead-list-add-${list}`}
          onChange={(event) => setLabel(event.target.value)}
        />
        {list === "actionTypes" ? (
          <select className={`${inputClass} h-10 w-auto`} value={kind} onChange={(event) => setKind(event.target.value as LeadActionKind)} aria-label={t("leadAction.kindLabel")}>
            {LEAD_ACTION_KINDS.map((value) => <option key={value} value={value}>{t(`leadAction.kind.${value}` as MessageKey)}</option>)}
          </select>
        ) : null}
        <button
          type="button"
          disabled={busy || !label.trim()}
          onClick={() => void act({ op: "add", list, label: label.trim(), kind: list === "actionTypes" ? kind : undefined }, () => setLabel(""))}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {t("leadList.add")}
        </button>
      </div>
    </section>
  );
}

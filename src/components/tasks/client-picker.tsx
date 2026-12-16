"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ClientRenameDialog } from "@/components/clients/client-rename-dialog";
import { Building2, Check, ChevronDown, Pencil, Plus, Search, X } from "lucide-react";
import { formLabelClass, inputClass, linkButtonClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { CLIENT_TYPES, type ClientType } from "@/lib/clients/client-types";
import type { MessageKey } from "@/lib/i18n/types";
import type { ClientUseKind } from "@/lib/clients/client-usage";
import {
  clientUsageRequest,
  createClientRequest,
  setClientTypesRequest,
  updateClientRequest,
  type ClientUsageRow,
} from "@/lib/work-catalog/client";
import type { PickerClient } from "@/lib/work-log/client";

export type ClientValue = { clientId: string | null; clientName: string };

const TYPE_KEYS: Record<ClientType, MessageKey> = {
  SYSTEMS: "clientType.SYSTEMS",
  BOOKKEEPING: "clientType.BOOKKEEPING",
};

/** "מערכות" / "הנהלת חשבונות" tags next to a client's name; they never shrink (the name truncates instead). */
export function ClientTypeTags({ types, className = "" }: { types: ClientType[] | undefined; className?: string }) {
  const { t } = useI18n();
  if (!types?.length) return null;
  return (
    <span className={`inline-flex shrink-0 flex-wrap gap-1 ${className}`}>
      {types.map((type) => (
        <span
          key={type}
          className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
            type === "SYSTEMS" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {t(TYPE_KEYS[type])}
        </span>
      ))}
    </span>
  );
}

/** One in-place row for adding a name: field + "שמירה" + "ביטול" (no box around it). */
export function InlineAddRow({
  value,
  onChange,
  placeholder,
  busy,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex gap-2">
      <input
        autoFocus
        className={inputClass}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onSave();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <button type="button" disabled={busy || !value.trim()} onClick={onSave} className="h-11 shrink-0 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white disabled:opacity-50">
        {t("common.save")}
      </button>
      <button type="button" onClick={onCancel} className="h-11 shrink-0 rounded-xl px-3 text-sm font-medium text-slate-600 hover:bg-slate-100">
        {t("common.cancel")}
      </button>
    </div>
  );
}

/**
 * "למי?" — search the clients, add a new one in place, and mark its type(s).
 * Types are saved on the client itself, so every task and report sees them.
 */
export function ClientPicker({
  businessId,
  clients,
  value,
  onChange,
  onClientsChange,
  disabled,
}: {
  businessId: string;
  clients: PickerClient[];
  value: ClientValue;
  onChange: (next: ClientValue) => void;
  onClientsChange: (next: PickerClient[]) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  /** Clients this person may fix (name + type; by id), with what still uses each — fresh on every open. */
  const [usage, setUsage] = useState<Map<string, ClientUsageRow>>(new Map());
  const [listNotice, setListNotice] = useState("");
  const [editing, setEditing] = useState<{ clientId: string; name: string; types: ClientType[] } | null>(null);
  /** Owner / manager: a client in use is renamed everywhere at once instead of being blocked. */
  const [canRenameAll, setCanRenameAll] = useState(false);
  const [renameOffer, setRenameOffer] = useState<{ id: string; name: string; usedBy: ClientUseKind[] } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  function inUseMessage(name: string, kinds: ClientUseKind[]) {
    return t("clients.inUse", { name, uses: kinds.map((kind) => t(`clients.use.${kind}` as MessageKey)).join(" / ") });
  }

  function failureMessage(result: { error: string; name?: string; usedBy?: ClientUseKind[] }, fallbackName: string) {
    if (result.error === "CLIENT_IN_USE") return inUseMessage(result.name || fallbackName, result.usedBy ?? []);
    if (result.error === "DUPLICATE_NAME") return t("clients.duplicateName");
    return t("work.saveFailed");
  }

  const named = useMemo(() => clients.filter((item) => item.name), [clients]);
  const current = named.find((item) => (value.clientId ? item.clientId === value.clientId : item.name === value.clientName)) ?? null;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? named.filter((item) => item.name.toLowerCase().includes(needle)) : named;
  }, [named, query]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey, true);
    searchRef.current?.focus();
    setListNotice("");
    setRenameOffer(null);
    let alive = true;
    void clientUsageRequest(businessId).then((result) => {
      if (!alive || !result.ok) return;
      setUsage(new Map(result.clients.map((row) => [row.clientId, row])));
      setCanRenameAll(Boolean(result.canRenameEverywhere));
    });
    return () => {
      alive = false;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [businessId, open]);

  function startEdit(client: PickerClient, row: ClientUsageRow) {
    if (row.usedBy.length) {
      if (canRenameAll) {
        setListNotice("");
        setRenameOffer({ id: row.clientId, name: client.name, usedBy: row.usedBy });
      } else {
        setListNotice(inUseMessage(client.name, row.usedBy));
      }
      return;
    }
    setEditing({ clientId: row.clientId, name: client.name, types: client.clientTypes });
    setAdding(false);
    setError("");
    setOpen(false);
  }

  async function saveEdit() {
    if (!editing || busy || !editing.name.trim()) return;
    setBusy(true);
    setError("");
    const result = await updateClientRequest(businessId, editing.clientId, editing.name.trim(), editing.types);
    setBusy(false);
    if (!result.ok) {
      setError(failureMessage(result, editing.name));
      return;
    }
    onClientsChange(clients.map((item) => (item.clientId === editing.clientId ? { ...item, name: result.name, clientTypes: result.clientTypes } : item)));
    if (value.clientId === editing.clientId) onChange({ clientId: editing.clientId, clientName: result.name });
    setEditing(null);
  }


  function pick(client: PickerClient | null) {
    onChange(client ? { clientId: client.clientId, clientName: client.name } : { clientId: null, clientName: "" });
    setOpen(false);
    setQuery("");
  }

  async function addClient() {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError("");
    const result = await createClientRequest(businessId, name);
    setBusy(false);
    if (!result.ok) {
      setError(t("work.saveFailed"));
      return;
    }
    const exists = clients.some((item) => item.clientId === result.id);
    const created: PickerClient = { key: `c:${result.id}`, clientId: result.id, name: result.name, clientTypes: [], projects: [] };
    // A client known only by name (from projects) becomes a real client with the same projects.
    const merged = exists
      ? clients
      : [...clients.filter((item) => !(item.clientId === null && item.name === result.name)), {
        ...created,
        projects: clients.find((item) => item.clientId === null && item.name === result.name)?.projects ?? [],
      }];
    onClientsChange(merged);
    onChange({ clientId: result.id, clientName: result.name });
    setAdding(false);
    setNewName("");
  }

  async function toggleType(type: ClientType) {
    if (!current || busy) return;
    const types = current.clientTypes.includes(type)
      ? current.clientTypes.filter((item) => item !== type)
      : CLIENT_TYPES.filter((item) => item === type || current.clientTypes.includes(item));
    setBusy(true);
    setError("");
    let clientId = current.clientId;
    if (!clientId) {
      const created = await createClientRequest(businessId, current.name, types);
      if (!created.ok) {
        setBusy(false);
        setError(t("work.saveFailed"));
        return;
      }
      clientId = created.id;
      onChange({ clientId, clientName: current.name });
    }
    const result = await setClientTypesRequest(businessId, clientId, types);
    setBusy(false);
    if (!result.ok) {
      setError(t("work.saveFailed"));
      return;
    }
    onClientsChange(clients.map((item) => (item.key === current.key ? { ...item, clientId, key: `c:${clientId}`, clientTypes: types } : item)));
  }

  return (
    <div className="grid gap-x-4 gap-y-3 md:grid-cols-2" ref={rootRef}>
      <div>
      <span className={formLabelClass}>{t("common.client")}</span>
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          data-testid="task-client-picker"
          onClick={() => setOpen((state) => !state)}
          className={`${inputClass} flex items-center gap-2 text-start disabled:opacity-70`}
        >
          <Building2 className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
          <span className={`min-w-0 flex-1 truncate ${value.clientName ? "" : "text-slate-400"}`}>{value.clientName || t("taskForm.pickClient")}</span>
          <ClientTypeTags types={current?.clientTypes} />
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
                placeholder={t("taskForm.searchClient")}
                className="h-11 w-full bg-transparent text-sm text-slate-900 outline-none"
              />
              {value.clientName ? (
                <button type="button" onClick={() => pick(null)} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-50">
                  <X className="h-3.5 w-3.5" /> {t("workLog.clearTarget")}
                </button>
              ) : null}
            </div>
            {listNotice ? (
              <p role="status" className="border-b border-slate-100 bg-[rgb(229_169_60/0.12)] px-3 py-2 text-xs leading-5 text-slate-700" data-testid="client-list-notice">
                {listNotice}
              </p>
            ) : null}
            {renameOffer ? (
              <div role="status" className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[rgb(229_169_60/0.12)] px-3 py-2" data-testid="client-rename-offer">
                <p className="min-w-0 flex-1 text-xs leading-5 text-slate-700">
                  {t("clients.inUseManager", { name: renameOffer.name, uses: renameOffer.usedBy.map((kind) => t(`clients.use.${kind}` as MessageKey)).join(" / ") })}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming({ id: renameOffer.id, name: renameOffer.name });
                    setRenameOffer(null);
                    setOpen(false);
                  }}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white"
                  data-testid="client-rename-everywhere"
                >
                  <Pencil className="h-3.5 w-3.5" /> {t("clients.renameEverywhere")}
                </button>
              </div>
            ) : null}
            <div role="listbox" className="max-h-64 overflow-y-auto p-1">
              {filtered.map((client) => {
                const selected = current?.key === client.key;
                // Only real clients (clients collection) that this person added, or any for a manager.
                const row = client.clientId ? usage.get(client.clientId) : undefined;
                const inUse = Boolean(row?.usedBy.length);
                const blocked = inUse && !canRenameAll;
                const blockedText = row && blocked ? inUseMessage(client.name, row.usedBy) : "";
                return (
                  <div key={client.key} className={`flex items-center gap-1 rounded-xl ${selected ? "bg-slate-100" : "hover:bg-slate-50"}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => pick(client)}
                      className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-start text-sm ${selected ? "font-medium" : ""}`}
                    >
                      <span className="min-w-0 flex-1 truncate text-slate-800">{client.name}</span>
                      <ClientTypeTags types={client.clientTypes} />
                      {selected ? <Check className="h-4 w-4 text-[var(--brand-primary)]" /> : null}
                    </button>
                    {row && !disabled ? (
                      <span className="flex shrink-0 items-center" data-testid="client-row-actions">
                        <button
                          type="button"
                          aria-disabled={blocked}
                          title={blocked ? blockedText : inUse ? t("clients.renameEverywhere") : t("clients.edit")}
                          aria-label={t("clients.edit")}
                          onClick={() => startEdit(client, row)}
                          className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${blocked ? "cursor-not-allowed text-slate-300" : "text-slate-500 hover:bg-white hover:text-[var(--brand-primary)]"}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {!filtered.length ? <p className="px-3 py-3 text-center text-sm text-slate-500">{t("taskForm.noClients")}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setAdding(true);
                setNewName(query.trim());
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-start text-sm font-medium text-[var(--brand-primary)] hover:bg-amber-50"
            >
              <Plus className="h-4 w-4" /> {t("taskForm.newClient")}
            </button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-2 grid gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-2" data-testid="client-edit-row">
          <input
            autoFocus
            className={inputClass}
            aria-label={t("clients.nameLabel")}
            value={editing.name}
            onChange={(event) => setEditing({ ...editing, name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void saveEdit();
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {CLIENT_TYPES.map((type) => {
              const on = editing.types.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setEditing({ ...editing, types: on ? editing.types.filter((item) => item !== type) : CLIENT_TYPES.filter((item) => item === type || editing.types.includes(item)) })}
                  className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2 text-xs font-medium ${on ? "border-[var(--brand-primary)] text-[var(--brand-primary)]" : "border-slate-200 text-slate-600"}`}
                >
                  {on ? <Check className="h-3.5 w-3.5" /> : null}
                  {t(TYPE_KEYS[type])}
                </button>
              );
            })}
            <span className="ms-auto flex gap-2">
              <button type="button" disabled={busy || !editing.name.trim()} onClick={() => void saveEdit()} className="h-9 rounded-lg bg-[var(--brand-primary)] px-3 text-sm font-semibold text-white disabled:opacity-50">
                {t("common.save")}
              </button>
              <button type="button" onClick={() => { setEditing(null); setError(""); }} className="h-9 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100">
                {t("common.cancel")}
              </button>
            </span>
          </div>
        </div>
      ) : adding ? (
        <InlineAddRow
          value={newName}
          onChange={setNewName}
          placeholder={t("taskForm.newClientName")}
          busy={busy}
          onSave={() => void addClient()}
          onCancel={() => setAdding(false)}
        />
      ) : !disabled ? (
        <button
          type="button"
          className={`${linkButtonClass} mt-1`}
          data-testid="task-client-add"
          onClick={() => {
            setAdding(true);
            setNewName("");
            setError("");
          }}
        >
          <Plus className="h-3.5 w-3.5" /> {t("taskForm.newClient")}
        </button>
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      {renaming ? (
        <ClientRenameDialog
          businessId={businessId}
          client={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={(name) => {
            onClientsChange(clients.map((item) => (item.clientId === renaming.id ? { ...item, name } : item)));
            if (value.clientId === renaming.id) onChange({ clientId: renaming.id, clientName: name });
          }}
        />
      ) : null}
      </div>

      <div>
        <span className={formLabelClass}>{t("taskForm.clientType")}</span>
        <p className="-mt-1 mb-1.5 text-xs text-slate-500">{t("taskForm.clientServicesHint")}</p>
        <div className="grid grid-cols-2 gap-2">
          {CLIENT_TYPES.map((type) => {
            const on = Boolean(current?.clientTypes.includes(type));
            return (
              <button
                key={type}
                type="button"
                disabled={!current || busy || disabled}
                aria-pressed={on}
                onClick={() => void toggleType(type)}
                className={`inline-flex h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  on
                    ? "border-[var(--brand-primary)] bg-[rgb(var(--brand-primary-rgb)/0.1)] text-[var(--brand-primary)]"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {on ? <Check className="h-4 w-4" /> : null}
                {t(TYPE_KEYS[type])}
              </button>
            );
          })}
        </div>
        {!current ? <p className="mt-1.5 text-xs text-slate-500">{t("taskForm.clientTypeHint")}</p> : null}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { CLIENT_TYPES, type ClientType } from "@/lib/clients/client-types";
import type { MessageKey } from "@/lib/i18n/types";
import { createClientRequest, setClientTypesRequest } from "@/lib/work-catalog/client";
import type { PickerClient } from "@/lib/work-log/client";

export type ClientValue = { clientId: string | null; clientName: string };

const TYPE_KEYS: Record<ClientType, MessageKey> = {
  SYSTEMS: "clientType.SYSTEMS",
  BOOKKEEPING: "clientType.BOOKKEEPING",
};

/** "מערכות" / "הנה״ח" tags next to a client's name. */
export function ClientTypeTags({ types, className = "" }: { types: ClientType[] | undefined; className?: string }) {
  const { t } = useI18n();
  if (!types?.length) return null;
  return (
    <span className={`inline-flex flex-wrap gap-1 ${className}`}>
      {types.map((type) => (
        <span
          key={type}
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
            type === "SYSTEMS" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {t(TYPE_KEYS[type])}
        </span>
      ))}
    </span>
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
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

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
    <div className="space-y-2" ref={rootRef}>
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
            <div role="listbox" className="max-h-64 overflow-y-auto p-1">
              {filtered.map((client) => {
                const selected = current?.key === client.key;
                return (
                  <button
                    key={client.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => pick(client)}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm hover:bg-slate-50 ${selected ? "bg-slate-100 font-medium" : ""}`}
                  >
                    <span className="min-w-0 flex-1 truncate text-slate-800">{client.name}</span>
                    <ClientTypeTags types={client.clientTypes} />
                    {selected ? <Check className="h-4 w-4 text-[var(--brand-primary)]" /> : null}
                  </button>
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

      {adding ? (
        <div className="flex gap-2">
          <input
            autoFocus
            className={inputClass}
            value={newName}
            placeholder={t("taskForm.newClientName")}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void addClient();
              }
            }}
          />
          <button type="button" disabled={busy || !newName.trim()} onClick={() => void addClient()} className="h-11 shrink-0 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-medium text-white disabled:opacity-50">
            {t("common.save")}
          </button>
          <button type="button" onClick={() => setAdding(false)} className="h-11 shrink-0 rounded-xl px-2 text-sm text-slate-500 hover:bg-slate-100" aria-label={t("common.cancel")}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {current ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">{t("taskForm.clientType")}:</span>
          {CLIENT_TYPES.map((type) => {
            const on = current.clientTypes.includes(type);
            return (
              <button
                key={type}
                type="button"
                disabled={busy || disabled}
                aria-pressed={on}
                onClick={() => void toggleType(type)}
                className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition disabled:opacity-60 ${
                  on ? "border-transparent bg-[var(--brand-primary)] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {on ? <Check className="h-3 w-3" /> : null}
                {t(TYPE_KEYS[type])}
              </button>
            );
          })}
        </div>
      ) : null}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

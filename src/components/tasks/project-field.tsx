"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { createProjectRequest } from "@/lib/work-catalog/client";
import type { PickerClient } from "@/lib/work-log/client";
import type { Project } from "@/types/department";
import type { ClientValue } from "@/components/tasks/client-picker";

/**
 * Project for the task. With a client chosen, only that client's projects are listed.
 * "+ פרויקט חדש" opens a small field right here (name; the chosen client is used),
 * saves it and selects it — no other window.
 */
export function ProjectField({
  businessId,
  projects,
  clients,
  client,
  value,
  onChange,
  onCreated,
  disabled,
}: {
  businessId: string;
  projects: Project[];
  clients: PickerClient[];
  client: ClientValue;
  value: string;
  onChange: (projectId: string, client?: ClientValue) => void;
  onCreated: () => Promise<void> | void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Array<{ id: string; name: string; pending: boolean }>>([]);

  const group = client.clientName
    ? clients.find((item) => (client.clientId ? item.clientId === client.clientId : item.name === client.clientName))
    : null;
  const pending = new Set(clients.flatMap((item) => item.projects.filter((project) => project.needsManagerReview).map((project) => project.id)));
  const base = group
    ? group.projects.map((project) => ({ id: project.id, name: project.name }))
    : projects.filter((item) => item.isActive || item.id === value).map((item) => ({ id: item.id, name: item.name }));
  const options = [...base, ...created.filter((item) => !base.some((option) => option.id === item.id))];
  if (value && !options.some((item) => item.id === value)) {
    const known = projects.find((item) => item.id === value);
    if (known) options.push({ id: known.id, name: known.name });
  }

  function pick(projectId: string) {
    if (!projectId || client.clientName) {
      onChange(projectId);
      return;
    }
    // Picking a project first fills in its client.
    const owner = clients.find((item) => item.projects.some((project) => project.id === projectId));
    onChange(projectId, owner?.name ? { clientId: owner.clientId, clientName: owner.name } : undefined);
  }

  async function save() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    const result = await createProjectRequest(businessId, { name: trimmed, clientId: client.clientId, clientName: client.clientName });
    setBusy(false);
    if (!result.ok) {
      setError(result.error === "DUPLICATE_PROJECT" ? t("work.duplicateName") : t("work.saveFailed"));
      return;
    }
    setCreated((current) => [...current, { id: result.id, name: result.name, pending: result.needsManagerReview }]);
    onChange(result.id);
    setAdding(false);
    setName("");
    void onCreated();
  }

  const isPending = Boolean(value) && (pending.has(value) || created.some((item) => item.id === value && item.pending));

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <select className={inputClass} value={value} disabled={disabled} onChange={(event) => pick(event.target.value)} data-testid="task-project-select">
          <option value="">{group ? t("taskForm.noProjectForClient") : t("work.pickProject")}</option>
          {options.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
        {!adding && !disabled ? (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
              setError("");
            }}
            className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 text-sm font-medium text-[var(--brand-primary)] hover:bg-amber-50"
            data-testid="task-project-add"
          >
            <Plus className="h-4 w-4" /> <span className="hidden sm:inline">{t("taskForm.newProject")}</span>
          </button>
        ) : null}
      </div>
      {isPending ? <p className="text-xs font-medium text-amber-700">{t("taskForm.projectPending")}</p> : null}
      {adding ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2">
          <div className="flex gap-2">
            <input
              autoFocus
              className={inputClass}
              value={name}
              placeholder={t("work.projectName")}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void save();
                }
              }}
            />
            <button type="button" disabled={busy || !name.trim()} onClick={() => void save()} className="h-11 shrink-0 rounded-xl bg-[var(--brand-primary)] px-3 text-sm font-medium text-white disabled:opacity-50">
              {t("common.save")}
            </button>
            <button type="button" onClick={() => setAdding(false)} aria-label={t("common.cancel")} className="h-11 shrink-0 rounded-xl px-2 text-slate-500 hover:bg-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            {client.clientName ? t("taskForm.projectForClient", { client: client.clientName }) : t("taskForm.projectNoClient")}
          </p>
          {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

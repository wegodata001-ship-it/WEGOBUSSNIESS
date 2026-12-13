"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { inputClass, linkButtonClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { createProjectRequest } from "@/lib/work-catalog/client";
import type { PickerClient } from "@/lib/work-log/client";
import type { Project } from "@/types/department";
import { InlineAddRow, type ClientValue } from "@/components/tasks/client-picker";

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
    <div>
      <select className={inputClass} value={value} disabled={disabled} onChange={(event) => pick(event.target.value)} data-testid="task-project-select">
        <option value="">{group ? t("taskForm.noProjectForClient") : t("work.pickProject")}</option>
        {options.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
      {group ? (
        <p className="mt-1.5 text-xs text-slate-500" data-testid="task-project-hint">
          {options.length
            ? t("taskForm.projectsOfClient", { client: client.clientName })
            : t("taskForm.noProjectsForClient")}
        </p>
      ) : null}
      {isPending ? <p className="mt-1.5 text-xs font-medium text-amber-700">{t("taskForm.projectPending")}</p> : null}
      {adding ? (
        <>
          <InlineAddRow
            value={name}
            onChange={setName}
            placeholder={t("work.projectName")}
            busy={busy}
            onSave={() => void save()}
            onCancel={() => setAdding(false)}
          />
          <p className="mt-1.5 text-xs text-slate-500">
            {client.clientName ? t("taskForm.projectForClient", { client: client.clientName }) : t("taskForm.projectNoClient")}
          </p>
        </>
      ) : !disabled ? (
        <button
          type="button"
          onClick={() => {
            setAdding(true);
            setError("");
          }}
          className={`${linkButtonClass} mt-1`}
          data-testid="task-project-add"
        >
          <Plus className="h-3.5 w-3.5" /> {t("taskForm.newProject")}
        </button>
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

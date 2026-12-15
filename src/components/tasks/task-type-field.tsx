"use client";

import { useState } from "react";
import { Tag } from "lucide-react";
import { GhostButton, inputClass } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { InlineAddRow } from "@/components/tasks/client-picker";
import { confirmDelete } from "@/components/ui/confirm-delete";
import type { MessageKey } from "@/lib/i18n/types";
import { changeTaskType, useTaskTypeName, useTaskTypes } from "@/lib/tasks/task-types-client";
import { hasTaskType, NO_TASK_TYPE, taskTypeOptions } from "@/lib/tasks/task-types";

const NEW_TYPE = "__new__";

export function taskTypeErrorKey(code: string): MessageKey {
  const map: Record<string, MessageKey> = {
    NAME_REQUIRED: "taskTypes.nameRequired",
    DUPLICATE_NAME: "taskTypes.duplicate",
    IN_USE: "taskTypes.inUse",
    LAST_ACTIVE: "taskTypes.lastActive",
    TOO_MANY: "taskTypes.tooMany",
    FORBIDDEN: "taskTypes.forbidden",
  };
  return map[code] ?? "common.failed";
}

/** "סוג משימה" as a small tag (nothing for a task with no type). */
export function TaskTypeTag({ businessId, id, className = "" }: { businessId: string | null | undefined; id: string | null | undefined; className?: string }) {
  const nameOf = useTaskTypeName(businessId);
  if (!hasTaskType(id)) return null;
  const name = nameOf(id);
  if (!name) return null;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ${className}`}
      data-testid="task-type-tag"
    >
      <Tag className="h-3 w-3 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * The "סוג משימה" drop-down of the task window. Owners/managers also get "+ סוג חדש" at the end of
 * the list: the new type is saved for the whole business and picked for this task.
 */
export function TaskTypeSelect({
  businessId,
  value,
  onChange,
  canManage,
}: {
  businessId: string;
  value: string;
  onChange: (next: string) => void;
  canManage: boolean;
}) {
  const { t } = useI18n();
  const { types } = useTaskTypes(businessId);
  const nameOf = useTaskTypeName(businessId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = taskTypeOptions(types, value);

  async function add() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    const result = await changeTaskType(businessId, { action: "add", name });
    setBusy(false);
    if (!result.ok) {
      setError(t(taskTypeErrorKey(result.error)));
      return;
    }
    onChange(result.id);
    setName("");
    setAdding(false);
  }

  return (
    <div>
      <select
        className={inputClass}
        data-testid="task-type-select"
        value={hasTaskType(value) ? value : NO_TASK_TYPE}
        onChange={(event) => {
          if (event.target.value === NEW_TYPE) {
            setAdding(true);
            return;
          }
          onChange(event.target.value);
        }}
      >
        <option value={NO_TASK_TYPE}>{t("taskTypes.none")}</option>
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {nameOf(item.id)}{item.active ? "" : ` (${t("taskTypes.off")})`}
          </option>
        ))}
        {canManage ? <option value={NEW_TYPE}>{t("taskTypes.add")}</option> : null}
      </select>
      {adding ? (
        <InlineAddRow
          value={name}
          onChange={setName}
          placeholder={t("taskTypes.namePlaceholder")}
          busy={busy}
          onSave={() => void add()}
          onCancel={() => { setAdding(false); setName(""); setError(""); }}
        />
      ) : null}
      {error ? <p className="mt-1.5 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

/** Settings: the list of task types — add, rename, turn off/on, remove (only a type no task uses). */
export function TaskTypesSettings({ businessId }: { businessId: string }) {
  const { t } = useI18n();
  const { types } = useTaskTypes(businessId);
  const nameOf = useTaskTypeName(businessId);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(change: Parameters<typeof changeTaskType>[1]) {
    setBusy(true);
    setError("");
    const result = await changeTaskType(businessId, change);
    setBusy(false);
    if (!result.ok) setError(t(taskTypeErrorKey(result.error)));
    return result.ok;
  }

  return (
    <div data-testid="task-types-settings">
      <p className="mb-3 text-sm text-slate-600">{t("taskTypes.settingsHint")}</p>
      <ul className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
        {types.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            {editing?.id === item.id ? (
              <div className="min-w-0 flex-1">
                <InlineAddRow
                  value={editing.name}
                  onChange={(next) => setEditing({ id: item.id, name: next })}
                  placeholder={t("taskTypes.namePlaceholder")}
                  busy={busy}
                  onSave={() => void run({ action: "rename", id: item.id, name: editing.name }).then((ok) => { if (ok) setEditing(null); })}
                  onCancel={() => setEditing(null)}
                />
              </div>
            ) : (
              <>
                <span className={`min-w-0 truncate text-sm font-medium ${item.active ? "text-slate-900" : "text-slate-400 line-through"}`}>
                  {nameOf(item.id)}
                  {item.active ? null : <span className="ms-2 text-xs font-normal no-underline">({t("taskTypes.off")})</span>}
                </span>
                <div className="flex flex-wrap gap-1">
                  <GhostButton disabled={busy} onClick={() => setEditing({ id: item.id, name: nameOf(item.id) })}>{t("taskTypes.rename")}</GhostButton>
                  <GhostButton disabled={busy} onClick={() => void run({ action: "setActive", id: item.id, active: !item.active })}>
                    {item.active ? t("common.deactivate") : t("common.activate")}
                  </GhostButton>
                  <GhostButton
                    disabled={busy}
                    onClick={() => void confirmDelete(t("confirmDelete.message")).then((ok) => { if (ok) void run({ action: "remove", id: item.id }); })}
                  >
                    <span className="text-rose-700">{t("common.delete")}</span>
                  </GhostButton>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <InlineAddRow
          value={newName}
          onChange={setNewName}
          placeholder={t("taskTypes.namePlaceholder")}
          busy={busy}
          onSave={() => void run({ action: "add", name: newName }).then((ok) => { if (ok) { setNewName(""); setAdding(false); } })}
          onCancel={() => { setAdding(false); setNewName(""); }}
        />
      ) : (
        <button type="button" className="mt-3 text-sm font-semibold text-[var(--brand-primary)] hover:underline" onClick={() => setAdding(true)}>
          {t("taskTypes.add")}
        </button>
      )}
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}

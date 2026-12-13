"use client";

import { useEffect, useState } from "react";
import { Minus, Pencil, Plus } from "lucide-react";
import { GhostButton, Modal } from "@/components/admin/ui";
import { useI18n } from "@/components/providers/i18n-provider";
import { Spinner } from "@/components/ui/spinner";
import { formatHoursMinutes } from "@/lib/admin/work-duration";
import type { MessageKey } from "@/lib/i18n/types";
import { fetchLogHistory } from "@/lib/work-log/client";
import { diffEntries, entryMinutes, entryTargetLabel, type EntryChangeField } from "@/lib/work-log/rules";
import type { WorkLogEntry, WorkLogHistoryItem } from "@/types/work-log";

const FIELD_KEYS: Record<EntryChangeField, MessageKey> = {
  target: "workLog.target",
  task: "workLog.task",
  description: "workLog.description",
  activity: "workLog.activityType",
  time: "workLog.time",
};

export function formatStamp(value: Date | null, locale: string) {
  if (!value) return "";
  return value.toLocaleString(locale === "ar" ? "ar" : "he-IL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeText(entry: WorkLogEntry) {
  const total = formatHoursMinutes(entryMinutes(entry));
  return entry.timeMode === "RANGE" && entry.startTime && entry.endTime ? `${total} (${entry.startTime}–${entry.endTime})` : total;
}

/** What changed in a log after "end of day" or on a past day, newest first. */
export function WorkLogHistoryModal({
  businessId,
  logId,
  title,
  nameOf,
  onClose,
}: {
  businessId: string;
  logId: string;
  title: string;
  nameOf: (employeeId: string | null) => string;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<WorkLogHistoryItem[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchLogHistory(businessId, logId).then((result) => {
      if (!active) return;
      if (result.ok) setItems(result.items);
      else setError(true);
    });
    return () => {
      active = false;
    };
  }, [businessId, logId]);

  function fieldValue(entry: WorkLogEntry, field: EntryChangeField) {
    if (field === "target") return entryTargetLabel(entry);
    if (field === "task") return entry.taskTitle || "—";
    if (field === "description") return entry.description || "—";
    if (field === "activity") return entry.activityType ? t(`workLog.activity.${entry.activityType}` as MessageKey) : "—";
    return timeText(entry);
  }

  function rowSummary(entry: WorkLogEntry) {
    return [entryTargetLabel(entry), entry.description, timeText(entry)].filter(Boolean).join(" · ");
  }

  return (
    <Modal title={title} onClose={onClose} footer={<GhostButton onClick={onClose}>{t("common.close")}</GhostButton>}>
      {error ? <p className="text-sm text-red-600">{t("workLog.loadFailed")}</p> : null}
      {!items && !error ? <Spinner label={t("common.loading")} /> : null}
      {items && !items.length ? <p className="text-sm text-slate-500">{t("workLog.historyEmpty")}</p> : null}
      {items?.length ? (
        <ol className="space-y-3">
          {items.map((item) => {
            const changes = diffEntries(item.beforeEntries, item.afterEntries);
            return (
              <li key={item.id} className="rounded-xl border border-[var(--line)] p-3">
                <p className="text-sm font-semibold text-slate-900">
                  {t("workLog.historyBy", { name: nameOf(item.byEmployeeId), time: formatStamp(item.at, locale) })}
                </p>
                <p className="mb-2 text-xs text-slate-500">{t(`workLog.historyWas.${item.statusBefore}` as MessageKey)}</p>
                {changes.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {changes.map((change, index) => {
                      if (change.type === "added") {
                        return (
                          <li key={index} className="flex gap-2 text-emerald-700">
                            <Plus className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{t("workLog.historyAdded")}: {rowSummary(change.entry)}</span>
                          </li>
                        );
                      }
                      if (change.type === "removed") {
                        return (
                          <li key={index} className="flex gap-2 text-red-600">
                            <Minus className="mt-0.5 h-4 w-4 shrink-0" />
                            <span className="line-through decoration-1">{t("workLog.historyRemoved")}: {rowSummary(change.entry)}</span>
                          </li>
                        );
                      }
                      return (
                        <li key={index} className="flex gap-2 text-slate-700">
                          <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                          <div className="min-w-0">
                            <p>{t("workLog.historyChanged")}: {entryTargetLabel(change.after)}</p>
                            <ul className="mt-0.5 space-y-0.5 text-xs text-slate-600">
                              {change.fields.map((field) => (
                                <li key={field}>
                                  <b>{t(FIELD_KEYS[field])}:</b>{" "}
                                  <span className="line-through decoration-1">{fieldValue(change.before, field)}</span>
                                  {" ← "}
                                  <span className="font-medium text-slate-900">{fieldValue(change.after, field)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-xs text-slate-500">{t("workLog.historyNoRowChanges")}</p>}
              </li>
            );
          })}
        </ol>
      ) : null}
    </Modal>
  );
}

"use client";

import { CheckCircle2, Repeat } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import type { MessageKey } from "@/lib/i18n/types";
import { isDoneOn, isRepeating } from "@/lib/tasks/recurrence";
import type { Task } from "@/types/task";

/** "כל יום" + "בוצע היום" on a repeating task; nothing on a one-time task. */
export function RepeatTag({ task, today }: { task: Pick<Task, "repeat" | "occurrenceDone">; today: string }) {
  const { t } = useI18n();
  if (!isRepeating(task.repeat)) return null;
  const done = isDoneOn(task.occurrenceDone, today);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
        <Repeat className="h-3 w-3" /> {t(`repeat.${task.repeat!.kind}` as MessageKey)}
      </span>
      {done ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
          <CheckCircle2 className="h-3 w-3" /> {t("repeat.doneToday")}
        </span>
      ) : null}
    </span>
  );
}

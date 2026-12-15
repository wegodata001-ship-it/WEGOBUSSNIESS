"use client";

import { useState } from "react";
import { CheckCircle2, Repeat } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { UndoQuestion } from "@/components/tasks/undo-done";
import type { MessageKey } from "@/lib/i18n/types";
import { isDoneOn, isRepeating } from "@/lib/tasks/recurrence";
import type { Task } from "@/types/task";

const DONE_CHIP = "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700";

/**
 * "כל יום" + "בוצע היום" on a repeating task; nothing on a one-time task.
 * With `onUndo`, a tap on "בוצע היום" asks "לבטל את הסימון?" first.
 */
export function RepeatTag({
  task,
  today,
  onUndo,
}: {
  task: Pick<Task, "repeat" | "occurrenceDone">;
  today: string;
  onUndo?: () => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!isRepeating(task.repeat)) return null;
  const done = isDoneOn(task.occurrenceDone, today);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
        <Repeat className="h-3 w-3" /> {t(`repeat.${task.repeat!.kind}` as MessageKey)}
      </span>
      {done && onUndo ? (
        asking ? (
          <UndoQuestion
            busy={busy}
            onNo={() => setAsking(false)}
            onYes={() => {
              setBusy(true);
              void Promise.resolve(onUndo()).finally(() => {
                setBusy(false);
                setAsking(false);
              });
            }}
          />
        ) : (
          <button type="button" className={`${DONE_CHIP} hover:ring-1 hover:ring-emerald-300`} title={t("undoDone.question")} onClick={(event) => { event.stopPropagation(); setAsking(true); }} data-testid="done-today-tag">
            <CheckCircle2 className="h-3 w-3" /> {t("repeat.doneToday")}
          </button>
        )
      ) : done ? (
        <span className={DONE_CHIP}>
          <CheckCircle2 className="h-3 w-3" /> {t("repeat.doneToday")}
        </span>
      ) : null}
    </span>
  );
}

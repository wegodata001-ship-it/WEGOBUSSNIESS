"use client";

import { useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import { DraftRestoredNotice, UnsavedLabel } from "@/components/ui/unsaved-changes";
import { draftStorageKey } from "@/lib/forms/form-draft";
import { useFormDraft } from "@/lib/forms/use-form-draft";
import { useUnsavedGuard } from "@/lib/forms/use-unsaved-guard";

/**
 * Draft + unsaved-changes guard for a form window, in one call.
 *
 * - `value` is the form state (only plain fields: never files, and secret-looking fields are
 *   dropped on storage anyway); `onRestore` puts a stored draft back into it.
 * - The saved state is the value the window opened with (or `baseline` when given).
 * - `requestClose()` asks "close without saving?" when there are changes, then forgets the draft.
 * - Call `markSaved()` after a successful save so the draft is removed.
 */
export function useWindowDraft<T extends object>({
  form,
  recordId,
  value,
  baseline,
  onRestore,
  onClose,
  enabled = true,
}: {
  form: string;
  recordId?: string | null;
  value: T;
  baseline?: T;
  onRestore: (draft: T) => void;
  onClose: () => void;
  enabled?: boolean;
}) {
  const { t } = useI18n();
  // Read the session without requiring it: the draft key simply has no user/business before it is ready.
  const auth = useAuth();
  const user = auth.status === "ready" ? auth.user : null;
  const business = auth.status === "ready" ? auth.business : null;
  const [opened] = useState(value);
  /** Set by markSaved() when the window stays open after saving. */
  const [savedNow, setSavedNow] = useState<T | null>(null);
  const saved = savedNow ?? baseline ?? opened;
  const draft = useFormDraft({
    key: enabled ? draftStorageKey({ userId: user?.id, businessId: business?.id, form, recordId }) : null,
    value,
    baseline: saved,
    onRestore,
  });
  useUnsavedGuard(draft.dirty, t("forms.unsaved.confirmLeave"));

  function requestClose() {
    if (draft.dirty && !window.confirm(t("forms.unsaved.confirmClose"))) return;
    draft.clear();
    onClose();
  }

  return {
    dirty: draft.dirty,
    requestClose,
    /** After a successful save: forget the draft; what is in the form now counts as saved. */
    markSaved: (next?: T) => {
      setSavedNow(next ?? value);
      draft.clear();
    },
    /** Remove the stored draft only (a window that is reset and reused after saving). */
    forget: draft.clear,
    notice: draft.restored ? (
      <DraftRestoredNotice onDiscard={() => { draft.clear(); onRestore(saved); }} />
    ) : null,
    unsavedLabel: draft.dirty ? <UnsavedLabel /> : null,
  };
}

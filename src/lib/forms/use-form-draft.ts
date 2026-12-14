"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mergeDraft, parseDraft, sameDraft, serializeDraft } from "@/lib/forms/form-draft";

const SAVE_DELAY_MS = 400;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Keeps an unsaved form in localStorage while typing and offers it back next time.
 *
 * - `key` null → nothing is read or written (no user, form closed…).
 * - `baseline` is the saved state of the record; the form is dirty when `value` differs from it.
 * - On a new key, a stored draft that differs from the baseline is handed to `onRestore`
 *   and `restored` turns true (show "a draft was restored" + "discard draft").
 * - Secret-looking fields are never stored (see form-draft.ts).
 */
export function useFormDraft<T extends object>({
  key,
  value,
  baseline,
  onRestore,
}: {
  key: string | null;
  value: T;
  baseline: T;
  onRestore: (draft: T) => void;
}) {
  const [restored, setRestored] = useState(false);
  const checkedKeyRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreRef = useRef(onRestore);
  restoreRef.current = onRestore;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;

  const dirty = key !== null && !sameDraft(value, baseline);

  const cancelTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  // Offer a stored draft once per key.
  useEffect(() => {
    if (!key) {
      // Closed: the next open of the same record checks for a draft again.
      checkedKeyRef.current = null;
      return;
    }
    if (checkedKeyRef.current === key) return;
    checkedKeyRef.current = key;
    setRestored(false);
    const store = storage();
    const data = parseDraft(store?.getItem(key));
    if (!data) {
      store?.removeItem(key);
      return;
    }
    const merged = mergeDraft(baselineRef.current, data);
    if (sameDraft(merged, baselineRef.current)) {
      store?.removeItem(key);
      return;
    }
    setRestored(true);
    restoreRef.current(merged);
  }, [key]);

  // Write while typing (debounced); remove once the form matches the saved state again.
  useEffect(() => {
    if (!key || checkedKeyRef.current !== key) return;
    cancelTimer();
    const store = storage();
    if (!store) return;
    if (!dirty) {
      store.removeItem(key);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      try {
        store.setItem(key, serializeDraft(value));
      } catch {
        // Storage full or blocked: the form still works, just without a draft.
      }
    }, SAVE_DELAY_MS);
    return cancelTimer;
  }, [cancelTimer, dirty, key, value]);

  /** Forget the stored draft (after a successful save, or "discard draft"). */
  const clear = useCallback(() => {
    cancelTimer();
    if (key) storage()?.removeItem(key);
    setRestored(false);
  }, [cancelTimer, key]);

  return { dirty, restored, clear, dismissRestored: () => setRestored(false) };
}

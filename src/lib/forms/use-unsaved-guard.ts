"use client";

import { useEffect, useId } from "react";

/**
 * Forms with unsaved changes register here. While any is dirty:
 * - closing / reloading the tab shows the browser's own "leave site?" prompt;
 * - clicking an in-app link asks first (the draft stays in the browser either way);
 * - `confirmLeaveUnsaved()` lets a tab switch ask the same question.
 */
const dirtyForms = new Set<string>();
let leaveMessage = "";
let listening = false;

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!dirtyForms.size) return;
  event.preventDefault();
  // Older browsers need a return value; the text itself is not shown.
  event.returnValue = "";
}

function onDocumentClick(event: MouseEvent) {
  if (!dirtyForms.size || event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  if (url.pathname === window.location.pathname && url.search === window.location.search) return;
  if (window.confirm(leaveMessage)) return;
  event.preventDefault();
  event.stopPropagation();
}

function sync() {
  if (typeof window === "undefined") return;
  if (dirtyForms.size && !listening) {
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocumentClick, true);
    listening = true;
  } else if (!dirtyForms.size && listening) {
    window.removeEventListener("beforeunload", onBeforeUnload);
    document.removeEventListener("click", onDocumentClick, true);
    listening = false;
  }
}

export function hasUnsavedForms() {
  return dirtyForms.size > 0;
}

/** True when it is fine to move on (nothing unsaved, or the user agreed). */
export function confirmLeaveUnsaved(message: string) {
  if (!dirtyForms.size || typeof window === "undefined") return true;
  return window.confirm(message);
}

export function useUnsavedGuard(dirty: boolean, message: string) {
  const id = useId();
  useEffect(() => {
    leaveMessage = message;
  }, [message]);
  useEffect(() => {
    if (!dirty) return;
    dirtyForms.add(id);
    sync();
    return () => {
      dirtyForms.delete(id);
      sync();
    };
  }, [dirty, id]);
}

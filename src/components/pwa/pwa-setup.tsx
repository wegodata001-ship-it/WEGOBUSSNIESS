"use client";

import { useEffect } from "react";
import { registerServiceWorker } from "@/lib/pwa/install";

/** Mounted once at the root: registers the service worker and starts listening for "can install". */
export function PwaSetup() {
  useEffect(() => {
    registerServiceWorker();
  }, []);
  return null;
}

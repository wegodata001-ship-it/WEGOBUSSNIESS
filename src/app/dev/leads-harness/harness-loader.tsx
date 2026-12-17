"use client";

import dynamic from "next/dynamic";

/** The harness builds its sample data from the current time: render it only in the browser. */
export const LeadsHarnessLoader = dynamic(
  () => import("@/app/dev/leads-harness/harness-client").then((m) => m.LeadsHarnessClient),
  { ssr: false },
);

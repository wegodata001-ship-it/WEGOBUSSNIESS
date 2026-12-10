"use client";

import { Suspense } from "react";
import { LeadsView } from "@/components/crm/leads-view";
import { Spinner } from "@/components/ui/spinner";

export default function LeadsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <LeadsView />
    </Suspense>
  );
}

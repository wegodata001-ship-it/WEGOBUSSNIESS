"use client";

import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { WorkHoursTabs } from "@/components/work-log/work-hours-tabs";

export default function WorkHoursPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <WorkHoursTabs />
    </Suspense>
  );
}

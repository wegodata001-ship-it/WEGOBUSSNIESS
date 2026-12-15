"use client";

import { Suspense } from "react";
import { AttendanceView } from "@/components/admin/attendance-view";
import { Spinner } from "@/components/ui/spinner";

export default function AttendancePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AttendanceView />
    </Suspense>
  );
}

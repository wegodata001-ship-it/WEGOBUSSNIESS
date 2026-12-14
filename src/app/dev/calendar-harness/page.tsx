import { notFound } from "next/navigation";
import { CalendarHarnessClient } from "@/app/dev/calendar-harness/harness-client";

export const dynamic = "force-dynamic";

/** Dev only: the week/day calendar with made-up events (no Firebase), for layout checks and screenshots. */
export default function CalendarHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <CalendarHarnessClient />;
}

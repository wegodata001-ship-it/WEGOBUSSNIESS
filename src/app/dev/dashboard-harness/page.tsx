import { notFound } from "next/navigation";
import { DashboardHarnessClient } from "@/app/dev/dashboard-harness/harness-client";

export const dynamic = "force-dynamic";

export default function DashboardHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <DashboardHarnessClient />;
}

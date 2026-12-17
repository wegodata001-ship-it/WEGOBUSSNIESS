import { notFound } from "next/navigation";
import { TasksSortHarnessClient } from "@/app/dev/tasks-sort-harness/harness-client";

export const dynamic = "force-dynamic";

export default function TasksSortHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <TasksSortHarnessClient />;
}

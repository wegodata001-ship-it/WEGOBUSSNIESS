import { notFound } from "next/navigation";
import { TaskTimeHarnessClient } from "@/app/dev/task-time-harness/harness-client";

export const dynamic = "force-dynamic";

export default function TaskTimeHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <TaskTimeHarnessClient />;
}

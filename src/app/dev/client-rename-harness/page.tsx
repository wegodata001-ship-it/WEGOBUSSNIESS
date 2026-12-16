import { notFound } from "next/navigation";
import { ClientRenameHarnessClient } from "@/app/dev/client-rename-harness/harness-client";

export const dynamic = "force-dynamic";

export default function ClientRenameHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <ClientRenameHarnessClient />;
}

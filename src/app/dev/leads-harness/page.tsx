import { notFound } from "next/navigation";
import { LeadsHarnessLoader } from "@/app/dev/leads-harness/harness-loader";

export const dynamic = "force-dynamic";

export default function LeadsHarnessPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_ASSIGNEE_HARNESS !== "1") {
    notFound();
  }
  return <LeadsHarnessLoader />;
}

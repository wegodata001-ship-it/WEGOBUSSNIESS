import assert from "node:assert/strict";
import type { ServerActor } from "@/lib/auth/server-actor";
import { clientRenamePreview, renameClientEverywhere } from "@/lib/work-catalog/server";

/**
 * The server refuses an employee before reading or writing anything (no Firestore is touched:
 * the permission check comes first, so this runs without credentials).
 */
const employee: ServerActor = {
  uid: "u-emp",
  businessId: "b-test",
  employeeId: "e1",
  role: "EMPLOYEE",
  permissions: ["tasks.view", "tasks.create", "tasks.edit"],
  isOwnerOrManager: false,
  isSuperAdmin: false,
};

async function main() {
  const data = { clientId: "c1", name: "שם חדש" };
  const rename = await renameClientEverywhere(employee, data);
  assert.deepEqual(rename, { ok: false, error: "FORBIDDEN", status: 403 });
  const preview = await clientRenamePreview(employee, data);
  assert.deepEqual(preview, { ok: false, error: "FORBIDDEN", status: 403 });
  console.log("CLIENT_RENAME_SERVER_TESTS_PASS");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import { NextResponse } from "next/server";
import { changeLeadLists, getLeadListsForActor } from "@/lib/crm/lead-actions-server";
import { failure, resolveLeadActor } from "@/lib/crm/route-helpers";
import { he } from "@/lib/i18n/he";
import type { MessageKey } from "@/lib/i18n/types";
import type { LeadListName } from "@/types/lead";

export const dynamic = "force-dynamic";

/** Hebrew name of a built-in value, so "+ new" cannot add a second copy of it. */
function builtinLabel(list: LeadListName, id: string) {
  const prefix = list === "actionTypes" ? "leadAction.type" : list === "industries" ? "leadList.industry" : "leadList.category";
  return he[`${prefix}.${id}` as MessageKey] ?? id;
}

export async function GET(request: Request) {
  const resolved = await resolveLeadActor(request, false);
  if (resolved.error) return resolved.error;
  const result = await getLeadListsForActor(resolved.actor);
  if (!result.ok) return failure(result);
  return NextResponse.json({ data: result.lists, canEdit: result.canEdit });
}

/** { op: add | rename | toggle | kind | delete, list, id?, label?, kind?, active? } */
export async function POST(request: Request) {
  const resolved = await resolveLeadActor(request, true);
  if (resolved.error) return resolved.error;
  const result = await changeLeadLists(resolved.actor, resolved.body, builtinLabel);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, id: result.id, data: result.lists });
}

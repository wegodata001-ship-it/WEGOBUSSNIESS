/**
 * "הפיכה ללקוח" — pure rules shared by the wizard and the server: duplicate clients, the
 * form as sent by the browser, and what the wizard pre-fills from the lead.
 */
import { CLIENT_TYPES, type ClientType } from "@/lib/clients/client-types";
import { normalizePhone } from "@/lib/crm/lead-rules";

export type ClientMatchReason = "PHONE" | "TAX_ID" | "NAME";

export type ClientLike = { id: string; name: string; phone?: string | null; taxId?: string | null; email?: string | null };

/** 972-5X… and 05X… are the same number. */
export function comparablePhone(value: string | null | undefined) {
  const phone = normalizePhone(value ?? "").replace(/^\+/, "");
  if (phone.startsWith("972")) return `0${phone.slice(3)}`;
  return phone;
}

export function comparableTaxId(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "").replace(/^0+/, "");
}

export function comparableName(value: string | null | undefined) {
  return (value ?? "").toLowerCase().replace(/["'׳״.,\-–]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Existing clients that look like the new one: same phone, same ח.פ / ת.ז, or the same name
 * (or one name containing the other, for names of 4+ letters). Strongest matches first.
 */
export function findSimilarClients<T extends ClientLike>(clients: T[], input: { name?: string; phone?: string; taxId?: string }) {
  const phone = comparablePhone(input.phone);
  const taxId = comparableTaxId(input.taxId);
  const name = comparableName(input.name);
  const matches: Array<{ client: T; reasons: ClientMatchReason[] }> = [];
  for (const client of clients) {
    const reasons: ClientMatchReason[] = [];
    if (phone.length >= 7 && comparablePhone(client.phone) === phone) reasons.push("PHONE");
    if (taxId.length >= 5 && comparableTaxId(client.taxId) === taxId) reasons.push("TAX_ID");
    const other = comparableName(client.name);
    if (name && other && (other === name || (Math.min(name.length, other.length) >= 4 && (other.includes(name) || name.includes(other))))) {
      reasons.push("NAME");
    }
    if (reasons.length) matches.push({ client, reasons });
  }
  const weight = (reasons: ClientMatchReason[]) => reasons.reduce((sum, reason) => sum + (reason === "NAME" ? 1 : 2), 0);
  return matches.sort((left, right) => weight(right.reasons) - weight(left.reasons));
}

export const OPEN_STEPS_MODES = ["close", "transfer"] as const;
export type OpenStepsMode = (typeof OPEN_STEPS_MODES)[number];

export type ConvertClientInput = {
  /** Link to an existing client instead of creating one. */
  existingId: string | null;
  name: string;
  phone: string;
  email: string;
  taxId: string;
  address: string;
  contactName: string;
  category: string;
  industry: string;
  notes: string;
  clientTypes: ClientType[];
};

export type ConvertQuoteInput =
  | { kind: "upload" }
  | { kind: "document"; id: string }
  | { kind: "businessDoc"; id: string };

export type ConvertProjectInput = {
  name: string;
  categoryId: string;
  managerEmployeeId: string | null;
  startDate: string | null;
  description: string;
};

export type ConvertTaskInput = {
  title: string;
  taskType: string;
  assigneeId: string | null;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  estimatedHours: number | null;
};

export type ConvertInput = {
  client: ConvertClientInput;
  /** Create the client even though similar clients exist (the user saw them). */
  ignoreDuplicates: boolean;
  quote: ConvertQuoteInput | null;
  project: ConvertProjectInput | null;
  tasks: ConvertTaskInput[];
  assignedEmployeeIds: string[];
  openSteps: OpenStepsMode;
};

export const MAX_CONVERT_TASKS = 20;

function text(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ").slice(0, max) : "";
}

function nullable(value: unknown, max = 200) {
  return text(value, max) || null;
}

function dateOnly(value: unknown) {
  const raw = text(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function timeOnly(value: unknown) {
  const raw = text(value, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : null;
}

function ids(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(item, 128)).filter(Boolean))].slice(0, 30);
}

export type ConvertInputError = "CLIENT_NAME_REQUIRED" | "PROJECT_NAME_REQUIRED" | "PROJECT_CATEGORY_REQUIRED" | "TASK_TITLE_REQUIRED" | "TASK_TIME";

/** The wizard's form as the server reads it. */
export function readConvertInput(raw: unknown): { ok: true; input: ConvertInput } | { ok: false; error: ConvertInputError } {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const clientRaw = data.client && typeof data.client === "object" ? (data.client as Record<string, unknown>) : {};
  const client: ConvertClientInput = {
    existingId: nullable(clientRaw.existingId, 128),
    name: text(clientRaw.name, 120),
    phone: text(clientRaw.phone, 40),
    email: text(clientRaw.email, 200),
    taxId: text(clientRaw.taxId, 40),
    address: text(clientRaw.address, 300),
    contactName: text(clientRaw.contactName, 120),
    category: text(clientRaw.category, 80),
    industry: text(clientRaw.industry, 80),
    notes: typeof clientRaw.notes === "string" ? clientRaw.notes.trim().slice(0, 4000) : "",
    clientTypes: Array.isArray(clientRaw.clientTypes)
      ? [...new Set(clientRaw.clientTypes.filter((item): item is ClientType => CLIENT_TYPES.includes(item as ClientType)))]
      : [],
  };
  if (!client.existingId && !client.name) return { ok: false, error: "CLIENT_NAME_REQUIRED" };

  let quote: ConvertQuoteInput | null = null;
  const quoteRaw = data.quote && typeof data.quote === "object" ? (data.quote as Record<string, unknown>) : null;
  if (quoteRaw?.kind === "upload") quote = { kind: "upload" };
  else if ((quoteRaw?.kind === "document" || quoteRaw?.kind === "businessDoc") && text(quoteRaw.id, 128)) {
    quote = { kind: quoteRaw.kind, id: text(quoteRaw.id, 128) };
  }

  let project: ConvertProjectInput | null = null;
  const projectRaw = data.project && typeof data.project === "object" ? (data.project as Record<string, unknown>) : null;
  if (projectRaw) {
    project = {
      name: text(projectRaw.name, 120),
      categoryId: text(projectRaw.categoryId, 128),
      managerEmployeeId: nullable(projectRaw.managerEmployeeId, 128),
      startDate: dateOnly(projectRaw.startDate),
      description: typeof projectRaw.description === "string" ? projectRaw.description.trim().slice(0, 4000) : "",
    };
    if (!project.name) return { ok: false, error: "PROJECT_NAME_REQUIRED" };
  }

  const tasks: ConvertTaskInput[] = [];
  for (const entry of Array.isArray(data.tasks) ? data.tasks.slice(0, MAX_CONVERT_TASKS) : []) {
    const row = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const title = text(row.title, 200);
    const startTime = timeOnly(row.startTime);
    const endTime = timeOnly(row.endTime);
    const hours = typeof row.estimatedHours === "number" ? row.estimatedHours : Number(row.estimatedHours);
    if (!title) {
      // A row left completely empty is ignored; a row with details needs a title.
      if (text(row.taskType) || text(row.assigneeId) || dateOnly(row.date) || startTime) return { ok: false, error: "TASK_TITLE_REQUIRED" };
      continue;
    }
    if (startTime && endTime && endTime <= startTime) return { ok: false, error: "TASK_TIME" };
    tasks.push({
      title,
      taskType: text(row.taskType, 80),
      assigneeId: nullable(row.assigneeId, 128),
      date: dateOnly(row.date),
      startTime,
      endTime,
      estimatedHours: Number.isFinite(hours) && hours > 0 ? Math.min(Math.round(hours * 100) / 100, 999) : null,
    });
  }

  return {
    ok: true,
    input: {
      client,
      ignoreDuplicates: data.ignoreDuplicates === true,
      quote,
      project,
      tasks,
      assignedEmployeeIds: ids(data.assignedEmployeeIds),
      openSteps: data.openSteps === "transfer" ? "transfer" : "close",
    },
  };
}

/** Fields of an existing client that the lead may fill in (only the empty ones). */
export function fillEmptyClientFields(existing: Record<string, unknown>, input: ConvertClientInput) {
  const patch: Record<string, unknown> = {};
  const empty = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim());
  const pairs: Array<[string, string]> = [
    ["phone", input.phone],
    ["email", input.email],
    ["taxId", input.taxId],
    ["address", input.address],
    ["contactName", input.contactName],
    ["category", input.category],
    ["industry", input.industry],
    ["notes", input.notes],
  ];
  for (const [key, value] of pairs) {
    if (value && empty(existing[key])) patch[key] = value;
  }
  return patch;
}

/** Assigned employees after linking: what the client had, plus the new ones. */
export function mergeAssigned(existing: unknown, added: string[]) {
  const current = Array.isArray(existing) ? existing.filter((item): item is string => typeof item === "string" && Boolean(item)) : [];
  return [...new Set([...current, ...added])];
}

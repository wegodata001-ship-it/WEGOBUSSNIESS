import type { ClientType } from "@/lib/clients/client-types";

export type BusinessClient = {
  id: string;
  businessId: string;
  name: string;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  address: string | null;
  /** "סוג לקוח" — one or more. */
  clientTypes?: ClientType[];
  /** Added by an employee (not a manager). */
  createdByEmployee?: boolean;
  /** "הפיכה ללקוח": the lead this client was made from. */
  leadId?: string | null;
  /** Employees who handle the client. */
  assignedEmployeeIds?: string[];
  contactName?: string | null;
  category?: string | null;
  industry?: string | null;
  notes?: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

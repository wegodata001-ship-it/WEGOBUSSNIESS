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
  createdAt: Date | null;
  updatedAt: Date | null;
};

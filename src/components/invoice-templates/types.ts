import type { Company, DocumentType, DocumentStatus, DocumentItemFormState } from "@/types";
import type { InvoiceLanguage } from "@/lib/invoice-translations";

export interface TemplateClientInfo {
  name?: string | null;
  company_name?: string | null;
  address?: string | null;
  nuit?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface TemplateProps {
  language?: InvoiceLanguage;
  company: Company | null;
  client: TemplateClientInfo | null;
  documentData: {
    type: DocumentType;
    status?: DocumentStatus;
    date: string;
    reference_invoice?: string;
    reference_date?: string;
    reason?: string;
    origin?: string;
    destination?: string;
    driver?: string;
    vehicle_plate?: string;
    observations?: string;
    number?: string;
    amount_paid?: number;
    referenced_invoice_total?: number;
    previous_paid_amount?: number;
    remaining_balance?: number;
  };
  items: DocumentItemFormState[];
  calculations: {
    subtotal: number;
    totalDiscount: number;
    totalIva: number;
    totalIspc: number;
    total: number;
  };
  hasIva?: boolean;
  ivaRate: number;
  hasIspc?: boolean;
  ispcRate?: number;
  id?: string;
}

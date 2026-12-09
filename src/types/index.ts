// ============================================================
// FatureAqui — TypeScript Type Definitions
// ============================================================

// Document Types
export type DocumentType = "VD" | "FT" | "RC" | "NC" | "ND" | "CT" | "GR";

export type DocumentStatus = "rascunho" | "emitido" | "parcial" | "pago" | "pendente" | "cancelado";

export type ItemType = "produto" | "servico";

export type DiscountType = "percentagem" | "valor";

export type PaymentMethod = "numerario" | "mpesa" | "emola" | "transferencia";

export type Currency = "MZN" | "USD" | "EUR" | "ZAR";

export type Language = "pt" | "en";

export type Theme = "light" | "dark";

// Document type labels
export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  VD: "Venda a Dinheiro",
  FT: "Fatura",
  RC: "Recibo",
  NC: "Nota de Crédito",
  ND: "Nota de Débito",
  CT: "Cotação",
  GR: "Guia de Remessa",
};

export const DOCUMENT_TYPE_PREFIXES: Record<DocumentType, string> = {
  VD: "VD",
  FT: "FT",
  RC: "RC",
  NC: "NC",
  ND: "ND",
  CT: "CT",
  GR: "GR",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  numerario: "Numerário",
  mpesa: "M-Pesa",
  emola: "e-Mola",
  transferencia: "Transferência Bancária",
};

export const CURRENCY_LABELS: Record<Currency, string> = {
  MZN: "MZN - Metical Moçambicano",
  USD: "USD - Dólar Americano",
  EUR: "EUR - Euro",
  ZAR: "ZAR - Rand Sul-Africano",
};

export const CURRENCY_SYMBOLS: Record<Currency, string> = {
  MZN: "MT",
  USD: "$",
  EUR: "€",
  ZAR: "R",
};

export type InvoiceTemplateId = "classic" | "corporate" | "modern" | "geometric" | "boutique";

export interface InvoiceTemplateInfo {
  id: InvoiceTemplateId;
  name: string;
  subtitle: string;
  badge?: string;
  isPro: boolean;
}

export const INVOICE_TEMPLATES: InvoiceTemplateInfo[] = [
  {
    id: "classic",
    name: "Onda Geométrica",
    subtitle: "Modelo Padrão — Elegante, fluido e universal",
    isPro: false,
  },
  {
    id: "corporate",
    name: "Corporativo Dourado",
    subtitle: "Estruturado com tabela em grelha e total destacado",
    badge: "PRO",
    isPro: true,
  },
  {
    id: "modern",
    name: "Moderno Executivo",
    subtitle: "Minimalista com cabeçalho contrastante e total due",
    badge: "PRO",
    isPro: true,
  },
  {
    id: "geometric",
    name: "Geométrico Angular",
    subtitle: "Faixas diagonais arrojadas e visual tecnológico",
    badge: "PRO",
    isPro: true,
  },
  {
    id: "boutique",
    name: "Boutique Editorial",
    subtitle: "Tipografia suíça limpa, traços finos e Obrigado",
    badge: "PRO",
    isPro: true,
  },
];

// Company
export interface Company {
  id: string;
  user_id: string;
  name: string;
  logo_url: string | null;
  nuit: string;
  address: string;
  city: string;
  province: string;
  country: string;
  phone: string;
  email: string;
  website: string | null;
  primary_color: string;
  secondary_color: string;
  signature_url: string | null;
  stamp_url: string | null;
  currency: Currency;
  invoice_template?: InvoiceTemplateId;
  bank_name?: string | null;
  bank_account?: string | null;
  bank_iban?: string | null;
  bank_holder?: string | null;
  mpesa_number?: string | null;
  emola_number?: string | null;
  stamp_style?: "style1" | "style2" | "style3" | "style4" | "style5";
  use_digital_stamp?: boolean;
  created_at: string;
  updated_at: string;
}

// Document Item
export interface DocumentItem {
  id: string;
  document_id?: string;
  type: ItemType;
  description: string;
  unit?: string;
  quantity: number;
  unit_price: number;
  iva_rate: number;
  discount_type: DiscountType;
  discount_value: number;
  line_total: number;
  order_index: number;
}

// Document
export interface Document {
  id: string;
  company_id: string;
  type: DocumentType;
  number: string;
  sequence: number;
  year: number;
  status: DocumentStatus;
  date: string;
  time: string;
  // Client
  client_name: string;
  client_company: string | null;
  client_nuit: string;
  client_phone: string;
  client_email: string;
  client_address: string;
  // Totals
  subtotal: number;
  total_discount: number;
  total_iva: number;
  total_ispc?: number;
  total: number;
  has_iva?: boolean;
  has_ispc?: boolean;
  iva_rate?: number;
  ispc_rate?: number;
  // Common
  observations: string | null;
  payment_terms: string | null;
  payment_method: PaymentMethod | null;
  // VD specific
  amount_received: number | null;
  change: number | null;
  // FT specific
  due_date: string | null;
  payment_deadline: string | null;
  expected_payment: string | null;
  // RC specific
  invoice_number: string | null;
  invoice_date: string | null;
  amount_paid: number | null;
  payment_date: string | null;
  // NC/ND specific
  reference_invoice: string | null;
  reference_date: string | null;
  reason: string | null;
  adjustment_value: number | null;
  // CT specific
  validity: string | null;
  delivery_deadline: string | null;
  commercial_terms: string | null;
  // GR specific
  origin: string | null;
  destination: string | null;
  driver: string | null;
  vehicle_plate: string | null;
  expected_delivery: string | null;
  // Meta
  created_at: string;
  updated_at: string;
  // Relations
  items?: DocumentItem[];
}

// Document Counter
export interface DocumentCounter {
  id: string;
  company_id: string;
  doc_type: DocumentType;
  year: number;
  last_sequence: number;
}

// Form state for creating/editing a document
export interface DocumentFormState {
  type: DocumentType;
  client_name: string;
  client_company: string;
  client_nuit: string;
  client_phone: string;
  client_email: string;
  client_address: string;
  items: DocumentItemFormState[];
  observations: string;
  payment_terms: string;
  payment_method: PaymentMethod | "";
  // VD
  amount_received: string;
  // FT
  due_date: string;
  payment_deadline: string;
  expected_payment: string;
  // RC
  invoice_number: string;
  invoice_date: string;
  amount_paid: string;
  payment_date: string;
  // NC/ND
  reference_invoice: string;
  reference_date: string;
  reason: string;
  adjustment_value: string;
  // CT
  validity: string;
  delivery_deadline: string;
  commercial_terms: string;
  // GR
  origin: string;
  destination: string;
  driver: string;
  vehicle_plate: string;
  expected_delivery: string;
}

export interface DocumentItemFormState {
  id: string;
  type: ItemType;
  variant_id?: string;
  description: string;
  unit?: string;
  quantity: string;
  unit_price: string;
  discount_type: DiscountType;
  discount_value: string;
}

// Dashboard stats
export interface DashboardStats {
  total_documents: number;
  documents_by_type: Record<DocumentType, number>;
  pending_invoices: number;
  monthly_total: number;
  recent_documents: Document[];
  monthly_data: { month: string; total: number }[];
}

// Contracts (AI Legal Module)
export type ContractType =
  | "trabalho_prazo_certo"
  | "trabalho_indeterminado"
  | "prestacao_servicos"
  | "fornecimento"
  | "arrendamento"
  | "nda"
  | "parceria"
  | "personalizado";

export type ContractStatus = "rascunho" | "finalizado";

export interface ContractChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

export interface Contract {
  id: string;
  company_id: string;
  title: string;
  contract_type: ContractType;
  status: ContractStatus;
  counterparty_name: string | null;
  counterparty_nuit: string | null;
  counterparty_email: string | null;
  counterparty_phone: string | null;
  counterparty_address: string | null;
  content_markdown: string;
  ai_messages: ContractChatMessage[];
  created_at: string;
  updated_at: string;
}

// Payment Schedules & Agenda (Receivables & Payables)
export type PaymentScheduleDirection = "receivable" | "payable";

export type PaymentScheduleCategory =
  "fatura" | "fornecedor" | "renda" | "salarios" | "impostos" | "servicos" | "geral";

export type PaymentScheduleMethod =
  "numerario" | "mpesa" | "emola" | "transferencia" | "cheque" | "outro";

export type PaymentScheduleStatus = "pending" | "paid" | "overdue" | "cancelled";

export type PaymentRecurrenceInterval = "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";

export interface PaymentSchedule {
  id: string;
  company_id: string;
  user_id: string;
  direction: PaymentScheduleDirection;
  counterparty_name: string;
  counterparty_phone: string | null;
  counterparty_email: string | null;
  client_id: string | null;
  supplier_id: string | null;
  document_id: string | null;
  receipt_document_id: string | null;
  title: string;
  category: PaymentScheduleCategory;
  amount: number;
  paid_amount: number;
  currency: string;
  due_date: string;
  paid_at: string | null;
  paid_date: string | null;
  installment_number: number;
  total_installments: number;
  installment_group_id: string | null;
  is_recurring: boolean;
  recurrence_interval: PaymentRecurrenceInterval | null;
  recurrence_day: number | null;
  payment_method: PaymentScheduleMethod;
  payment_account_details: string | null;
  notes: string | null;
  status: PaymentScheduleStatus;
  remind_days_before: number[];
  remind_on_overdue: boolean;
  last_reminded_offset: number | null;
  last_reminded_on: string | null;
  created_at: string;
  updated_at: string;
}

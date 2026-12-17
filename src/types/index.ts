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
  trial_days_override?: number | null;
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
  referenced_invoice_total?: number | null;
  previous_paid_amount?: number | null;
  remaining_balance?: number | null;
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

export interface ContractParty {
  id: string;
  role: string;
  name: string;
  nuit: string;
  email: string;
  phone: string;
  address: string;
  representativeName: string;
  representativeRole: string;
  clientId?: string | null;
}

export interface ContractStructuredData {
  // 1. Partes adicionais e representantes
  firstPartyRepresentative?: string;
  firstPartyRepresentativeRole?: string;
  additionalParties?: ContractParty[];
  // 2. Dados gerais
  city?: string;
  documentDate?: string;
  // 3. Objecto
  objectSummary?: string;
  deliverables?: string[];
  // 4. Valores e pagamentos
  totalValue?: string;
  currency?: string;
  paymentFrequency?: string;
  paymentTerms?: string;
  taxNotes?: string;
  // 5. Prazos e vigência
  startDate?: string;
  endDate?: string;
  durationText?: string;
  renewalTerms?: string;
  noticePeriodDays?: string;
  // 6. Obrigações
  firstPartyObligations?: string;
  secondPartyObligations?: string;
  // 7. Cláusulas adicionais
  confidentialityNotes?: string;
  penaltyNotes?: string;
  jurisdictionCity?: string;
  extraClausesNotes?: string;
  // 8. Assinaturas
  includeSignatureStamp?: boolean;
  witnesses?: string[];
}

export interface ContractStylingConfig {
  fontFamily: string;
  fontSizePt: number;
  lineHeight: number;
  marginCm: number;
  accentColor: string;
  textColor: string;
  bgColor: string;
  showHeader: boolean;
  showFooter: boolean;
  showPageNumbers: boolean;
  customHeaderText?: string;
  customFooterText?: string;
}

export interface ContractVersion {
  id: string;
  contract_id: string;
  company_id: string;
  version_number: number;
  label: string | null;
  title: string;
  content_markdown: string;
  content_html: string | null;
  structured_data: ContractStructuredData | null;
  styling_config: ContractStylingConfig | null;
  word_count: number;
  created_at: string;
}

export interface ContractCustomTemplate {
  id: string;
  company_id: string;
  name: string;
  contract_type: ContractType;
  description: string | null;
  content_markdown: string;
  content_html: string | null;
  styling_config: ContractStylingConfig | null;
  created_at: string;
  updated_at: string;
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
  content_html?: string | null;
  structured_data?: ContractStructuredData | null;
  styling_config?: ContractStylingConfig | null;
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

// Human Resources (RH), Restricted HR Profile & Bidirectional Sheets Sync
export type HrEmployeeStatus = "Ativo" | "Suspenso" | "Desligado";
export type HrLeaveType =
  | "ferias"
  | "doenca"
  | "maternidade"
  | "paternidade"
  | "justificada"
  | "injustificada"
  | "dispensa";
export type HrLeaveStatus = "pendente" | "aprovado" | "rejeitado";
export type HrPayrollStatus = "rascunho" | "processado" | "pago";

export interface HrProfile {
  id: string;
  company_id: string;
  hr_user_id: string | null;
  hr_name: string;
  hr_email: string;
  hr_phone: string | null;
  hr_department_title: string;
  strict_hr_only: boolean;
  restrict_salary_to_hr: boolean;
  share_tax_maps_with_finance?: boolean;
  has_pin?: boolean;
  pin_hash?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinanceProfile {
  id: string;
  company_id: string;
  finance_user_id: string | null;
  finance_name: string;
  finance_email: string;
  finance_phone: string | null;
  strict_finance_only: boolean;
  has_pin?: boolean;
  pin_hash?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type FinanceExpenseCategory =
  | "compras_mercadoria"
  | "servicos_terceiros"
  | "renda"
  | "agua_energia"
  | "telecomunicacoes"
  | "combustivel"
  | "impostos_taxas"
  | "manutencao"
  | "outros";

export interface FinanceExpense {
  id: string;
  company_id: string;
  user_id?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_nuit?: string | null;
  invoice_number?: string | null;
  expense_date: string;
  category: FinanceExpenseCategory;
  description: string;
  subtotal_amount: number;
  has_iva: boolean;
  iva_rate: number;
  iva_amount: number;
  has_retencao: boolean;
  retencao_rate: number;
  retencao_amount: number;
  total_amount: number;
  payment_method: string;
  status: "pago" | "pendente";
  notes?: string | null;
  created_at: string;
}

export interface PayrollFiscalSummary {
  has_run: boolean;
  nominative_shared: boolean;
  employee_count: number;
  total_gross: number;
  total_inss_employee: number;
  total_inss_employer: number;
  total_irps: number;
  total_net: number;
  status: string | null;
  items: Array<{
    employee_code: string;
    employee_name: string;
    nuit: string | null;
    inss_number: string | null;
    gross_salary: number;
    inss_employee: number;
    inss_employer: number;
    irps_amount: number;
    net_salary: number;
  }>;
}

export interface HrEmployee {
  id: string;
  company_id: string;
  employee_code: string;
  full_name: string;
  preferred_name: string | null;
  birth_date: string | null;
  gender: string | null;
  nationality: string | null;
  marital_status: string | null;
  document_number: string | null;
  document_expiry: string | null;
  nuit: string | null;
  inss_number: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  province: string | null;
  city: string | null;
  address: string | null;
  job_title: string | null;
  department: string | null;
  direct_manager: string | null;
  hire_date: string | null;
  contract_type: string | null;
  work_location: string | null;
  work_schedule: string | null;
  status: HrEmployeeStatus;
  contract_end_date: string | null;
  probation_end_date: string | null;
  termination_date: string | null;
  notes: string | null;
  custom_fields?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface HrEmergencyContact {
  id: string;
  company_id: string;
  employee_id: string;
  contact_name: string;
  relationship: string | null;
  phone: string | null;
}

export interface HrEducationRecord {
  id: string;
  company_id: string;
  employee_id: string;
  academic_level: string | null;
  institution: string | null;
  course_area: string | null;
  certificates: string | null;
  languages: string | null;
  previous_experience: string | null;
}

export interface HrEmployeeDocument {
  id: string;
  company_id: string;
  employee_id: string;
  has_bi: boolean;
  has_nuit: boolean;
  has_cv: boolean;
  has_certificates: boolean;
  has_photo: boolean;
  has_signed_contract: boolean;
  has_nda: boolean;
  has_consent: boolean;
  folder_url: string | null;
  last_verified_at: string | null;
}

export interface HrEmployeePayment {
  id: string;
  company_id: string;
  employee_id: string;
  payment_method: string | null;
  bank_or_operator: string | null;
  account_number: string | null;
  base_salary: number;
  allowances: number;
  inss_employee_pct: number;
  inss_employer_pct: number;
  irps_monthly: number;
  currency: string;
}

export interface HrDependent {
  id: string;
  company_id: string;
  employee_id: string;
  dependent_name: string;
  relationship: string | null;
  birth_date: string | null;
}

export interface HrChangeHistory {
  id: string;
  company_id: string;
  employee_id: string;
  change_date: string;
  change_type: string;
  previous_value: string | null;
  new_value: string | null;
  recorded_by: string | null;
}

export interface HrLeave {
  id: string;
  company_id: string;
  employee_id: string;
  leave_type: HrLeaveType;
  start_date: string;
  end_date: string;
  days_count: number;
  status: HrLeaveStatus;
  reason: string | null;
  approved_by: string | null;
  created_at: string;
}

export interface HrPayrollRun {
  id: string;
  company_id: string;
  period_month: number;
  period_year: number;
  title: string;
  status: HrPayrollStatus;
  total_gross: number;
  total_inss_employee: number;
  total_inss_employer: number;
  total_irps: number;
  total_net: number;
  payment_schedule_id: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface HrPayrollItem {
  id: string;
  payroll_run_id: string;
  company_id: string;
  employee_id: string;
  employee_code: string;
  employee_name: string;
  base_salary: number;
  allowances: number;
  overtime_bonus: number;
  deductions: number;
  gross_salary: number;
  inss_employee: number;
  inss_employer: number;
  irps_amount: number;
  net_salary: number;
  payment_method: string | null;
  account_number: string | null;
  is_paid: boolean;
}

export interface HrSheetConnection {
  id: string;
  company_id: string;
  spreadsheet_url: string | null;
  spreadsheet_id: string | null;
  apps_script_webhook_url: string | null;
  sync_secret: string;
  sync_mode: "apps_script_2way" | "csv_readonly";
  auto_sync_enabled: boolean;
  last_synced_at: string | null;
  last_sync_direction: string | null;
  last_sync_status: string | null;
  last_error: string | null;
}

export interface HrSheetSyncLog {
  id: string;
  company_id: string;
  direction: "sheets_to_app" | "app_to_sheets" | "excel_import";
  status: "success" | "partial" | "error";
  rows_affected: number;
  summary: string | null;
  error_message: string | null;
  created_at: string;
}

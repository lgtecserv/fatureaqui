import { createContext, useContext } from "react";
import type {
  Company,
  Document,
  FinanceExpense,
  FinanceProfile,
  PaymentSchedule,
  PayrollFiscalSummary,
} from "@/types";
import type {
  FiscalReportKind,
  MozFiscalDeadline,
  MozFiscalSummary,
} from "@/lib/finance-fiscal";

export interface FinanceSupplierOption {
  id: string;
  name: string;
  nuit?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface FinanceWorkspaceContextValue {
  company: Company;
  financeProfile: FinanceProfile | null;
  userId: string;
  isOwner: boolean;
  isFinanceAccount: boolean;
  periodMonth: number;
  setPeriodMonth: (month: number) => void;
  periodYear: number;
  setPeriodYear: (year: number) => void;
  loadingFinance: boolean;
  loadingPayrollSummary: boolean;
  documents: Document[];
  expenses: FinanceExpense[];
  paymentSchedules: PaymentSchedule[];
  suppliers: FinanceSupplierOption[];
  payrollSummary: PayrollFiscalSummary | null;
  fiscalSummary: MozFiscalSummary;
  deadlines: MozFiscalDeadline[];
  exportingPdf: boolean;
  exportingExcel: boolean;
  openNewExpenseModal: () => void;
  openEditExpenseModal: (exp: FinanceExpense) => void;
  handleDeleteExpense: (exp: FinanceExpense) => Promise<void>;
  handleToggleExpenseStatus: (exp: FinanceExpense) => Promise<void>;
  handleExportStatePdf: (kind?: FiscalReportKind) => Promise<void>;
  handleExportStateExcel: () => Promise<void>;
  refetchFinance: () => void;
  refetchCtx: () => void;
}

export const FinanceWorkspaceContext = createContext<FinanceWorkspaceContextValue | null>(null);

export function useFinanceWorkspace(): FinanceWorkspaceContextValue {
  const ctx = useContext(FinanceWorkspaceContext);
  if (!ctx) {
    throw new Error("useFinanceWorkspace must be used inside /painel/financas layout");
  }
  return ctx;
}

import { createContext, useContext } from "react";
import type {
  Company,
  HrChangeHistory,
  HrDependent,
  HrEducationRecord,
  HrEmergencyContact,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
  HrLeave,
  HrPayrollItem,
  HrPayrollRun,
  HrProfile,
  HrSheetConnection,
  HrSheetSyncLog,
} from "@/types";
import type { HrComplianceAlert } from "@/lib/hr-analytics";

export interface HrWorkspaceContextValue {
  company: Company;
  hrProfile: HrProfile | null;
  userId: string;
  isOwner: boolean;
  isHrAccount: boolean;
  canViewSalaries: boolean;
  loadingHr: boolean;
  employees: HrEmployee[];
  emergencyByEmp: Record<string, HrEmergencyContact>;
  educationByEmp: Record<string, HrEducationRecord>;
  documentsByEmp: Record<string, HrEmployeeDocument>;
  paymentsByEmp: Record<string, HrEmployeePayment>;
  dependents: HrDependent[];
  history: HrChangeHistory[];
  leaves: HrLeave[];
  payrollRuns: HrPayrollRun[];
  payrollItems: HrPayrollItem[];
  connection: HrSheetConnection | null;
  syncLogs: HrSheetSyncLog[];
  departments: string[];
  exportingExcel: boolean;
  analytics: {
    active: number;
    suspended: number;
    dismissed: number;
    monthlyPayroll: number;
    docReadinessPct: number;
    allAlerts: HrComplianceAlert[];
    deptChartData: Array<{ name: string; Colaboradores: number }>;
    contractChartData: Array<{ name: string; value: number }>;
  };
  openNewEmployeeDrawer: () => void;
  openEmployeeDrawer: (emp: HrEmployee) => void;
  openImportModal: () => void;
  handleExportExcel: () => Promise<void>;
  handleDeleteEmployee: (emp: HrEmployee) => Promise<void>;
  refetchHr: () => void;
  refetchCtx: () => void;
}

export const HrWorkspaceContext = createContext<HrWorkspaceContextValue | null>(null);

export function useHrWorkspace(): HrWorkspaceContextValue {
  const ctx = useContext(HrWorkspaceContext);
  if (!ctx) {
    throw new Error("useHrWorkspace must be used inside /painel/rh layout");
  }
  return ctx;
}

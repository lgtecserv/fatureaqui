import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Crown,
  FileSpreadsheet,
  Loader2,
  Lock,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Topbar } from "@/components/topbar";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useProPlan } from "@/hooks/use-pro-plan";
import { formatMzn } from "@/lib/plans";
import {
  computeEmployeeAlertSummary,
  countMissingEmployeeDocuments,
  type HrComplianceAlert,
} from "@/lib/hr-analytics";
import { exportHrWorkbookToExcel } from "@/lib/hr-excel";
import { pushCompanyHrToGoogleSheets } from "@/lib/hr-sheets-sync";
import { HrProfileSetupAndLockCard } from "@/components/hr/hr-profile-gate";
import { HrExcelImportModal } from "@/components/hr/hr-excel-import-modal";
import { HrEmployeeDrawer } from "@/components/hr/hr-employee-drawer";
import {
  HrWorkspaceContext,
  type HrWorkspaceContextValue,
} from "@/hooks/use-hr-workspace";
import type {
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
  HrSheetConnection,
  HrSheetSyncLog,
} from "@/types";

export const Route = createFileRoute("/painel/rh")({
  component: RecursosHumanosLayout,
});

function RecursosHumanosLayout() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: painelCtx, isLoading: loadingCtx, refetch: refetchCtx } = usePainelContext();
  const { hasBusinessAccess, businessPrice, isLoading: loadingPlan } = useProPlan();

  const company = painelCtx?.company || null;
  const hrProfile = painelCtx?.hr_profile || null;
  const isOwner = painelCtx?.role === "owner";
  const isHrAccount = painelCtx?.role === "hr_manager";

  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<HrEmployee | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Strict A1 privacy lock: once isolated strict HR exists, owner cannot view HR data even if paused
  const isBlockedByStrictIsolation =
    isOwner &&
    !isHrAccount &&
    Boolean(hrProfile?.strict_hr_only && (hrProfile?.is_active || hrProfile?.hr_user_id));

  const needsPinUnlock = Boolean((hrProfile?.has_pin || hrProfile?.pin_hash) && !pinUnlocked);
  const canViewHrData = Boolean(
    company?.id && hasBusinessAccess && !isBlockedByStrictIsolation && !needsPinUnlock,
  );
  const canViewSalaries = Boolean(
    canViewHrData &&
      (isHrAccount ||
        !hrProfile?.is_active ||
        (!hrProfile.strict_hr_only && !hrProfile.restrict_salary_to_hr)),
  );

  const { data: hrBundle, isLoading: loadingHr, refetch: refetchHr } = useQuery({
    queryKey: ["hr-bundle", company?.id, canViewHrData, canViewSalaries],
    enabled: canViewHrData,
    queryFn: async () => {
      if (!company?.id) return null;
      const [
        empRes,
        emgRes,
        eduRes,
        docRes,
        payRes,
        depRes,
        histRes,
        leavesRes,
        runsRes,
        itemsRes,
        connRes,
        logsRes,
      ] = await Promise.all([
        supabase.from("hr_employees").select("*").eq("company_id", company.id).order("employee_code"),
        supabase.from("hr_emergency_contacts").select("*").eq("company_id", company.id),
        supabase.from("hr_education_records").select("*").eq("company_id", company.id),
        supabase.from("hr_employee_documents").select("*").eq("company_id", company.id),
        canViewSalaries
          ? supabase.from("hr_employee_payments").select("*").eq("company_id", company.id)
          : Promise.resolve({ data: [], error: null }),
        supabase.from("hr_dependents").select("*").eq("company_id", company.id),
        supabase
          .from("hr_change_history")
          .select("*")
          .eq("company_id", company.id)
          .order("change_date", { ascending: false })
          .limit(200),
        supabase
          .from("hr_leaves")
          .select("*")
          .eq("company_id", company.id)
          .order("start_date", { ascending: false }),
        canViewSalaries
          ? supabase
              .from("hr_payroll_runs")
              .select("*")
              .eq("company_id", company.id)
              .order("period_year", { ascending: false })
              .order("period_month", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        canViewSalaries
          ? supabase.from("hr_payroll_items").select("*").eq("company_id", company.id)
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from("hr_sheet_connections")
          .select("*")
          .eq("company_id", company.id)
          .maybeSingle(),
        supabase
          .from("hr_sheet_sync_logs")
          .select("*")
          .eq("company_id", company.id)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      return {
        employees: (empRes.data || []) as HrEmployee[],
        emergency: (emgRes.data || []) as HrEmergencyContact[],
        education: (eduRes.data || []) as HrEducationRecord[],
        documents: (docRes.data || []) as HrEmployeeDocument[],
        payments: (payRes.data || []) as HrEmployeePayment[],
        dependents: (depRes.data || []) as HrDependent[],
        history: (histRes.data || []) as HrChangeHistory[],
        leaves: (leavesRes.data || []) as HrLeave[],
        payrollRuns: (runsRes.data || []) as HrPayrollRun[],
        payrollItems: (itemsRes.data || []) as HrPayrollItem[],
        connection: (connRes.data as HrSheetConnection | null) || null,
        syncLogs: (logsRes.data || []) as HrSheetSyncLog[],
      };
    },
  });

  // Realtime sync whenever Google Sheets pushes edits directly to DB
  useEffect(() => {
    if (!company?.id || !canViewHrData) return;
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = supabase
      .channel(`hr-live-${company.id}-${suffix}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "hr_employees", filter: `company_id=eq.${company.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["hr-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "hr_sheet_connections", filter: `company_id=eq.${company.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["hr-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "hr_employee_payments", filter: `company_id=eq.${company.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["hr-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "hr_employee_documents", filter: `company_id=eq.${company.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["hr-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "hr_sheet_sync_logs", filter: `company_id=eq.${company.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["hr-bundle", company.id] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [company?.id, canViewHrData, queryClient]);

  const employees = useMemo(() => hrBundle?.employees || [], [hrBundle?.employees]);

  const emergencyByEmp = useMemo(() => {
    const m: Record<string, HrEmergencyContact> = {};
    for (const r of hrBundle?.emergency || []) m[r.employee_id] = r;
    return m;
  }, [hrBundle?.emergency]);

  const educationByEmp = useMemo(() => {
    const m: Record<string, HrEducationRecord> = {};
    for (const r of hrBundle?.education || []) m[r.employee_id] = r;
    return m;
  }, [hrBundle?.education]);

  const documentsByEmp = useMemo(() => {
    const m: Record<string, HrEmployeeDocument> = {};
    for (const r of hrBundle?.documents || []) m[r.employee_id] = r;
    return m;
  }, [hrBundle?.documents]);

  const paymentsByEmp = useMemo(() => {
    const m: Record<string, HrEmployeePayment> = {};
    for (const r of hrBundle?.payments || []) m[r.employee_id] = r;
    return m;
  }, [hrBundle?.payments]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.department?.trim()) set.add(e.department.trim());
    }
    return Array.from(set).sort();
  }, [employees]);

  const analytics = useMemo(() => {
    let active = 0;
    let suspended = 0;
    let dismissed = 0;
    let monthlyPayroll = 0;
    let docsCompleteCount = 0;
    const allAlerts: HrComplianceAlert[] = [];
    const deptCounts: Record<string, number> = {};
    const contractCounts: Record<string, number> = {};

    for (const e of employees) {
      if (e.status === "Ativo") active++;
      else if (e.status === "Suspenso") suspended++;
      else dismissed++;

      const doc = documentsByEmp[e.id];
      if (countMissingEmployeeDocuments(doc) === 0) docsCompleteCount++;

      const alertSummary = computeEmployeeAlertSummary(e, doc);
      allAlerts.push(...alertSummary.alerts);

      if (e.status === "Ativo") {
        const dept = e.department?.trim() || "Geral";
        deptCounts[dept] = (deptCounts[dept] || 0) + 1;
        const ctype = e.contract_type?.trim() || "Outro";
        contractCounts[ctype] = (contractCounts[ctype] || 0) + 1;

        if (canViewSalaries) {
          const pay = paymentsByEmp[e.id];
          if (pay) {
            monthlyPayroll += Number(pay.base_salary || 0) + Number(pay.allowances || 0);
          }
        }
      }
    }

    const deptChartData = Object.entries(deptCounts).map(([name, count]) => ({
      name,
      Colaboradores: count,
    }));
    const contractChartData = Object.entries(contractCounts).map(([name, value]) => ({
      name,
      value,
    }));

    const docReadinessPct =
      employees.length > 0 ? Math.round((docsCompleteCount / employees.length) * 100) : 100;

    return {
      active,
      suspended,
      dismissed,
      monthlyPayroll,
      docReadinessPct,
      allAlerts,
      deptChartData,
      contractChartData,
    };
  }, [employees, documentsByEmp, paymentsByEmp, canViewSalaries]);

  const nextSuggestedCode = useMemo(() => {
    const prefix =
      (company?.name || "RH")
        .replace(/[^a-zA-Z]/g, "")
        .slice(0, 2)
        .toUpperCase() || "RH";
    return `${prefix}-${String(employees.length + 1).padStart(3, "0")}`;
  }, [company?.name, employees.length]);

  const handleExportExcel = async () => {
    if (!company) return;
    setExportingExcel(true);
    try {
      await exportHrWorkbookToExcel({
        companyName: company.name,
        employees,
        emergencyByEmp,
        educationByEmp,
        documentsByEmp,
        paymentsByEmp,
        dependents: hrBundle?.dependents || [],
        history: hrBundle?.history || [],
        includePaymentsSheet: canViewSalaries,
      });
      toast.success("Base de Dados de RH exportada em Excel (9 abas)!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao exportar Excel.");
    } finally {
      setExportingExcel(false);
    }
  };

  const handleDeleteEmployee = async (emp: HrEmployee) => {
    if (!window.confirm(`Remover colaborador "${emp.full_name}" (${emp.employee_code})?`)) return;
    const { error } = await supabase.from("hr_employees").delete().eq("id", emp.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (company?.id) {
      void pushCompanyHrToGoogleSheets({
        companyId: company.id,
        canViewSalaries,
        silent: true,
      });
    }
    toast.success("Colaborador removido.");
    refetchHr();
  };

  if (loadingCtx || loadingPlan) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!hasBusinessAccess) {
    return (
      <div className="min-h-screen bg-background pb-16">
        <Topbar
          title="Recursos Humanos"
          subtitle="Módulo exclusivo do Plano Business"
          hideSearch
        />
        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
          <div className="rounded-3xl border border-amber-300/60 bg-card p-8 sm:p-10 shadow-soft text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              {isHrAccount ? <Lock className="h-8 w-8" /> : <Crown className="h-8 w-8" />}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 mb-4">
              <Sparkles className="h-3.5 w-3.5" />
              Exclusivo Plano Business · {formatMzn(businessPrice)}/mês
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-foreground">
              Gestão Completa de Recursos Humanos & Folha Salarial
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground leading-relaxed">
              {isHrAccount
                ? "O acesso ao departamento de Recursos Humanos requer que a conta principal da empresa ative ou renove o Plano Business."
                : "O departamento de RH (cadastro completo de colaboradores, folha salarial com IRPS/INSS, férias e faltas, importação Excel, sincronização bidirecional com Google Sheets e perfil exclusivo de RH com PIN) faz parte exclusivamente do Plano Business."}
            </p>

            <div className="mt-8 grid gap-4 text-left sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Users className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Painel Visual & Sigilo RH</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Perfil dedicado para RH com acesso restrito, PIN de segurança e alertas de contratos/BI.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <FileSpreadsheet className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Excel & Google Sheets 2 Vias</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Importe folhas Excel existentes ou sincronize em tempo real com Google Sheets.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Wallet className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Folha Salarial & Férias</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Processamento salarial com cálculo automático, faltas e integração com agenda de pagamentos.
                </p>
              </div>
            </div>

            {!isHrAccount && (
              <div className="mt-8 flex justify-center">
                <Link
                  to="/painel/assinatura"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-8 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 transition"
                >
                  <Crown className="h-4 w-4" />
                  Ativar Plano Business Agora
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (company && (isBlockedByStrictIsolation || needsPinUnlock)) {
    return (
      <>
        <Topbar
          title="Recursos Humanos"
          subtitle="Acesso confidencial e proteção de dados de colaboradores"
          hideSearch
        />
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-6 pb-24">
          <HrProfileSetupAndLockCard
            company={company}
            hrProfile={hrProfile}
            isOwner={isOwner}
            isHrAccount={isHrAccount}
            pinUnlocked={pinUnlocked}
            onPinUnlocked={() => setPinUnlocked(true)}
            onProfileChanged={() => {
              refetchCtx();
              refetchHr();
            }}
          />
        </div>
      </>
    );
  }

  if (!company) return null;

  const ctxValue: HrWorkspaceContextValue = {
    company,
    hrProfile,
    userId: user?.id || "",
    isOwner,
    isHrAccount,
    canViewSalaries,
    loadingHr,
    employees,
    emergencyByEmp,
    educationByEmp,
    documentsByEmp,
    paymentsByEmp,
    dependents: hrBundle?.dependents || [],
    history: hrBundle?.history || [],
    leaves: hrBundle?.leaves || [],
    payrollRuns: hrBundle?.payrollRuns || [],
    payrollItems: hrBundle?.payrollItems || [],
    connection: hrBundle?.connection || null,
    syncLogs: hrBundle?.syncLogs || [],
    departments,
    exportingExcel,
    analytics,
    openNewEmployeeDrawer: () => {
      setSelectedEmployee(null);
      setDrawerOpen(true);
    },
    openEmployeeDrawer: (emp: HrEmployee) => {
      setSelectedEmployee(emp);
      setDrawerOpen(true);
    },
    openImportModal: () => setIsImportOpen(true),
    handleExportExcel,
    handleDeleteEmployee,
    refetchHr: () => {
      void refetchHr();
    },
    refetchCtx: () => {
      void refetchCtx();
    },
  };

  return (
    <HrWorkspaceContext.Provider value={ctxValue}>
      <Outlet />

      <HrExcelImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        companyId={company.id}
        canImportSalaries={canViewSalaries}
        onImported={() => refetchHr()}
      />

      <HrEmployeeDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        companyId={company.id}
        nextSuggestedCode={nextSuggestedCode}
        employee={selectedEmployee}
        emergency={selectedEmployee ? emergencyByEmp[selectedEmployee.id] || null : null}
        education={selectedEmployee ? educationByEmp[selectedEmployee.id] || null : null}
        docRecord={selectedEmployee ? documentsByEmp[selectedEmployee.id] || null : null}
        payment={selectedEmployee ? paymentsByEmp[selectedEmployee.id] || null : null}
        dependents={
          selectedEmployee
            ? (hrBundle?.dependents || []).filter((d) => d.employee_id === selectedEmployee.id)
            : []
        }
        history={
          selectedEmployee
            ? (hrBundle?.history || []).filter((h) => h.employee_id === selectedEmployee.id)
            : []
        }
        canViewSalaries={canViewSalaries}
        recorderLabel={hrProfile?.hr_name || company.name || "RH"}
        onSaved={() => refetchHr()}
      />
    </HrWorkspaceContext.Provider>
  );
}

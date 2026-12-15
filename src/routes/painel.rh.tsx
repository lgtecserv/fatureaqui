import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownUp,
  BarChart3,
  Cake,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Crown,
  Download,
  FileSpreadsheet,
  FileWarning,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useProPlan } from "@/hooks/use-pro-plan";
import { formatMzn } from "@/lib/plans";
import {
  computeAgeFromIso,
  computeEmployeeAlertSummary,
  countMissingEmployeeDocuments,
  type HrComplianceAlert,
} from "@/lib/hr-analytics";
import { exportHrWorkbookToExcel } from "@/lib/hr-excel";
import { HrProfileSetupAndLockCard } from "@/components/hr/hr-profile-gate";
import { HrExcelImportModal } from "@/components/hr/hr-excel-import-modal";
import { HrSheetsSyncPanel } from "@/components/hr/hr-sheets-sync-panel";
import { HrEmployeeDrawer } from "@/components/hr/hr-employee-drawer";
import { HrPayrollPanel } from "@/components/hr/hr-payroll-panel";
import { HrLeavesPanel } from "@/components/hr/hr-leaves-panel";
import type {
  HrChangeHistory,
  HrDependent,
  HrEducationRecord,
  HrEmergencyContact,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
  HrEmployeeStatus,
  HrLeave,
  HrPayrollItem,
  HrPayrollRun,
  HrSheetConnection,
  HrSheetSyncLog,
} from "@/types";

export const Route = createFileRoute("/painel/rh")({
  component: RecursosHumanosPage,
});

type HrTab =
  | "overview"
  | "employees"
  | "documents"
  | "payroll"
  | "leaves"
  | "sheets"
  | "profile_access";

const PIE_COLORS = ["#02664D", "#0EA5E9", "#F59E0B", "#8B5CF6", "#EC4899", "#64748B"];

function RecursosHumanosPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: painelCtx, isLoading: loadingCtx, refetch: refetchCtx } = usePainelContext();
  const { hasBusinessAccess, businessPrice, isLoading: loadingPlan } = useProPlan();

  const company = painelCtx?.company || null;
  const hrProfile = painelCtx?.hr_profile || null;
  const isOwner = painelCtx?.role === "owner";
  const isHrAccount = painelCtx?.role === "hr_manager";

  const [activeTab, setActiveTab] = useState<HrTab>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | HrEmployeeStatus>("all");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [pinUnlocked, setPinUnlocked] = useState(false);

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<HrEmployee | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Determine strict access clearances on UI cleanly (backed by Postgres RLS!)
  const isBlockedByStrictIsolation =
    isOwner && !isHrAccount && Boolean(hrProfile?.is_active && hrProfile?.strict_hr_only);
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

  // Fetch HR datasets in parallel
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
    const channel = supabase
      .channel(`hr-live-${company.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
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

  const employees = hrBundle?.employees || [];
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

  // Visual Analytics & Compliance Alerts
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
      const missing = countMissingEmployeeDocuments(doc);
      if (missing === 0) docsCompleteCount++;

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

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (deptFilter !== "all" && (e.department || "").trim() !== deptFilter) return false;
      if (q) {
        const hay = [
          e.employee_code,
          e.full_name,
          e.job_title,
          e.department,
          e.nuit,
          e.phone,
          e.email,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, statusFilter, deptFilter, searchQuery]);

  const nextSuggestedCode = useMemo(() => {
    const prefix = (company?.name || "RH")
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
      supabase.functions
        .invoke("hr-sheets-sync", {
          body: { action: "push_to_sheets", company_id: company.id },
        })
        .catch(() => {});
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

  return (
    <>
      <Topbar
        title="Recursos Humanos"
        subtitle="Gestão de pessoas, Excel, Google Sheets e folha salarial"
        hideSearch
        actions={
          canViewHrData ? (
            <button
              type="button"
              onClick={() => {
                setSelectedEmployee(null);
                setDrawerOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 sm:px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Novo Colaborador</span>
            </button>
          ) : undefined
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {/* Strict Profile Lock OR PIN Gate OR Profile Prompt */}
        {company && (isBlockedByStrictIsolation || needsPinUnlock) && (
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
        )}

        {canViewHrData && company && (
          <>
            {/* Navigation Tabs + Excel Quick Actions */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-2.5 shadow-soft lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "overview", label: "Painel Visual & Alertas", icon: BarChart3 },
                    { id: "employees", label: `Colaboradores (${employees.length})`, icon: Users },
                    ...(canViewSalaries
                      ? [{ id: "payroll" as const, label: "Folha Salarial", icon: Wallet }]
                      : []),
                    { id: "leaves", label: "Férias & Faltas", icon: CalendarDays },
                    { id: "documents", label: "Docs & Conformidade", icon: ShieldCheck },
                    { id: "sheets", label: "Excel & Google Sheets", icon: ArrowDownUp },
                    ...(isOwner
                      ? [{ id: "profile_access" as const, label: "Perfil de RH (Acesso)", icon: UserCheck }]
                      : []),
                  ] as Array<{ id: HrTab; label: string; icon: typeof Users }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-bold transition ${
                      activeTab === t.id
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <t.icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 lg:border-t-0 lg:pt-0 lg:pl-2">
                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-bold text-foreground hover:border-primary/40 transition whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-primary" /> Importar Excel
                </button>
                <button
                  type="button"
                  disabled={exportingExcel}
                  onClick={handleExportExcel}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-bold text-foreground hover:border-primary/40 transition whitespace-nowrap"
                >
                  {exportingExcel ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-primary" />
                  )}
                  Exportar Excel
                </button>
              </div>
            </div>

            {loadingHr ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              </div>
            ) : (
              <>
                {activeTab === "overview" && (
                  <div className="space-y-5">
                    {!hrProfile && isOwner && (
                      <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <h4 className="text-sm font-bold text-foreground">
                            Deseja restringir o RH para uma conta exclusiva de Recursos Humanos?
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            Crie um perfil dedicado com e-mail, senha e PIN para que apenas o RH tenha acesso à gestão de pessoas e salários.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab("profile_access")}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Cadastrar Perfil RH
                        </button>
                      </div>
                    )}

                    {/* KPIs */}
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                      <div className="rounded-2xl border-2 border-primary/25 bg-primary-soft/20 p-4 shadow-soft">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase text-primary">Colaboradores Ativos</span>
                          <Users className="h-4 w-4 text-primary" />
                        </div>
                        <div className="mt-2 text-2xl font-black text-foreground">{analytics.active}</div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {analytics.suspended} suspenso(s) · {analytics.dismissed} desligado(s)
                        </p>
                      </div>

                      {canViewSalaries ? (
                        <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase text-muted-foreground">Massa Salarial Bruta</span>
                            <Wallet className="h-4 w-4 text-primary" />
                          </div>
                          <div className="mt-2 text-2xl font-extrabold text-foreground tabular">
                            {MT(analytics.monthlyPayroll)}
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">Base + subsídios mensais</p>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase text-muted-foreground">Salários</span>
                            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                          </div>
                          <div className="mt-2 text-base font-bold text-muted-foreground">Restrito ao RH</div>
                        </div>
                      )}

                      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase text-muted-foreground">Conformidade Docs</span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </div>
                        <div className="mt-2 text-2xl font-extrabold text-foreground">
                          {analytics.docReadinessPct}%
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">Pastas 100% completas</p>
                      </div>

                      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase text-muted-foreground">Alertas Ativos</span>
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                        </div>
                        <div className="mt-2 text-2xl font-extrabold text-foreground">
                          {analytics.allAlerts.length}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">BI, contratos e docs em falta</p>
                      </div>
                    </div>

                    {/* Interactive Charts + Compliance Radar */}
                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                      <div className="rounded-2xl border border-border bg-card p-5 shadow-soft lg:col-span-2">
                        <h3 className="text-sm font-bold text-foreground mb-4">
                          Equipa Ativa por Departamento
                        </h3>
                        {analytics.deptChartData.length === 0 ? (
                          <div className="flex h-56 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                            <FileSpreadsheet className="h-8 w-8 text-muted-foreground/40" />
                            Importe a sua folha Excel ou cadastre colaboradores para visualizar gráficos interativos.
                          </div>
                        ) : (
                          <div className="h-60 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={analytics.deptChartData}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                                <Tooltip />
                                <Bar dataKey="Colaboradores" fill="#02664D" radius={[8, 8, 0, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                      </div>

                      <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                        <h3 className="text-sm font-bold text-foreground mb-4">
                          Tipos de Contrato
                        </h3>
                        {analytics.contractChartData.length === 0 ? (
                          <p className="py-12 text-center text-xs text-muted-foreground">Sem dados</p>
                        ) : (
                          <div className="h-60 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={analytics.contractChartData}
                                  dataKey="value"
                                  nameKey="name"
                                  outerRadius={78}
                                  innerRadius={42}
                                  paddingAngle={3}
                                >
                                  {analytics.contractChartData.map((_, idx) => (
                                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                                  ))}
                                </Pie>
                                <Tooltip />
                              </PieChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Smart Alerts List */}
                    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
                      <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                        <FileWarning className="h-4 w-4 text-amber-600" />
                        Radar Automático de Vencimentos & Pendências ({analytics.allAlerts.length})
                      </h3>
                      {analytics.allAlerts.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Tudo em conformidade! Nenhum documento expirado ou contrato próximo do fim.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {analytics.allAlerts.slice(0, 12).map((al, i) => (
                            <button
                              key={`${al.employeeId}-${al.kind}-${i}`}
                              type="button"
                              onClick={() => {
                                const target = employees.find((e) => e.id === al.employeeId);
                                if (target) {
                                  setSelectedEmployee(target);
                                  setDrawerOpen(true);
                                }
                              }}
                              className="flex items-start gap-2.5 rounded-xl border border-border bg-background p-3 text-left hover:border-primary/40 transition"
                            >
                              {al.kind === "birthday" ? (
                                <Cake className="h-4 w-4 shrink-0 text-pink-500 mt-0.5" />
                              ) : (
                                <AlertTriangle
                                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                                    al.severity === "critical"
                                      ? "text-destructive"
                                      : al.severity === "warning"
                                        ? "text-amber-600"
                                        : "text-primary"
                                  }`}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-foreground">
                                  {al.fullName} ({al.employeeCode})
                                </div>
                                <div className="text-[11px] text-muted-foreground">{al.label}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === "employees" && (
                  <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
                    <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
                      <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Buscar por nome, código, BI, NUIT ou cargo..."
                          className="h-10 w-full rounded-full border border-border bg-background pl-9 pr-4 text-sm focus:border-primary focus:outline-none"
                        />
                      </div>

                      <select
                        value={deptFilter}
                        onChange={(e) => setDeptFilter(e.target.value)}
                        className="h-10 rounded-full border border-border bg-background px-3 text-xs font-semibold"
                      >
                        <option value="all">Todos Departamentos</option>
                        {departments.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>

                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as "all" | HrEmployeeStatus)}
                        className="h-10 rounded-full border border-border bg-background px-3 text-xs font-semibold"
                      >
                        <option value="all">Todos Estados</option>
                        <option value="Ativo">Ativo</option>
                        <option value="Suspenso">Suspenso</option>
                        <option value="Desligado">Desligado</option>
                      </select>
                    </div>

                    {filteredEmployees.length === 0 ? (
                      <div className="p-10 text-center space-y-3">
                        <Users className="mx-auto h-10 w-10 text-muted-foreground/40" />
                        <p className="text-sm font-semibold text-foreground">
                          Nenhum colaborador encontrado
                        </p>
                        <div className="flex justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setIsImportOpen(true)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/40 bg-primary-soft/25 px-4 text-xs font-bold text-primary"
                          >
                            <Upload className="h-3.5 w-3.5" /> Importar Ficheiro Excel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmployee(null);
                              setDrawerOpen(true);
                            }}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground"
                          >
                            <Plus className="h-3.5 w-3.5" /> Registar Manualmente
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-muted/40 text-left uppercase text-[10px] text-muted-foreground">
                            <tr>
                              <th className="px-4 py-3">N.º</th>
                              <th className="px-4 py-3">Colaborador</th>
                              <th className="px-4 py-3">Cargo & Depto</th>
                              <th className="px-4 py-3">Idade</th>
                              <th className="px-4 py-3">Contrato</th>
                              {canViewSalaries && <th className="px-4 py-3 text-right">Total Mensal</th>}
                              <th className="px-4 py-3">Alerta Auto</th>
                              <th className="px-4 py-3 text-right">Ações</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {filteredEmployees.map((emp) => {
                              const age = computeAgeFromIso(emp.birth_date);
                              const doc = documentsByEmp[emp.id];
                              const pay = paymentsByEmp[emp.id];
                              const alert = computeEmployeeAlertSummary(emp, doc);
                              const compTotal = pay
                                ? Number(pay.base_salary || 0) + Number(pay.allowances || 0)
                                : 0;

                              return (
                                <tr
                                  key={emp.id}
                                  className="hover:bg-muted/30 cursor-pointer"
                                  onClick={() => {
                                    setSelectedEmployee(emp);
                                    setDrawerOpen(true);
                                  }}
                                >
                                  <td className="px-4 py-3 font-mono font-bold text-primary">
                                    {emp.employee_code}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-bold text-foreground">{emp.full_name}</div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {emp.phone || emp.email || emp.document_number || "-"}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-medium text-foreground">{emp.job_title || "-"}</div>
                                    <div className="text-[11px] text-muted-foreground">{emp.department || "-"}</div>
                                  </td>
                                  <td className="px-4 py-3 text-muted-foreground">
                                    {age !== null ? `${age} anos` : "-"}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-foreground">{emp.contract_type || "-"}</div>
                                    <span
                                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        emp.status === "Ativo"
                                          ? "bg-emerald-500/12 text-emerald-700"
                                          : emp.status === "Suspenso"
                                            ? "bg-amber-500/15 text-amber-800"
                                            : "bg-destructive/10 text-destructive"
                                      }`}
                                    >
                                      {emp.status}
                                    </span>
                                  </td>
                                  {canViewSalaries && (
                                    <td className="px-4 py-3 text-right font-bold tabular text-foreground">
                                      {MT(compTotal)}
                                    </td>
                                  )}
                                  <td className="px-4 py-3">
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        alert.severity === "critical"
                                          ? "bg-destructive/12 text-destructive"
                                          : alert.severity === "warning"
                                            ? "bg-amber-500/15 text-amber-800"
                                            : alert.severity === "info"
                                              ? "bg-primary-soft text-primary"
                                              : "bg-emerald-500/10 text-emerald-700"
                                      }`}
                                    >
                                      {alert.primaryLabel}
                                    </span>
                                  </td>
                                  <td
                                    className="px-4 py-3 text-right"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteEmployee(emp)}
                                      className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10"
                                      title="Remover"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "documents" && (
                  <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
                    <div className="border-b border-border px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Matriz de Conformidade Documental (BI, NUIT, CV, Certificados, Foto, Contrato, NDA, Consentimento)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/40 text-left uppercase text-[10px] text-muted-foreground">
                          <tr>
                            <th className="px-4 py-3">Colaborador</th>
                            <th className="px-2 py-3 text-center">BI</th>
                            <th className="px-2 py-3 text-center">NUIT</th>
                            <th className="px-2 py-3 text-center">CV</th>
                            <th className="px-2 py-3 text-center">Cert.</th>
                            <th className="px-2 py-3 text-center">Foto</th>
                            <th className="px-2 py-3 text-center">Contrato</th>
                            <th className="px-2 py-3 text-center">NDA</th>
                            <th className="px-2 py-3 text-center">Consent.</th>
                            <th className="px-4 py-3 text-right">Em falta</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {employees.map((emp) => {
                            const d = documentsByEmp[emp.id];
                            const missing = countMissingEmployeeDocuments(d);
                            const badge = (ok?: boolean) => (
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  ok ? "bg-emerald-500/12 text-emerald-700" : "bg-rose-500/10 text-rose-700"
                                }`}
                              >
                                {ok ? "Sim" : "Não"}
                              </span>
                            );
                            return (
                              <tr
                                key={emp.id}
                                className="hover:bg-muted/30 cursor-pointer"
                                onClick={() => {
                                  setSelectedEmployee(emp);
                                  setDrawerOpen(true);
                                }}
                              >
                                <td className="px-4 py-3 font-semibold text-foreground">
                                  {emp.employee_code} · {emp.full_name}
                                </td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_bi)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_nuit)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_cv)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_certificates)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_photo)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_signed_contract)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_nda)}</td>
                                <td className="px-2 py-3 text-center">{badge(d?.has_consent)}</td>
                                <td className="px-4 py-3 text-right font-bold">
                                  <span className={missing > 0 ? "text-amber-700" : "text-emerald-700"}>
                                    {missing}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeTab === "payroll" && canViewSalaries && user && (
                  <HrPayrollPanel
                    company={company}
                    userId={user.id}
                    employees={employees}
                    paymentsByEmp={paymentsByEmp}
                    payrollRuns={hrBundle?.payrollRuns || []}
                    payrollItems={hrBundle?.payrollItems || []}
                    onChanged={() => refetchHr()}
                  />
                )}

                {activeTab === "leaves" && (
                  <HrLeavesPanel
                    companyId={company.id}
                    employees={employees}
                    leaves={hrBundle?.leaves || []}
                    onChanged={() => refetchHr()}
                  />
                )}

                {activeTab === "sheets" && (
                  <HrSheetsSyncPanel
                    companyId={company.id}
                    connection={hrBundle?.connection || null}
                    logs={hrBundle?.syncLogs || []}
                    onRefresh={() => refetchHr()}
                  />
                )}

                {activeTab === "profile_access" && isOwner && (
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
                )}
              </>
            )}
          </>
        )}
      </div>

      {company && (
        <>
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
        </>
      )}
    </>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Crown,
  FileCheck2,
  Landmark,
  Loader2,
  Lock,
  Receipt,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Topbar } from "@/components/topbar";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useProPlan } from "@/hooks/use-pro-plan";
import { formatMzn } from "@/lib/plans";
import {
  computeMozFiscalSummary,
  exportMozStateTaxPackExcel,
  exportMozStateTaxPackPdf,
  getMozFiscalDeadlines,
  type FiscalReportKind,
} from "@/lib/finance-fiscal";
import {
  FinanceWorkspaceContext,
  type FinanceSupplierOption,
  type FinanceWorkspaceContextValue,
} from "@/hooks/use-finance-workspace";
import {
  FinancePinLockCard,
  FinanceProfileSetupAndLockCard,
} from "@/components/finance/finance-profile-gate";
import { FinanceExpenseModal } from "@/components/finance/finance-expense-modal";
import type {
  Document,
  FinanceExpense,
  PaymentSchedule,
  PayrollFiscalSummary,
} from "@/types";

export const Route = createFileRoute("/painel/financas")({
  component: FinancasLayout,
});

function FinancasLayout() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: painelCtx, isLoading: loadingCtx, refetch: refetchCtx } = usePainelContext();
  const { hasBusinessAccess, businessPrice, isLoading: loadingPlan } = useProPlan();

  const company = painelCtx?.company || null;
  const financeProfile = painelCtx?.finance_profile || null;
  const isOwner = painelCtx?.role === "owner";
  const isFinanceAccount = painelCtx?.role === "finance_manager";

  const now = new Date();
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [pinUnlocked, setPinUnlocked] = useState(false);

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<FinanceExpense | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  const isBlockedByStrictIsolation =
    isOwner &&
    !isFinanceAccount &&
    Boolean(
      financeProfile?.strict_finance_only &&
        (financeProfile?.is_active || financeProfile?.finance_user_id),
    );

  const needsPinUnlock = Boolean((financeProfile?.has_pin || financeProfile?.pin_hash) && !pinUnlocked);
  const canAccessFinance = Boolean(
    company?.id &&
      hasBusinessAccess &&
      (isOwner || isFinanceAccount) &&
      !isBlockedByStrictIsolation &&
      !needsPinUnlock,
  );

  const {
    data: finBundle,
    isLoading: loadingFinance,
    refetch: refetchFinance,
  } = useQuery({
    queryKey: ["finance-bundle", company?.id, canAccessFinance],
    enabled: canAccessFinance,
    queryFn: async () => {
      if (!company?.id) return null;
      const [docsRes, expRes, schedRes, supRes] = await Promise.all([
        supabase
          .from("documents")
          .select("*")
          .eq("company_id", company.id)
          .order("date", { ascending: false }),
        supabase
          .from("finance_expenses")
          .select("*")
          .eq("company_id", company.id)
          .order("expense_date", { ascending: false }),
        supabase
          .from("payment_schedules")
          .select("*")
          .eq("company_id", company.id)
          .order("due_date", { ascending: true }),
        supabase
          .from("suppliers")
          .select("id, name, nuit, phone, email")
          .eq("company_id", company.id)
          .order("name", { ascending: true }),
      ]);

      return {
        documents: (docsRes.data || []) as Document[],
        expenses: expRes.error ? [] : ((expRes.data || []) as FinanceExpense[]),
        paymentSchedules: (schedRes.data || []) as PaymentSchedule[],
        suppliers: (supRes.data || []) as FinanceSupplierOption[],
      };
    },
  });

  const { data: payrollSummary = null, isLoading: loadingPayrollSummary } =
    useQuery<PayrollFiscalSummary | null>({
      queryKey: ["finance-payroll-fiscal", company?.id, periodYear, periodMonth, canAccessFinance],
      enabled: canAccessFinance,
      queryFn: async () => {
        if (!company?.id) return null;
        const { data, error } = await supabase.rpc("get_company_payroll_fiscal_summary", {
          p_company_id: company.id,
          p_year: periodYear,
          p_month: periodMonth,
        });
        if (error) {
          return {
            has_run: false,
            nominative_shared: false,
            employee_count: 0,
            total_gross: 0,
            total_inss_employee: 0,
            total_inss_employer: 0,
            total_irps: 0,
            total_net: 0,
            status: null,
            items: [],
          };
        }
        return (data as PayrollFiscalSummary) || null;
      },
    });

  useEffect(() => {
    if (!company?.id || !canAccessFinance) return;
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = supabase
      .channel(`finance-live-${company.id}-${suffix}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "finance_expenses",
          filter: `company_id=eq.${company.id}`,
        },
        () => queryClient.invalidateQueries({ queryKey: ["finance-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "documents",
          filter: `company_id=eq.${company.id}`,
        },
        () => queryClient.invalidateQueries({ queryKey: ["finance-bundle", company.id] }),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "hr_payroll_runs",
          filter: `company_id=eq.${company.id}`,
        },
        () => queryClient.invalidateQueries({ queryKey: ["finance-payroll-fiscal", company.id] }),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [company?.id, canAccessFinance, queryClient]);

  const documents = useMemo(() => finBundle?.documents || [], [finBundle?.documents]);
  const expenses = useMemo(() => finBundle?.expenses || [], [finBundle?.expenses]);
  const paymentSchedules = finBundle?.paymentSchedules || [];
  const suppliers = finBundle?.suppliers || [];

  const fiscalSummary = useMemo(
    () =>
      computeMozFiscalSummary({
        documents,
        expenses,
        year: periodYear,
        month: periodMonth,
        payrollSummary,
      }),
    [documents, expenses, periodYear, periodMonth, payrollSummary],
  );

  const deadlines = useMemo(() => getMozFiscalDeadlines(fiscalSummary), [fiscalSummary]);

  const handleDeleteExpense = useCallback(
    async (exp: FinanceExpense) => {
      try {
        const { error } = await supabase.from("finance_expenses").delete().eq("id", exp.id);
        if (error) throw error;
        toast.success("Despesa eliminada.");
        void refetchFinance();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao eliminar despesa.");
      }
    },
    [refetchFinance],
  );

  const handleToggleExpenseStatus = useCallback(
    async (exp: FinanceExpense) => {
      const nextStatus = exp.status === "pago" ? "pendente" : "pago";
      try {
        const { error } = await supabase
          .from("finance_expenses")
          .update({ status: nextStatus })
          .eq("id", exp.id);
        if (error) throw error;
        toast.success(
          nextStatus === "pago" ? "Despesa marcada como paga." : "Despesa marcada como pendente.",
        );
        void refetchFinance();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao atualizar estado.");
      }
    },
    [refetchFinance],
  );

  const handleExportStatePdf = useCallback(
    async (kind: FiscalReportKind = "completo") => {
      if (!company) return;
      setExportingPdf(true);
      try {
        await exportMozStateTaxPackPdf({
          company,
          summary: fiscalSummary,
          payrollSummary,
          reportKind: kind,
        });
        toast.success("Mapa fiscal em PDF descarregado!");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao gerar PDF fiscal.");
      } finally {
        setExportingPdf(false);
      }
    },
    [company, fiscalSummary, payrollSummary],
  );

  const handleExportStateExcel = useCallback(async () => {
    if (!company) return;
    setExportingExcel(true);
    try {
      await exportMozStateTaxPackExcel({
        company,
        summary: fiscalSummary,
        payrollSummary,
      });
      toast.success("Mapas fiscais em Excel (.xlsx) descarregados!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar Excel fiscal.");
    } finally {
      setExportingExcel(false);
    }
  }, [company, fiscalSummary, payrollSummary]);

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
          title="Finanças & Contabilidade"
          subtitle="Módulo exclusivo do Plano Business"
          hideSearch
        />
        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
          <div className="rounded-3xl border border-amber-300/60 bg-card p-8 sm:p-10 shadow-soft text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              {isFinanceAccount ? <Lock className="h-8 w-8" /> : <Crown className="h-8 w-8" />}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 mb-4">
              <Sparkles className="h-3.5 w-3.5" />
              Exclusivo Plano Business · {formatMzn(businessPrice)}/mês
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-foreground">
              Departamento de Finanças & Mapas para o Estado (AT / INSS)
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground leading-relaxed">
              {isFinanceAccount
                ? "O acesso ao módulo de Finanças requer que a conta principal da empresa ative ou renove o Plano Business."
                : "Controle despesas com IVA Dedutível, Retenções na Fonte, Fluxo de Caixa e gere automaticamente mapas mensais e trimestrais de IVA (Modelo A), ISPC (Modelo 30), IRPS e INSS em PDF e Excel."}
            </p>

            <div className="mt-8 grid gap-4 text-left sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Landmark className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Mapas Automáticos AT/INSS</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Apuramento mensal de IVA, ISPC 3%, IRPS, INSS (3%+4%) e Retenções na Fonte.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Receipt className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Despesas & IVA Dedutível</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Registe faturas de fornecedores e abata automaticamente o IVA suportado.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <FileCheck2 className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Perfil Contabilista + PIN</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Opcionalmente crie um login isolado para o gestor financeiro ou contabilista.
                </p>
              </div>
            </div>

            {!isFinanceAccount && (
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

  if (company && isBlockedByStrictIsolation) {
    return (
      <>
        <Topbar
          title="Finanças & Estado"
          subtitle="Acesso exclusivo do perfil financeiro"
          hideSearch
        />
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-6 pb-24">
          <FinanceProfileSetupAndLockCard
            company={company}
            financeProfile={financeProfile}
            isOwner={isOwner}
            isBlockedByStrictIsolation={true}
            onCreatedOrUpdated={() => {
              refetchCtx();
              refetchFinance();
            }}
          />
        </div>
      </>
    );
  }

  if (company && needsPinUnlock) {
    return (
      <>
        <Topbar
          title="Finanças & Estado"
          subtitle="Cofre protegido por PIN"
          hideSearch
        />
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-6 pb-24">
          <FinancePinLockCard
            companyId={company.id}
            financeName={financeProfile?.finance_name}
            onVerified={() => setPinUnlocked(true)}
          />
        </div>
      </>
    );
  }

  if (!company) return null;

  const ctxValue: FinanceWorkspaceContextValue = {
    company,
    financeProfile,
    userId: user?.id || "",
    isOwner,
    isFinanceAccount,
    periodMonth,
    setPeriodMonth,
    periodYear,
    setPeriodYear,
    loadingFinance,
    loadingPayrollSummary,
    documents,
    expenses,
    paymentSchedules,
    suppliers,
    payrollSummary,
    fiscalSummary,
    deadlines,
    exportingPdf,
    exportingExcel,
    openNewExpenseModal: () => {
      setEditingExpense(null);
      setExpenseModalOpen(true);
    },
    openEditExpenseModal: (exp) => {
      setEditingExpense(exp);
      setExpenseModalOpen(true);
    },
    handleDeleteExpense,
    handleToggleExpenseStatus,
    handleExportStatePdf,
    handleExportStateExcel,
    refetchFinance: () => {
      void refetchFinance();
    },
    refetchCtx: () => {
      void refetchCtx();
    },
  };

  return (
    <FinanceWorkspaceContext.Provider value={ctxValue}>
      <Outlet />

      <FinanceExpenseModal
        open={expenseModalOpen}
        companyId={company.id}
        userId={user?.id || ""}
        editingExpense={editingExpense}
        suppliers={suppliers}
        defaultDate={`${periodYear}-${String(periodMonth).padStart(2, "0")}-${String(
          Math.min(28, now.getDate()),
        ).padStart(2, "0")}`}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={() => refetchFinance()}
      />
    </FinanceWorkspaceContext.Provider>
  );
}

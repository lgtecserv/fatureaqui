import { createFileRoute } from "@tanstack/react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { Topbar } from "@/components/topbar";
import { HrPayrollPanel } from "@/components/hr/hr-payroll-panel";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/folha-salarial")({
  component: HrFolhaSalarialPage,
});

function HrFolhaSalarialPage() {
  const {
    company,
    userId,
    canViewSalaries,
    loadingHr,
    employees,
    paymentsByEmp,
    payrollRuns,
    payrollItems,
    refetchHr,
  } = useHrWorkspace();

  return (
    <>
      <Topbar
        title="Folha Salarial (RH)"
        subtitle="Processamento mensal, IRPS, INSS (3% + 4%) e integração com agenda de pagamentos"
        hideSearch
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {loadingHr ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : !canViewSalaries ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center shadow-soft space-y-2">
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
            <h3 className="text-base font-bold text-foreground">
              Acesso à Folha Salarial Restrito ao RH
            </h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              A configuração de privacidade desta empresa restringe salários e recibos exclusivamente à conta dedicada de Recursos Humanos.
            </p>
          </div>
        ) : (
          <HrPayrollPanel
            company={company}
            userId={userId}
            employees={employees}
            paymentsByEmp={paymentsByEmp}
            payrollRuns={payrollRuns}
            payrollItems={payrollItems}
            onChanged={refetchHr}
          />
        )}
      </div>
    </>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { Topbar } from "@/components/topbar";
import { useFinanceWorkspace } from "@/hooks/use-finance-workspace";
import {
  FinanceProfileSetupAndLockCard,
  FinanceSelfSecurityCard,
} from "@/components/finance/finance-profile-gate";

export const Route = createFileRoute("/painel/financas/seguranca")({
  component: FinancasSegurancaPage,
});

function FinancasSegurancaPage() {
  const {
    company,
    financeProfile,
    isOwner,
    isFinanceAccount,
    refetchCtx,
    refetchFinance,
  } = useFinanceWorkspace();

  const refresh = () => {
    refetchCtx();
    refetchFinance();
  };

  return (
    <>
      <Topbar
        title="Segurança & Perfil Financeiro"
        subtitle="Alterar palavra-passe, gerir PIN financeiro e configurar acesso exclusivo"
        hideSearch
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 pb-24">
        <FinanceSelfSecurityCard
          company={company}
          financeProfile={financeProfile}
          isFinanceAccount={isFinanceAccount}
          onUpdated={refresh}
        />

        {isOwner && !isFinanceAccount && (
          <FinanceProfileSetupAndLockCard
            company={company}
            financeProfile={financeProfile}
            isOwner={isOwner}
            isBlockedByStrictIsolation={false}
            onCreatedOrUpdated={refresh}
          />
        )}
      </div>
    </>
  );
}

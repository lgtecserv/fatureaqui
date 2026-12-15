import { createFileRoute } from "@tanstack/react-router";
import { Topbar } from "@/components/topbar";
import { HrSelfSecurityCard } from "@/components/hr/hr-security-panel";
import { HrProfileSetupAndLockCard } from "@/components/hr/hr-profile-gate";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/seguranca")({
  component: HrSegurancaPage,
});

function HrSegurancaPage() {
  const {
    company,
    hrProfile,
    isOwner,
    isHrAccount,
    refetchCtx,
    refetchHr,
  } = useHrWorkspace();

  return (
    <>
      <Topbar
        title="Segurança & Senhas (RH)"
        subtitle="Altere a sua palavra-passe de entrada, o PIN secreto do RH e o sigilo salarial"
        hideSearch
      />

      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 pb-24">
        {(isHrAccount || hrProfile) && (
          <HrSelfSecurityCard
            company={company}
            hrProfile={hrProfile}
            isHrAccount={isHrAccount}
            onUpdated={() => {
              refetchCtx();
              refetchHr();
            }}
          />
        )}

        {isOwner && !isHrAccount && (
          <HrProfileSetupAndLockCard
            company={company}
            hrProfile={hrProfile}
            isOwner={isOwner}
            isHrAccount={isHrAccount}
            pinUnlocked={true}
            onPinUnlocked={() => {}}
            onProfileChanged={() => {
              refetchCtx();
              refetchHr();
            }}
          />
        )}
      </div>
    </>
  );
}

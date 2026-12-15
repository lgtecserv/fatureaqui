import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Topbar } from "@/components/topbar";
import { HrLeavesPanel } from "@/components/hr/hr-leaves-panel";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/ferias")({
  component: HrFeriasPage,
});

function HrFeriasPage() {
  const { company, loadingHr, employees, leaves, refetchHr } = useHrWorkspace();

  return (
    <>
      <Topbar
        title="Férias & Faltas (RH)"
        subtitle="Gestão de licenças anuais, dispensas, justificações e ausências"
        hideSearch
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {loadingHr ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <HrLeavesPanel
            companyId={company.id}
            employees={employees}
            leaves={leaves}
            onChanged={refetchHr}
          />
        )}
      </div>
    </>
  );
}

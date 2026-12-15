import { createFileRoute } from "@tanstack/react-router";
import { Download, Loader2, Upload } from "lucide-react";
import { Topbar } from "@/components/topbar";
import { HrSheetsSyncPanel } from "@/components/hr/hr-sheets-sync-panel";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/planilhas")({
  component: HrPlanilhasPage,
});

function HrPlanilhasPage() {
  const {
    company,
    canViewSalaries,
    loadingHr,
    connection,
    syncLogs,
    exportingExcel,
    openImportModal,
    handleExportExcel,
    refetchHr,
  } = useHrWorkspace();

  return (
    <>
      <Topbar
        title="Excel & Google Sheets (RH)"
        subtitle="Importação e exportação em massa ou sincronização bidirecional ao vivo"
        hideSearch
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openImportModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:border-primary/40 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-primary" /> Importar Excel
            </button>
            <button
              type="button"
              disabled={exportingExcel}
              onClick={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
            >
              {exportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Exportar Excel (9 abas)
            </button>
          </div>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {loadingHr ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <HrSheetsSyncPanel
            companyId={company.id}
            connection={connection}
            logs={syncLogs}
            canViewSalaries={canViewSalaries}
            onRefresh={refetchHr}
          />
        )}
      </div>
    </>
  );
}

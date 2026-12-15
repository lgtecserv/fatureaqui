import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Topbar } from "@/components/topbar";
import { countMissingEmployeeDocuments } from "@/lib/hr-analytics";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/documentos")({
  component: HrDocumentosPage,
});

function HrDocumentosPage() {
  const { loadingHr, employees, documentsByEmp, openEmployeeDrawer } = useHrWorkspace();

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
    <>
      <Topbar
        title="Docs & Conformidade (RH)"
        subtitle="Auditoria de BI, NUIT, CV, Certificados, Foto, Contratos, NDA e Consentimentos"
        hideSearch
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {loadingHr ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Matriz de Conformidade Documental (Clique num colaborador para atualizar)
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
                    return (
                      <tr
                        key={emp.id}
                        className="hover:bg-muted/30 cursor-pointer"
                        onClick={() => openEmployeeDrawer(emp)}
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
      </div>
    </>
  );
}

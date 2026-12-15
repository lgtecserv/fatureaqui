import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Loader2, Plus, Search, Trash2, Upload, Users } from "lucide-react";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { computeAgeFromIso, computeEmployeeAlertSummary } from "@/lib/hr-analytics";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";
import type { HrEmployeeStatus } from "@/types";

export const Route = createFileRoute("/painel/rh/colaboradores")({
  component: HrColaboradoresPage,
});

function HrColaboradoresPage() {
  const {
    loadingHr,
    employees,
    departments,
    documentsByEmp,
    paymentsByEmp,
    canViewSalaries,
    exportingExcel,
    openNewEmployeeDrawer,
    openEmployeeDrawer,
    openImportModal,
    handleExportExcel,
    handleDeleteEmployee,
  } = useHrWorkspace();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | HrEmployeeStatus>("all");
  const [deptFilter, setDeptFilter] = useState<string>("all");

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

  return (
    <>
      <Topbar
        title="Colaboradores (RH)"
        subtitle="Fichas individuais, contratos, contactos de emergência e remunerações"
        hideSearch
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openImportModal}
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:border-primary/40 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-primary" /> Importar Excel
            </button>
            <button
              type="button"
              disabled={exportingExcel}
              onClick={handleExportExcel}
              className="hidden md:inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:border-primary/40 whitespace-nowrap"
            >
              {exportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 text-primary" />
              )}
              Exportar Excel
            </button>
            <button
              type="button"
              onClick={openNewEmployeeDrawer}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 sm:px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Novo Colaborador</span>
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
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={openImportModal}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/40 bg-primary-soft/25 px-4 text-xs font-bold text-primary"
                  >
                    <Upload className="h-3.5 w-3.5" /> Importar Ficheiro Excel
                  </button>
                  <button
                    type="button"
                    onClick={openNewEmployeeDrawer}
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
                          onClick={() => openEmployeeDrawer(emp)}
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
                            <div className="text-[11px] text-muted-foreground">
                              {emp.department || "-"}
                            </div>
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
      </div>
    </>
  );
}

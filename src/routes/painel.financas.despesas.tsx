import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Receipt,
  Search,
  Trash2,
} from "lucide-react";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { FINANCE_CATEGORY_LABELS, PT_MONTHS } from "@/lib/finance-fiscal";
import { useFinanceWorkspace } from "@/hooks/use-finance-workspace";

export const Route = createFileRoute("/painel/financas/despesas")({
  component: FinancasDespesasPage,
});

function FinancasDespesasPage() {
  const {
    expenses,
    loadingFinance,
    periodMonth,
    setPeriodMonth,
    periodYear,
    setPeriodYear,
    fiscalSummary,
    openNewExpenseModal,
    openEditExpenseModal,
    handleDeleteExpense,
    handleToggleExpenseStatus,
  } = useFinanceWorkspace();

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("todos");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [showAllMonths, setShowAllMonths] = useState(false);

  const currentYear = new Date().getFullYear();
  const years = [currentYear - 1, currentYear, currentYear + 1];

  const baseList = showAllMonths ? expenses : fiscalSummary.monthExpenses;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseList.filter((exp) => {
      if (catFilter !== "todos" && exp.category !== catFilter) return false;
      if (statusFilter !== "todos" && exp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        exp.supplier_name.toLowerCase().includes(q) ||
        exp.description.toLowerCase().includes(q) ||
        (exp.supplier_nuit || "").toLowerCase().includes(q) ||
        (exp.invoice_number || "").toLowerCase().includes(q)
      );
    });
  }, [baseList, catFilter, statusFilter, search]);

  return (
    <>
      <Topbar
        title="Despesas, IVA Dedutível & Retenções"
        subtitle="Faturas de fornecedores, despesas operacionais e retenções na fonte (AT)"
        hideSearch
        actions={
          <button
            type="button"
            onClick={openNewExpenseModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 sm:px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Registar Despesa</span>
          </button>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 pb-24">
        {/* Month KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase">
              Despesas ({PT_MONTHS[periodMonth - 1]})
            </div>
            <div className="mt-1 text-xl font-bold text-foreground">
              {MT(fiscalSummary.expensesTotal)}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase">
              IVA Dedutível (Suportado)
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-700">
              {MT(fiscalSummary.ivaDedutivel)}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase">
              Retenções na Fonte (AT)
            </div>
            <div className="mt-1 text-xl font-bold text-primary">
              {MT(fiscalSummary.retencaoTotal)}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase">
              Por Liquidar no Mês
            </div>
            <div className="mt-1 text-xl font-bold text-amber-700">
              {MT(fiscalSummary.expensesPendingTotal)}
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar fornecedor, NUIT, fatura ou descrição..."
              className="h-10 w-full rounded-xl border border-input bg-background pl-10 pr-3 text-sm focus:border-primary focus:outline-none"
            />
          </div>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
          >
            <option value="todos">Todas Categorias</option>
            {Object.entries(FINANCE_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
          >
            <option value="todos">Todos Estados</option>
            <option value="pago">Pago</option>
            <option value="pendente">Pendente</option>
          </select>

          {!showAllMonths && (
            <>
              <select
                value={periodMonth}
                onChange={(e) => setPeriodMonth(Number(e.target.value))}
                className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
              >
                {PT_MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={periodYear}
                onChange={(e) => setPeriodYear(Number(e.target.value))}
                className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </>
          )}

          <label className="flex items-center gap-1.5 text-xs font-semibold text-foreground cursor-pointer px-2">
            <input
              type="checkbox"
              checked={showAllMonths}
              onChange={(e) => setShowAllMonths(e.target.checked)}
              className="h-4 w-4 rounded accent-primary"
            />
            Ver todo o histórico
          </label>
        </div>

        {/* Table */}
        {loadingFinance ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center space-y-3">
            <Receipt className="mx-auto h-10 w-10 text-muted-foreground opacity-40" />
            <h3 className="text-base font-bold text-foreground">Nenhuma despesa encontrada</h3>
            <p className="text-xs text-muted-foreground">
              Registe faturas de compra, rendas ou serviços para contabilizar o IVA Dedutível e as
              retenções na fonte.
            </p>
            <button
              type="button"
              onClick={openNewExpenseModal}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95"
            >
              <Plus className="h-4 w-4" /> Registar Despesa
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-soft">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Data / Doc</th>
                  <th className="px-4 py-3">Fornecedor</th>
                  <th className="px-4 py-3">Categoria / Descrição</th>
                  <th className="px-4 py-3 text-right">Base</th>
                  <th className="px-4 py-3 text-right">IVA Dedutível</th>
                  <th className="px-4 py-3 text-right">Retenção</th>
                  <th className="px-4 py-3 text-right">Total Líquido</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map((exp) => (
                  <tr key={exp.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-foreground">{exp.expense_date}</div>
                      {exp.invoice_number && (
                        <div className="text-[11px] text-muted-foreground">{exp.invoice_number}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">{exp.supplier_name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        NUIT: {exp.supplier_nuit || "N/D"}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-[230px]">
                      <div className="font-semibold text-foreground">
                        {FINANCE_CATEGORY_LABELS[exp.category] || exp.category}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {exp.description}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-medium">
                      {MT(exp.subtotal_amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-700 font-semibold">
                      {exp.has_iva ? MT(exp.iva_amount) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap text-amber-700 font-semibold">
                      {exp.has_retencao && exp.retencao_amount > 0
                        ? `${MT(exp.retencao_amount)} (${exp.retencao_rate}%)`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-bold text-foreground">
                      {MT(exp.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleToggleExpenseStatus(exp)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          exp.status === "pago"
                            ? "bg-emerald-500/15 text-emerald-700"
                            : "bg-amber-500/15 text-amber-800"
                        }`}
                      >
                        {exp.status === "pago" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {exp.status === "pago" ? "Pago" : "Pendente"}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditExpenseModal(exp)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Editar despesa"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteExpense(exp)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          title="Eliminar despesa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

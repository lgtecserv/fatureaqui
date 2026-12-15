import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Loader2,
  Plus,
  Receipt,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { PT_MONTHS } from "@/lib/finance-fiscal";
import { useFinanceWorkspace } from "@/hooks/use-finance-workspace";

export const Route = createFileRoute("/painel/financas/")({
  component: FinancasOverviewPage,
});

function FinancasOverviewPage() {
  const {
    financeProfile,
    isOwner,
    periodMonth,
    setPeriodMonth,
    periodYear,
    setPeriodYear,
    loadingFinance,
    fiscalSummary,
    deadlines,
    paymentSchedules,
    openNewExpenseModal,
    handleExportStateExcel,
    exportingExcel,
  } = useFinanceWorkspace();

  const currentYear = new Date().getFullYear();
  const years = [currentYear - 1, currentYear, currentYear + 1];

  const pendingPayablesCount = paymentSchedules.filter(
    (s) => s.direction === "payable" && (s.status === "pending" || s.status === "overdue"),
  ).length;
  const pendingPayablesSum = paymentSchedules
    .filter((s) => s.direction === "payable" && (s.status === "pending" || s.status === "overdue"))
    .reduce((acc, s) => acc + Math.max(0, Number(s.amount || 0) - Number(s.paid_amount || 0)), 0);

  const chartData = fiscalSummary.expensesByCategory.map((c) => ({
    name: c.label.length > 18 ? `${c.label.slice(0, 16)}…` : c.label,
    Valor: c.totalAmount,
  }));

  return (
    <>
      <Topbar
        title="Painel Financeiro & Caixa"
        subtitle="Fluxo de caixa, despesas, obrigações AT/INSS e resultado operacional"
        hideSearch
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingExcel}
              onClick={() => void handleExportStateExcel()}
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
            >
              {exportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
              )}
              Excel Fiscal
            </button>
            <button
              type="button"
              onClick={openNewExpenseModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 sm:px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Registar Despesa</span>
            </button>
          </div>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 pb-24">
        {!financeProfile && isOwner && (
          <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-foreground">
                Pretende dar acesso isolado ao Contabilista ou Gestor Financeiro?
              </h4>
              <p className="text-xs text-muted-foreground">
                Crie um Perfil de Finanças com e-mail, senha e PIN próprio para gerir despesas e
                descarregar mapas fiscais da AT e INSS.
              </p>
            </div>
            <Link
              to="/painel/financas/seguranca"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Configurar Acesso &amp; PIN
            </Link>
          </div>
        )}

        {/* Period Picker Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
          <div className="text-xs font-semibold text-muted-foreground">
            Período de Apuramento:{" "}
            <strong className="text-foreground">
              {PT_MONTHS[periodMonth - 1]} de {periodYear} ({fiscalSummary.quarter}º Trimestre)
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={periodMonth}
              onChange={(e) => setPeriodMonth(Number(e.target.value))}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-semibold focus:border-primary focus:outline-none"
            >
              {PT_MONTHS.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={periodYear}
              onChange={(e) => setPeriodYear(Number(e.target.value))}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-semibold focus:border-primary focus:outline-none"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Nav Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Link
            to="/painel/financas/despesas"
            className="group rounded-2xl border border-border bg-card p-4 shadow-soft hover:border-primary/40 transition flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-700">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-foreground">Despesas &amp; IVA Dedutível</div>
                <div className="text-[11px] text-muted-foreground">
                  {fiscalSummary.expensesCount} registos este mês
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition" />
          </Link>

          <Link
            to="/painel/financas/impostos"
            className="group rounded-2xl border border-border bg-card p-4 shadow-soft hover:border-primary/40 transition flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                <Landmark className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-foreground">Mapas ao Estado (AT / INSS)</div>
                <div className="text-[11px] text-muted-foreground">
                  IVA, ISPC, IRPS, INSS &amp; Retenções
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition" />
          </Link>

          <Link
            to="/painel/financas/seguranca"
            className="group rounded-2xl border border-border bg-card p-4 shadow-soft hover:border-primary/40 transition flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-700">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-foreground">Segurança &amp; Senhas</div>
                <div className="text-[11px] text-muted-foreground">
                  Alterar palavra-passe, PIN &amp; perfil
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition" />
          </Link>
        </div>

        {loadingFinance ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <>
            {/* KPI Grid */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>ENTRADAS REAIS (VD + RC)</span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-foreground">
                  {MT(fiscalSummary.cashReceivedTotal)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Faturação bruta: {MT(fiscalSummary.salesGross)} · Por receber:{" "}
                  {MT(fiscalSummary.pendingInvoicesTotal)}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>DESPESAS &amp; CONTAS A PAGAR</span>
                  <TrendingDown className="h-4 w-4 text-amber-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-foreground">
                  {MT(fiscalSummary.expensesTotal)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Agenda pendente ({pendingPayablesCount}): {MT(pendingPayablesSum)}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>SALDO IVA (MODELO A)</span>
                  <Landmark className="h-4 w-4 text-primary" />
                </div>
                <div className="mt-2 text-2xl font-bold text-foreground">
                  {fiscalSummary.ivaPayable > 0
                    ? MT(fiscalSummary.ivaPayable)
                    : MT(fiscalSummary.ivaCredit)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {fiscalSummary.ivaPayable > 0
                    ? `A pagar à AT · Dedutível: ${MT(fiscalSummary.ivaDedutivel)}`
                    : "Crédito de IVA a reportar"}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span>CARGA FISCAL DO MÊS</span>
                  <Wallet className="h-4 w-4 text-slate-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-primary">
                  {MT(fiscalSummary.totalStateTaxesPayable)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  IVA + ISPC + IRPS + INSS (7%) + Retenções
                </div>
              </div>
            </div>

            {/* Mozambican State Fiscal Calendar */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-5 w-5 text-primary" />
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Calendário Fiscal Moçambicano — Competência {PT_MONTHS[periodMonth - 1]}{" "}
                      {periodYear}
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Prazos oficiais da Autoridade Tributária (AT) e do INSS para submissão no mês
                      seguinte.
                    </p>
                  </div>
                </div>
                <Link
                  to="/painel/financas/impostos"
                  className="text-xs font-bold text-primary hover:underline"
                >
                  Abrir Gerador de Mapas Oficiais →
                </Link>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {deadlines.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-2 ${
                      d.status === "vencido"
                        ? "border-destructive/40 bg-destructive/5"
                        : d.status === "credito"
                          ? "border-emerald-500/30 bg-emerald-500/5"
                          : "border-border bg-muted/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center rounded-full bg-background px-2 py-0.5 text-[10px] font-bold border border-border text-foreground mr-2">
                          {d.entity}
                        </span>
                        <span className="text-xs font-bold text-foreground">{d.title}</span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                          d.status === "vencido"
                            ? "bg-destructive/15 text-destructive"
                            : d.status === "credito"
                              ? "bg-emerald-500/15 text-emerald-700"
                              : "bg-amber-500/15 text-amber-800"
                        }`}
                      >
                        {d.status === "vencido" ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        Até {d.dueLabel}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">{d.obligation}</div>
                    <div className="flex items-center justify-between pt-1 border-t border-border/50 text-xs">
                      <span className="text-[11px] text-muted-foreground">{d.note}</span>
                      <span className="font-bold text-foreground whitespace-nowrap ml-2">
                        {MT(d.amount)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Charts + Simplified P&L */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <h3 className="mb-4 text-sm font-bold text-foreground">
                  Despesas por Categoria ({PT_MONTHS[periodMonth - 1]})
                </h3>
                {chartData.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center text-center text-xs text-muted-foreground gap-2">
                    <Receipt className="h-8 w-8 opacity-30" />
                    <p>Sem despesas registadas neste mês.</p>
                    <button
                      type="button"
                      onClick={openNewExpenseModal}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20"
                    >
                      <Plus className="h-3.5 w-3.5" /> Registar primeira despesa
                    </button>
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => MT(Number(val || 0))} />
                        <Bar dataKey="Valor" fill="#d9531e" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
                <h3 className="text-sm font-bold text-foreground">
                  DRE Simplificada Estimada (Base Competência sem IVA)
                </h3>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                    <span className="text-muted-foreground">
                      (+) Vendas &amp; Prestações Líquidas (sem IVA)
                    </span>
                    <span className="font-semibold text-foreground">
                      {MT(fiscalSummary.salesSubtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                    <span className="text-muted-foreground">
                      (-) Compras &amp; Despesas Operacionais (Base)
                    </span>
                    <span className="font-semibold text-amber-700">
                      - {MT(fiscalSummary.expensesSubtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                    <span className="text-muted-foreground">
                      (-) Massa Salarial Bruta (RH) + INSS Patronal (4%)
                    </span>
                    <span className="font-semibold text-amber-700">
                      - {MT(fiscalSummary.payrollTotalGross + fiscalSummary.inssEmployer)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-muted/40 px-3 py-2.5 text-sm font-bold">
                    <span className="text-foreground">(=) Resultado Operacional Estimado</span>
                    <span
                      className={
                        fiscalSummary.operatingResultEstimate >= 0
                          ? "text-emerald-700"
                          : "text-destructive"
                      }
                    >
                      {MT(fiscalSummary.operatingResultEstimate)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground pt-1">
                  Totais salariais obtidos de forma segura sem expor salários individuais quando o
                  sigilo de RH está ativo.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

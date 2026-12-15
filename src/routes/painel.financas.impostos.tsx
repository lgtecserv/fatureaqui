import { createFileRoute } from "@tanstack/react-router";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Landmark,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { PT_MONTHS } from "@/lib/finance-fiscal";
import { useFinanceWorkspace } from "@/hooks/use-finance-workspace";

export const Route = createFileRoute("/painel/financas/impostos")({
  component: FinancasImpostosPage,
});

function FinancasImpostosPage() {
  const {
    periodMonth,
    setPeriodMonth,
    periodYear,
    setPeriodYear,
    loadingFinance,
    loadingPayrollSummary,
    fiscalSummary,
    payrollSummary,
    exportingPdf,
    exportingExcel,
    handleExportStatePdf,
    handleExportStateExcel,
  } = useFinanceWorkspace();

  const currentYear = new Date().getFullYear();
  const years = [currentYear - 1, currentYear, currentYear + 1];

  return (
    <>
      <Topbar
        title="Mapas Oficiais para o Estado (AT & INSS)"
        subtitle="Apuramento automático de IVA (Modelo A), ISPC (Modelo 30), IRPS, INSS e Retenções"
        hideSearch
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingExcel}
              onClick={() => void handleExportStateExcel()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
            >
              {exportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              )}
              <span>Excel Completo (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportStatePdf("completo")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Dossier Fiscal PDF</span>
            </button>
          </div>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 pb-24">
        {/* Legal Info Banner */}
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 flex items-start gap-3 text-xs text-muted-foreground">
          <Info className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong className="text-foreground">Nota Legal — Autoridade Tributária &amp; INSS:</strong>{" "}
            Estes mapas cruzam em tempo real as faturas emitidas (VD/FT/ND), Notas de Crédito (NC),
            despesas com fornecedores (IVA dedutível + retenções) e folha salarial do RH para
            facilitar a submissão nos portais oficiais (e-Declaração / Portal AT / SISSMO-INSS).
          </div>
        </div>

        {/* Competence Period Picker */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
          <div className="text-xs font-semibold text-muted-foreground">
            Competência Fiscal:{" "}
            <strong className="text-foreground">
              {PT_MONTHS[periodMonth - 1]} de {periodYear} ({fiscalSummary.quarter}º Trimestre)
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={periodMonth}
              onChange={(e) => setPeriodMonth(Number(e.target.value))}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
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
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingFinance || loadingPayrollSummary ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 1. Apuramento de IVA Modelo A */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Landmark className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      1. Apuramento Mensal de IVA (Base Modelo A)
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Prazo AT: Último dia do mês seguinte
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportStatePdf("iva_modelo_a")}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-[11px] font-semibold hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5 text-primary" /> PDF IVA
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    Vendas tributáveis ({fiscalSummary.salesCount} doc. VD/FT/ND)
                  </span>
                  <span className="font-semibold">{MT(fiscalSummary.salesSubtotal)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">(+) IVA Liquidado nas Vendas</span>
                  <span className="font-semibold">{MT(fiscalSummary.ivaLiquidadoGross)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    (-) Regularização Notas de Crédito ({fiscalSummary.creditNotesCount} NC)
                  </span>
                  <span className="font-semibold text-amber-700">
                    - {MT(fiscalSummary.ivaRegularizadoNC)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    (-) IVA Dedutível nas Despesas ({fiscalSummary.monthExpenses.filter((e) => e.has_iva).length}{" "}
                    lanç.)
                  </span>
                  <span className="font-semibold text-emerald-700">
                    - {MT(fiscalSummary.ivaDedutivel)}
                  </span>
                </div>
                <div className="flex justify-between rounded-xl bg-primary/5 px-3 py-2.5 text-sm font-bold">
                  <span>
                    {fiscalSummary.ivaPayable > 0
                      ? "(=) IVA a Entregar à AT"
                      : "(=) Crédito de IVA a Reportar"}
                  </span>
                  <span className={fiscalSummary.ivaPayable > 0 ? "text-primary" : "text-emerald-700"}>
                    {fiscalSummary.ivaPayable > 0
                      ? MT(fiscalSummary.ivaPayable)
                      : MT(fiscalSummary.ivaCredit)}
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Folha Oficial INSS & IRPS */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    2. Guia INSS (7%) &amp; IRPS sobre Salários (AT)
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Prazos: Dia 10 (INSS) · Dia 20 (IRPS)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportStatePdf("irps_inss")}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-[11px] font-semibold hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5 text-primary" /> PDF INSS/IRPS
                </button>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-[11px]">
                {payrollSummary?.nominative_shared ? (
                  <>
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span>
                      <strong>Partilha Nominal Ativa:</strong> RH autorizou consulta nominal de INSS
                      e IRPS neste período.
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 text-amber-700 shrink-0" />
                    <span>
                      <strong>Sigilo RH Ativo:</strong> Finanças acede apenas aos totais oficiais do
                      Estado sem expor salários individuais.
                    </span>
                  </>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">Colaboradores Processados</span>
                  <span className="font-semibold">
                    {fiscalSummary.payrollHasRun ? fiscalSummary.payrollEmployeeCount : "Sem folha"}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">INSS Trabalhador (3%)</span>
                  <span className="font-semibold">{MT(fiscalSummary.inssEmployee)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">INSS Entidade Empregadora (4%)</span>
                  <span className="font-semibold">{MT(fiscalSummary.inssEmployer)}</span>
                </div>
                <div className="flex justify-between rounded-xl bg-muted/40 px-3 py-2 font-bold">
                  <span>(=) Guia INSS Total (7% · Dia 10)</span>
                  <span className="text-foreground">{MT(fiscalSummary.inssTotal)}</span>
                </div>
                <div className="flex justify-between rounded-xl bg-primary/5 px-3 py-2 font-bold">
                  <span>(=) IRPS Retido nos Salários (Dia 20)</span>
                  <span className="text-primary">{MT(fiscalSummary.irpsTotal)}</span>
                </div>
              </div>

              {payrollSummary?.nominative_shared && payrollSummary.items.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-border text-[11px]">
                  <table className="w-full text-left">
                    <thead className="bg-muted/40 sticky top-0 text-[10px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-1.5">Colaborador</th>
                        <th className="px-2.5 py-1.5">INSS Nº</th>
                        <th className="px-2.5 py-1.5 text-right">INSS 7%</th>
                        <th className="px-2.5 py-1.5 text-right">IRPS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {payrollSummary.items.map((it) => (
                        <tr key={it.employee_code}>
                          <td className="px-2.5 py-1.5 font-medium">
                            {it.employee_name}
                            {it.nuit ? ` (${it.nuit})` : ""}
                          </td>
                          <td className="px-2.5 py-1.5 text-muted-foreground">
                            {it.inss_number || "—"}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            {MT(it.inss_employee + it.inss_employer)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-semibold">
                            {MT(it.irps_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 3. Retenções na Fonte (Fornecedores & Rendas) */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    3. Retenções na Fonte — Serviços &amp; Rendas
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Prazo AT: Dia 20 do mês seguinte
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportStatePdf("retencoes")}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-[11px] font-semibold hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5 text-primary" /> PDF Retenções
                </button>
              </div>

              <div className="flex justify-between rounded-xl bg-primary/5 px-3 py-2.5 text-sm font-bold">
                <span>Total Retido ({fiscalSummary.withholdingExpenses.length} lanç.)</span>
                <span className="text-primary">{MT(fiscalSummary.retencaoTotal)}</span>
              </div>

              {fiscalSummary.withholdingExpenses.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhuma despesa com retenção na fonte (10% / 20%) registada neste mês.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-xl border border-border text-[11px]">
                  <table className="w-full text-left">
                    <thead className="bg-muted/40 sticky top-0 text-[10px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-1.5">Fornecedor</th>
                        <th className="px-2.5 py-1.5">NUIT</th>
                        <th className="px-2.5 py-1.5 text-right">Taxa</th>
                        <th className="px-2.5 py-1.5 text-right">Retido</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {fiscalSummary.withholdingExpenses.map((e) => (
                        <tr key={e.id}>
                          <td className="px-2.5 py-1.5 font-medium">{e.supplier_name}</td>
                          <td className="px-2.5 py-1.5 text-muted-foreground">
                            {e.supplier_nuit || "—"}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">{e.retencao_rate}%</td>
                          <td className="px-2.5 py-1.5 text-right font-semibold">
                            {MT(e.retencao_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 4. Declaração Trimestral ISPC (Modelo 30) */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    4. ISPC Trimestral — 3% (Base Modelo 30 · {fiscalSummary.quarter}º Trimestre)
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Regime Simplificado (em alternativa ao regime normal do IVA)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportStatePdf("ispc_modelo_30")}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-[11px] font-semibold hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5 text-primary" /> PDF ISPC
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    Volume Tributável ISPC ({PT_MONTHS[periodMonth - 1]})
                  </span>
                  <span className="font-semibold">{MT(fiscalSummary.ispcMonthSales)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">ISPC Estimado do Mês (3%)</span>
                  <span className="font-semibold">{MT(fiscalSummary.ispcMonthTax)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    Volume Acumulado no {fiscalSummary.quarter}º Trimestre (
                    {fiscalSummary.ispcQuarterDocs.length} doc.)
                  </span>
                  <span className="font-semibold">{MT(fiscalSummary.ispcQuarterVolume)}</span>
                </div>
                <div className="flex justify-between rounded-xl bg-primary/5 px-3 py-2.5 text-sm font-bold">
                  <span>(=) ISPC Trimestral (Modelo 30)</span>
                  <span className="text-primary">{MT(fiscalSummary.ispcQuarterTax)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

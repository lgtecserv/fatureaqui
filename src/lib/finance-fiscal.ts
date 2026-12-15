import type { Company, PayrollFiscalSummary } from "@/types";
import { MT } from "@/lib/format";
import { saveBlobDownload, saveJsPdfDownload } from "@/lib/native-download";
import { normalizePdfLatinText } from "@/lib/vector-pdf-utils";
import {
  FINANCE_CATEGORY_LABELS,
  PT_MONTHS,
  computeMozFiscalSummary,
  getMozFiscalDeadlines,
  getQuarterForMonth,
  getQuarterMonths,
  type ExpenseCategoryBreakdown,
  type FiscalReportKind,
  type MozFiscalDeadline,
  type MozFiscalSummary,
} from "./finance-fiscal-core";

export {
  FINANCE_CATEGORY_LABELS,
  PT_MONTHS,
  computeMozFiscalSummary,
  getMozFiscalDeadlines,
  getQuarterForMonth,
  getQuarterMonths,
  type ExpenseCategoryBreakdown,
  type FiscalReportKind,
  type MozFiscalDeadline,
  type MozFiscalSummary,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export async function exportMozStateTaxPackPdf(params: {
  company: Company;
  summary: MozFiscalSummary;
  payrollSummary?: PayrollFiscalSummary | null;
  reportKind?: FiscalReportKind;
}): Promise<boolean> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const { company, summary, payrollSummary, reportKind = "completo" } = params;
  const pdf = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const margin = 14;
  const pageW = 210;
  const pageH = 297;
  const contentW = pageW - margin * 2;
  const periodLabel = `${PT_MONTHS[summary.month - 1]} ${summary.year}`;

  const titleByKind: Record<FiscalReportKind, string> = {
    completo: "DOSSIER FISCAL MENSAL — ESTADO MOÇAMBICANO (AT & INSS)",
    iva_modelo_a: "MAPA DE APURAMENTO MENSAL DE IVA (BASE MODELO A — AT)",
    irps_inss: "MAPA CONSOLIDADO DE IRPS (AT) & REMUNERAÇÕES INSS",
    ispc_modelo_30: `APURAMENTO TRIMESTRAL ISPC — 3% (BASE MODELO 30 · ${summary.quarter}º TRIM.)`,
    retencoes: "MAPA MENSAL DE RETENÇÕES NA FONTE (SERVIÇOS & RENDAS)",
  };

  let y = 14;
  const drawHeader = () => {
    pdf.setFillColor(217, 83, 30);
    pdf.rect(0, 0, pageW, 27, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13.5);
    pdf.setTextColor(255, 255, 255);
    pdf.text(normalizePdfLatinText(company.name || "Empresa"), margin, 11);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(
      normalizePdfLatinText(
        `NUIT: ${company.nuit || "N/D"}  |  ${company.city || company.address || "Moçambique"}`,
      ),
      margin,
      18,
    );

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.text(normalizePdfLatinText(titleByKind[reportKind]), pageW - margin, 11, {
      align: "right",
    });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(normalizePdfLatinText(`Período de Competência: ${periodLabel}`), pageW - margin, 18, {
      align: "right",
    });
    y = 35;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      pdf.addPage();
      y = 18;
    }
  };

  const drawSectionTitle = (label: string) => {
    ensureSpace(14);
    pdf.setFillColor(255, 245, 238);
    pdf.roundedRect(margin, y, contentW, 7.5, 1.5, 1.5, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.setTextColor(154, 52, 18);
    pdf.text(normalizePdfLatinText(label), margin + 3, y + 5.1);
    y += 10.5;
  };

  const drawKVRow = (label: string, val: string, bold = false) => {
    ensureSpace(7);
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(8.8);
    pdf.setTextColor(30, 41, 59);
    pdf.text(normalizePdfLatinText(label), margin + 2, y);
    pdf.text(normalizePdfLatinText(val), pageW - margin - 2, y, { align: "right" });
    pdf.setDrawColor(241, 245, 249);
    pdf.line(margin, y + 1.8, pageW - margin, y + 1.8);
    y += 6.2;
  };

  drawHeader();

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(226, 232, 240);
  pdf.roundedRect(margin, y, contentW, 12, 2, 2, "FD");
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7.6);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    normalizePdfLatinText(
      "Documento auxiliar gerado automaticamente no FatureAqui com base nas faturas emitidas, notas de crédito, despesas e folha salarial. Validar com o contabilista certificado antes da submissão oficial no Portal da AT / INSS.",
    ),
    margin + 3,
    y + 4.8,
    { maxWidth: contentW - 6 },
  );
  y += 16;

  if (reportKind === "completo" || reportKind === "iva_modelo_a") {
    drawSectionTitle("1. APURAMENTO MENSAL DE IVA (BASE MODELO A — AT)");
    drawKVRow(
      `Vendas & Prestações Tributáveis (${summary.salesCount} doc. VD/FT/ND — Base Tributável)`,
      MT(summary.salesSubtotal),
    );
    drawKVRow("IVA Liquidado nas Vendas (16% / taxas aplicadas)", MT(summary.ivaLiquidadoGross));
    drawKVRow(
      `(-) Regularizações por Notas de Crédito (${summary.creditNotesCount} NC)`,
      `- ${MT(summary.ivaRegularizadoNC)}`,
    );
    drawKVRow("(=) IVA Liquidado Líquido do Período", MT(summary.ivaLiquidadoNet), true);
    drawKVRow(
      `(-) IVA Dedutível / Suportado nas Compras e Despesas (${summary.monthExpenses.filter((e) => e.has_iva).length} doc.)`,
      `- ${MT(summary.ivaDedutivel)}`,
    );
    drawKVRow(
      summary.ivaPayable > 0
        ? "(=) IVA A ENTREGAR AO ESTADO (AT até ao último dia do mês seguinte)"
        : "(=) CRÉDITO DE IVA A REPORTAR PARA O PERÍODO SEGUINTE",
      summary.ivaPayable > 0 ? MT(summary.ivaPayable) : MT(summary.ivaCredit),
      true,
    );
    y += 3;
  }

  if (reportKind === "completo" || reportKind === "irps_inss") {
    drawSectionTitle("2. SEGURANÇA SOCIAL (INSS) & IRPS SOBRE RENDIMENTOS DE TRABALHO");
    drawKVRow(
      "Colaboradores processados na folha salarial",
      summary.payrollHasRun ? `${summary.payrollEmployeeCount} colaborador(es)` : "Folha ainda não gerada no RH",
    );
    drawKVRow("Massa Salarial Bruta Tributável", MT(summary.payrollTotalGross));
    drawKVRow("INSS Trabalhador (3% retido — entrega até dia 10)", MT(summary.inssEmployee));
    drawKVRow("INSS Entidade Empregadora (4% encargo — entrega até dia 10)", MT(summary.inssEmployer));
    drawKVRow("(=) TOTAL GUIA INSS A PAGAR (7% — PRAZO DIA 10)", MT(summary.inssTotal), true);
    drawKVRow("(=) TOTAL IRPS RETIDO NOS SALÁRIOS (AT — PRAZO DIA 20)", MT(summary.irpsTotal), true);

    if (payrollSummary?.nominative_shared && payrollSummary.items.length > 0) {
      ensureSpace(16);
      y += 2;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8);
      pdf.setTextColor(71, 85, 105);
      pdf.text("Detalhe Nominativo Autorizado pelo RH (INSS & IRPS):", margin + 2, y);
      y += 5;

      for (const row of payrollSummary.items) {
        ensureSpace(7);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7.8);
        pdf.setTextColor(30, 41, 59);
        const left = `${row.employee_code} · ${row.employee_name} (NUIT: ${row.nuit || "-"} | INSS: ${row.inss_number || "-"})`;
        const right = `Bruto: ${MT(row.gross_salary)} | INSS: ${MT(row.inss_employee + row.inss_employer)} | IRPS: ${MT(row.irps_amount)}`;
        pdf.text(normalizePdfLatinText(left), margin + 2, y, { maxWidth: 85 });
        pdf.text(normalizePdfLatinText(right), pageW - margin - 2, y, { align: "right" });
        y += 5.5;
      }
    } else if (summary.payrollHasRun) {
      ensureSpace(9);
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(7.8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        normalizePdfLatinText(
          "Nota de Sigilo: Apenas os totais agregados constam neste mapa. A listagem nominativa depende de autorização do Perfil de RH.",
        ),
        margin + 2,
        y,
      );
      y += 6;
    }
    y += 3;
  }

  if (reportKind === "completo" || reportKind === "retencoes") {
    drawSectionTitle("3. RETENÇÕES NA FONTE A FORNECEDORES & RENDAS (PRAZO DIA 20)");
    drawKVRow(
      `Despesas com Retenção Aplicada (${summary.withholdingExpenses.length} lançamento(s))`,
      MT(summary.retencaoTotal),
      true,
    );
    for (const exp of summary.withholdingExpenses.slice(0, 35)) {
      ensureSpace(7);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.8);
      pdf.setTextColor(30, 41, 59);
      pdf.text(
        normalizePdfLatinText(
          `${exp.expense_date} · ${exp.supplier_name} (NUIT: ${exp.supplier_nuit || "-"})`,
        ),
        margin + 2,
        y,
      );
      pdf.text(
        normalizePdfLatinText(`Taxa ${exp.retencao_rate}% · Retido: ${MT(exp.retencao_amount)}`),
        pageW - margin - 2,
        y,
        { align: "right" },
      );
      y += 5.3;
    }
    y += 3;
  }

  if (reportKind === "completo" || reportKind === "ispc_modelo_30") {
    drawSectionTitle(`4. APURAMENTO ISPC — 3% (REGIME SIMPLIFICADO · ${summary.quarter}º TRIMESTRE)`);
    drawKVRow("Volume de Negócios ISPC no Mês Selecionado", MT(summary.ispcMonthSales));
    drawKVRow("ISPC Estimado no Mês (3%)", MT(summary.ispcMonthTax));
    drawKVRow(
      `Volume Acumulado ISPC no ${summary.quarter}º Trimestre (${summary.ispcQuarterDocs.length} doc.)`,
      MT(summary.ispcQuarterVolume),
    );
    drawKVRow(
      `(=) ISPC TRIMESTRAL A DECLARAR (BASE MODELO 30)`,
      MT(summary.ispcQuarterTax),
      true,
    );
  }

  const slug = (company.name || "Empresa").replace(/[^\w-]+/g, "_");
  const filename = `Mapa_Fiscal_${reportKind}_${slug}_${summary.year}-${pad2(summary.month)}.pdf`;
  return saveJsPdfDownload(pdf, filename);
}

export async function exportMozStateTaxPackExcel(params: {
  company: Company;
  summary: MozFiscalSummary;
  payrollSummary?: PayrollFiscalSummary | null;
}): Promise<boolean> {
  const XLSX = await import("xlsx");
  const { company, summary, payrollSummary } = params;
  const wb = XLSX.utils.book_new();
  const periodLabel = `${PT_MONTHS[summary.month - 1]} ${summary.year}`;
  const deadlines = getMozFiscalDeadlines(summary);

  const resumoRows: unknown[][] = [
    ["FatureAqui — Mapa Fiscal para o Estado Moçambicano (AT & INSS)"],
    ["Empresa:", company.name, "NUIT:", company.nuit || "N/D", "Competência:", periodLabel],
    [],
    ["OBRIGAÇÃO / IMPOSTO", "ENTIDADE", "PRAZO LEGAL", "BASE / NOTA", "VALOR APURADO (MZN)"],
    [
      "IVA Liquidado nas Vendas (VD/FT/ND - NC)",
      "AT",
      "-",
      `${summary.salesCount} vendas / ${summary.creditNotesCount} NC`,
      summary.ivaLiquidadoNet,
    ],
    [
      "(-) IVA Dedutível nas Despesas",
      "AT",
      "-",
      `${summary.monthExpenses.filter((e) => e.has_iva).length} despesas com IVA`,
      summary.ivaDedutivel,
    ],
    [
      summary.ivaPayable > 0 ? "IVA a Entregar (Modelo A)" : "Crédito de IVA a Reportar",
      "AT",
      deadlines.find((d) => d.id === "iva")?.dueLabel || "",
      "Último dia do mês seguinte",
      summary.ivaPayable > 0 ? summary.ivaPayable : summary.ivaCredit,
    ],
    [
      "ISPC Trimestral (3% - Modelo 30)",
      "AT",
      deadlines.find((d) => d.id === "ispc")?.dueLabel || "",
      `${summary.quarter}º Trimestre (Base: ${summary.ispcQuarterVolume} MZN)`,
      summary.ispcQuarterTax,
    ],
    [
      "INSS Total (3% Trabalhador + 4% Entidade)",
      "INSS",
      deadlines.find((d) => d.id === "inss")?.dueLabel || "",
      `${summary.payrollEmployeeCount} colaboradores (Bruto: ${summary.payrollTotalGross})`,
      summary.inssTotal,
    ],
    [
      "IRPS Trabalho Dependente",
      "AT",
      deadlines.find((d) => d.id === "irps-ret")?.dueLabel || "",
      "Retenção em salários",
      summary.irpsTotal,
    ],
    [
      "Retenções na Fonte (Fornecedores & Rendas)",
      "AT",
      deadlines.find((d) => d.id === "irps-ret")?.dueLabel || "",
      `${summary.withholdingExpenses.length} faturas/recibos`,
      summary.retencaoTotal,
    ],
    [],
    ["TOTAL ESTIMADO A PAGAR AO ESTADO (MÊS)", "", "", "", summary.totalStateTaxesPayable],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoRows), "Resumo Fiscal");

  const salesHeaders = [
    "Data",
    "Tipo",
    "Número",
    "Cliente",
    "NUIT Cliente",
    "Subtotal (MZN)",
    "IVA (MZN)",
    "ISPC (MZN)",
    "Total (MZN)",
    "Estado",
  ];
  const salesRows = [...summary.monthSalesDocs, ...summary.monthCreditDocs].map((d) => [
    d.date,
    d.type,
    d.number,
    d.client_company || d.client_name,
    d.client_nuit || "",
    d.type === "NC" ? -Number(d.subtotal || 0) : Number(d.subtotal || 0),
    d.type === "NC" ? -Number(d.total_iva || 0) : Number(d.total_iva || 0),
    d.has_ispc ? (d.type === "NC" ? -Number(d.total_ispc || 0) : Number(d.total_ispc || 0)) : 0,
    d.type === "NC" ? -Number(d.total || 0) : Number(d.total || 0),
    d.status,
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([salesHeaders, ...salesRows]),
    "IVA Vendas e NC",
  );

  const expHeaders = [
    "Data",
    "Fornecedor",
    "NUIT",
    "Nº Fatura",
    "Categoria",
    "Descrição",
    "Subtotal (MZN)",
    "IVA %",
    "IVA Dedutível (MZN)",
    "Retenção %",
    "Retenção (MZN)",
    "Total Líquido (MZN)",
    "Estado",
  ];
  const expRows = summary.monthExpenses.map((e) => [
    e.expense_date,
    e.supplier_name,
    e.supplier_nuit || "",
    e.invoice_number || "",
    FINANCE_CATEGORY_LABELS[e.category] || e.category,
    e.description,
    Number(e.subtotal_amount || 0),
    e.has_iva ? Number(e.iva_rate || 16) : 0,
    e.has_iva ? Number(e.iva_amount || 0) : 0,
    e.has_retencao ? Number(e.retencao_rate || 0) : 0,
    e.has_retencao ? Number(e.retencao_amount || 0) : 0,
    Number(e.total_amount || 0),
    e.status,
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([expHeaders, ...expRows]),
    "Despesas e IVA Dedutível",
  );

  const retHeaders = [
    "Data",
    "Fornecedor / Prestador",
    "NUIT",
    "Nº Fatura",
    "Base Tributável (MZN)",
    "Taxa Retenção (%)",
    "Valor Retido (MZN)",
  ];
  const retRows = summary.withholdingExpenses.map((e) => [
    e.expense_date,
    e.supplier_name,
    e.supplier_nuit || "",
    e.invoice_number || "",
    Number(e.subtotal_amount || 0),
    Number(e.retencao_rate || 0),
    Number(e.retencao_amount || 0),
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([retHeaders, ...retRows]),
    "Retenções na Fonte",
  );

  const payrollRows: unknown[][] = [
    [
      "Regime de Privacidade:",
      payrollSummary?.nominative_shared
        ? "Listagem Nominativa Autorizada pelo RH"
        : "Totais Agregados (Sigilo RH Ativo)",
    ],
    ["Colaboradores:", summary.payrollEmployeeCount, "Massa Salarial Bruta:", summary.payrollTotalGross],
    [
      "INSS 3% (Trab.):",
      summary.inssEmployee,
      "INSS 4% (Ent.):",
      summary.inssEmployer,
      "INSS Total (7%):",
      summary.inssTotal,
    ],
    ["IRPS Retido:", summary.irpsTotal],
    [],
  ];
  if (payrollSummary?.nominative_shared && payrollSummary.items.length > 0) {
    payrollRows.push([
      "Código",
      "Nome",
      "NUIT",
      "INSS Nº",
      "Salário Bruto",
      "INSS Trab (3%)",
      "INSS Ent (4%)",
      "IRPS",
      "Salário Líquido",
    ]);
    for (const item of payrollSummary.items) {
      payrollRows.push([
        item.employee_code,
        item.employee_name,
        item.nuit || "",
        item.inss_number || "",
        item.gross_salary,
        item.inss_employee,
        item.inss_employer,
        item.irps_amount,
        item.net_salary,
      ]);
    }
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(payrollRows), "INSS e IRPS");

  const outArray = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([outArray], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const slug = (company.name || "Empresa").replace(/[^\w-]+/g, "_");
  await saveBlobDownload(
    blob,
    `Mapas_Fiscais_${slug}_${summary.year}-${pad2(summary.month)}.xlsx`,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  return true;
}

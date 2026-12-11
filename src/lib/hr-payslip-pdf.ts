import type { Company, HrEmployee, HrPayrollItem, HrPayrollRun } from "@/types";
import { MT } from "@/lib/format";
import { saveJsPdfDownload } from "@/lib/native-download";
import { normalizePdfLatinText } from "@/lib/vector-pdf-utils";

const PT_MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export async function exportEmployeePayslipPdf(params: {
  company: Company;
  employee?: HrEmployee | null;
  run: HrPayrollRun;
  item: HrPayrollItem;
}): Promise<boolean> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const pdf = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const { company, employee, run, item } = params;

  const monthLabel = PT_MONTHS[(run.period_month || 1) - 1] || String(run.period_month);
  const margin = 16;
  const pageW = 210;
  const contentW = pageW - margin * 2;

  // Header band
  pdf.setFillColor(2, 102, 77);
  pdf.rect(0, 0, pageW, 28, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.setTextColor(255, 255, 255);
  pdf.text(normalizePdfLatinText(company.name || "Empresa"), margin, 12);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(
    normalizePdfLatinText(`NUIT: ${company.nuit || "-"}   |   ${company.city || company.address || "Moçambique"}`),
    margin,
    19,
  );

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.text("RECIBO DE VENCIMENTO", pageW - margin, 13, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  pdf.text(normalizePdfLatinText(`${monthLabel} de ${run.period_year}`), pageW - margin, 20, {
    align: "right",
  });

  // Collaborator Details Card
  let y = 38;
  pdf.setDrawColor(226, 232, 240);
  pdf.setFillColor(248, 250, 252);
  pdf.roundedRect(margin, y, contentW, 28, 3, 3, "FD");

  pdf.setTextColor(15, 23, 42);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10.5);
  pdf.text(normalizePdfLatinText(`${item.employee_name} (${item.employee_code})`), margin + 4, y + 8);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    normalizePdfLatinText(`Cargo: ${employee?.job_title || "-"}   |   Departamento: ${employee?.department || "-"}`),
    margin + 4,
    y + 15,
  );
  pdf.text(
    normalizePdfLatinText(
      `NUIT: ${employee?.nuit || "-"}   |   INSS: ${employee?.inss_number || "-"}   |   Pagamento: ${item.payment_method || "-"}${item.account_number ? ` (${item.account_number})` : ""}`,
    ),
    margin + 4,
    y + 22,
  );

  // Earnings & Deductions Table
  y += 38;
  pdf.setFillColor(241, 245, 249);
  pdf.rect(margin, y, contentW, 8, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text("Descrição / Rubrica", margin + 3, y + 5.5);
  pdf.text("Abonos", margin + 125, y + 5.5, { align: "right" });
  pdf.text("Descontos", pageW - margin - 3, y + 5.5, { align: "right" });

  const lines: Array<{ label: string; earn?: number; deduct?: number }> = [
    { label: "Salário Base Mensal", earn: item.base_salary },
    { label: "Subsídios e Ajudas de Custo", earn: item.allowances },
    ...(item.overtime_bonus > 0
      ? [{ label: "Horas Extras / Bónus de Desempenho", earn: item.overtime_bonus }]
      : []),
    ...(item.deductions > 0
      ? [{ label: "Faltas / Outros Descontos", deduct: item.deductions }]
      : []),
    { label: "Contribuição INSS (3% Trabalhador)", deduct: item.inss_employee },
    { label: "IRPS (Retenção na Fonte)", deduct: item.irps_amount },
  ];

  y += 8;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  for (const line of lines) {
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, y + 8, pageW - margin, y + 8);
    pdf.setTextColor(30, 41, 59);
    pdf.text(normalizePdfLatinText(line.label), margin + 3, y + 5.5);
    if (line.earn !== undefined) {
      pdf.text(normalizePdfLatinText(MT(line.earn)), margin + 125, y + 5.5, { align: "right" });
    }
    if (line.deduct !== undefined) {
      pdf.setTextColor(185, 28, 28);
      pdf.text(`- ${normalizePdfLatinText(MT(line.deduct))}`, pageW - margin - 3, y + 5.5, {
        align: "right",
      });
    }
    y += 8;
  }

  // Summary Block
  y += 8;
  pdf.setFillColor(236, 253, 245);
  pdf.setDrawColor(16, 185, 129);
  pdf.roundedRect(margin, y, contentW, 24, 3, 3, "FD");

  pdf.setTextColor(6, 78, 59);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(normalizePdfLatinText(`Total Ilíquido (Bruto): ${MT(item.gross_salary)}`), margin + 5, y + 8);
  pdf.text(
    normalizePdfLatinText(`INSS Entidade Patronal (4%): ${MT(item.inss_employer)}`),
    margin + 5,
    y + 15,
  );

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.text("VALOR LÍQUIDO A RECEBER", pageW - margin - 5, y + 9, { align: "right" });
  pdf.setFontSize(14);
  pdf.text(normalizePdfLatinText(MT(item.net_salary)), pageW - margin - 5, y + 18, {
    align: "right",
  });

  // Signatures
  y += 45;
  pdf.setDrawColor(148, 163, 184);
  pdf.line(margin, y, margin + 70, y);
  pdf.line(pageW - margin - 70, y, pageW - margin, y);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text("A Entidade Empregadora / RH", margin + 35, y + 5, { align: "center" });
  pdf.text("O Colaborador (Assinatura)", pageW - margin - 35, y + 5, { align: "center" });

  pdf.setFontSize(7.5);
  pdf.setTextColor(148, 163, 184);
  pdf.text(
    normalizePdfLatinText(`Processado via FatureAqui RH · ${new Date().toLocaleDateString("pt-PT")}`),
    margin,
    285,
  );

  const safeCode = item.employee_code.replace(/[^\w\-]+/g, "_");
  return saveJsPdfDownload(
    pdf,
    `Recibo_Salario_${safeCode}_${run.period_year}_${String(run.period_month).padStart(2, "0")}.pdf`,
  );
}

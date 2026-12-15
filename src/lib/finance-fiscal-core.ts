import type {
  Document,
  FinanceExpense,
  FinanceExpenseCategory,
  PayrollFiscalSummary,
} from "../types/index.ts";

export const PT_MONTHS = [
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

export const FINANCE_CATEGORY_LABELS: Record<FinanceExpenseCategory, string> = {
  compras_mercadoria: "Compras & Mercadoria",
  servicos_terceiros: "Serviços de Terceiros",
  renda: "Rendas & Arrendamento",
  agua_energia: "Água & Energia",
  telecomunicacoes: "Telecomunicações & Internet",
  combustivel: "Combustível & Frota",
  impostos_taxas: "Impostos & Taxas",
  manutencao: "Manutenção & Equipamentos",
  outros: "Outras Despesas",
};

export type FiscalReportKind =
  | "completo"
  | "iva_modelo_a"
  | "irps_inss"
  | "ispc_modelo_30"
  | "retencoes";

export interface MozFiscalDeadline {
  id: string;
  entity: "INSS" | "AT";
  title: string;
  obligation: string;
  dueDateIso: string;
  dueLabel: string;
  amount: number;
  note: string;
  status: "pendente" | "vencido" | "credito" | "informativo";
}

export interface ExpenseCategoryBreakdown {
  category: FinanceExpenseCategory;
  label: string;
  count: number;
  subtotal: number;
  ivaAmount: number;
  retencaoAmount: number;
  totalAmount: number;
}

export interface MozFiscalSummary {
  year: number;
  month: number;
  quarter: number;
  salesCount: number;
  salesSubtotal: number;
  salesGross: number;
  cashReceivedTotal: number;
  pendingInvoicesTotal: number;
  ivaLiquidadoGross: number;
  creditNotesCount: number;
  creditNotesTotal: number;
  ivaRegularizadoNC: number;
  ivaLiquidadoNet: number;
  expensesCount: number;
  expensesPaidTotal: number;
  expensesPendingTotal: number;
  expensesSubtotal: number;
  expensesTotal: number;
  ivaDedutivel: number;
  retencaoTotal: number;
  ivaSaldo: number;
  ivaPayable: number;
  ivaCredit: number;
  ispcMonthSales: number;
  ispcMonthTax: number;
  ispcQuarterVolume: number;
  ispcQuarterTax: number;
  payrollHasRun: boolean;
  payrollEmployeeCount: number;
  payrollTotalGross: number;
  inssEmployee: number;
  inssEmployer: number;
  inssTotal: number;
  irpsTotal: number;
  operatingResultEstimate: number;
  totalStateTaxesPayable: number;
  expensesByCategory: ExpenseCategoryBreakdown[];
  monthSalesDocs: Document[];
  monthCreditDocs: Document[];
  monthExpenses: FinanceExpense[];
  withholdingExpenses: FinanceExpense[];
  ispcQuarterDocs: Document[];
}

export function fmtMzCurrency(v: number): string {
  return new Intl.NumberFormat("pt-MZ", {
    style: "currency",
    currency: "MZN",
    currencyDisplay: "code",
    minimumFractionDigits: 2,
  })
    .format(Number(v || 0))
    .replace("MZN", "MT");
}

export function getQuarterForMonth(month: number): number {
  return Math.floor((Math.max(1, Math.min(12, month)) - 1) / 3) + 1;
}

export function getQuarterMonths(quarter: number): number[] {
  const start = (Math.max(1, Math.min(4, quarter)) - 1) * 3 + 1;
  return [start, start + 1, start + 2];
}

function parseDocYearMonth(doc: Document): { year: number; month: number; dateIso: string } | null {
  const raw = String(doc.date || doc.created_at || "").trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    dateIso: raw,
  };
}

function parseExpenseYearMonth(exp: FinanceExpense): { year: number; month: number } | null {
  const raw = String(exp.expense_date || exp.created_at || "").trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})/.exec(raw);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) };
}

function isIssuedTaxDoc(doc: Document): boolean {
  return doc.status !== "cancelado" && doc.status !== "rascunho";
}

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function computeMozFiscalSummary(params: {
  documents: Document[];
  expenses: FinanceExpense[];
  year: number;
  month: number;
  payrollSummary?: PayrollFiscalSummary | null;
}): MozFiscalSummary {
  const { documents, expenses, year, month, payrollSummary } = params;
  const quarter = getQuarterForMonth(month);
  const quarterMonths = new Set(getQuarterMonths(quarter));

  let salesCount = 0;
  let salesSubtotal = 0;
  let salesGross = 0;
  let cashReceivedTotal = 0;
  let pendingInvoicesTotal = 0;
  let ivaLiquidadoGross = 0;

  let creditNotesCount = 0;
  let creditNotesSubtotal = 0;
  let creditNotesTotal = 0;
  let ivaRegularizadoNC = 0;

  let ispcMonthSalesGross = 0;
  let ispcMonthTaxGross = 0;
  let ispcMonthNcBase = 0;
  let ispcMonthNcTax = 0;

  let ispcQuarterSalesGross = 0;
  let ispcQuarterTaxGross = 0;
  let ispcQuarterNcBase = 0;
  let ispcQuarterNcTax = 0;

  const monthSalesDocs: Document[] = [];
  const monthCreditDocs: Document[] = [];
  const ispcQuarterDocs: Document[] = [];

  for (const doc of documents) {
    if (!isIssuedTaxDoc(doc)) continue;
    const ym = parseDocYearMonth(doc);
    if (!ym || ym.year !== year) continue;

    const inSelectedMonth = ym.month === month;
    const inSelectedQuarter = quarterMonths.has(ym.month);

    if (doc.type === "FT" && doc.status !== "pago") {
      pendingInvoicesTotal += Number(doc.total || 0);
    }

    if (inSelectedMonth) {
      if (doc.type === "VD") {
        cashReceivedTotal += Number(doc.total || 0);
      } else if (doc.type === "RC") {
        cashReceivedTotal += Number(doc.amount_paid ?? doc.total ?? 0);
      }

      if (doc.type === "VD" || doc.type === "FT" || doc.type === "ND") {
        salesCount += 1;
        salesSubtotal += Number(doc.subtotal || 0);
        salesGross += Number(doc.total || 0);
        ivaLiquidadoGross += Number(doc.total_iva || 0);
        monthSalesDocs.push(doc);

        if (doc.has_ispc) {
          ispcMonthSalesGross += Number(doc.subtotal || doc.total || 0);
          ispcMonthTaxGross += Number(doc.total_ispc || 0);
        }
      } else if (doc.type === "NC") {
        creditNotesCount += 1;
        creditNotesSubtotal += Number(doc.subtotal || doc.adjustment_value || doc.total || 0);
        creditNotesTotal += Number(doc.total || doc.adjustment_value || 0);
        ivaRegularizadoNC += Number(doc.total_iva || 0);
        monthCreditDocs.push(doc);

        if (doc.has_ispc) {
          ispcMonthNcBase += Number(doc.subtotal || doc.total || 0);
          ispcMonthNcTax += Number(doc.total_ispc || 0);
        }
      }
    }

    if (inSelectedQuarter && doc.has_ispc) {
      if (doc.type === "VD" || doc.type === "FT" || doc.type === "ND") {
        ispcQuarterSalesGross += Number(doc.subtotal || doc.total || 0);
        ispcQuarterTaxGross += Number(doc.total_ispc || 0);
        ispcQuarterDocs.push(doc);
      } else if (doc.type === "NC") {
        ispcQuarterNcBase += Number(doc.subtotal || doc.total || 0);
        ispcQuarterNcTax += Number(doc.total_ispc || 0);
        ispcQuarterDocs.push(doc);
      }
    }
  }

  const ivaLiquidadoNet = round2(Math.max(0, ivaLiquidadoGross - ivaRegularizadoNC));
  const ispcMonthSales = round2(Math.max(0, ispcMonthSalesGross - ispcMonthNcBase));
  const ispcMonthTax = round2(Math.max(0, ispcMonthTaxGross - ispcMonthNcTax));
  const ispcQuarterVolume = round2(Math.max(0, ispcQuarterSalesGross - ispcQuarterNcBase));
  const ispcQuarterTax = round2(Math.max(0, ispcQuarterTaxGross - ispcQuarterNcTax));

  const monthExpenses: FinanceExpense[] = [];
  const withholdingExpenses: FinanceExpense[] = [];
  const catMap = new Map<FinanceExpenseCategory, ExpenseCategoryBreakdown>();

  let expensesPaidTotal = 0;
  let expensesPendingTotal = 0;
  let expensesSubtotal = 0;
  let expensesTotal = 0;
  let ivaDedutivel = 0;
  let retencaoTotal = 0;

  for (const exp of expenses) {
    const ym = parseExpenseYearMonth(exp);
    if (!ym || ym.year !== year || ym.month !== month) continue;

    monthExpenses.push(exp);
    const sub = Number(exp.subtotal_amount || 0);
    const tot = Number(exp.total_amount || 0);
    const iva = exp.has_iva ? Number(exp.iva_amount || 0) : 0;
    const ret = exp.has_retencao ? Number(exp.retencao_amount || 0) : 0;

    expensesSubtotal += sub;
    expensesTotal += tot;
    ivaDedutivel += iva;
    retencaoTotal += ret;

    if (exp.status === "pago") expensesPaidTotal += tot;
    else expensesPendingTotal += tot;

    if (exp.has_retencao && ret > 0) {
      withholdingExpenses.push(exp);
    }

    const cat = (exp.category || "outros") as FinanceExpenseCategory;
    const cur = catMap.get(cat) || {
      category: cat,
      label: FINANCE_CATEGORY_LABELS[cat] || "Outras Despesas",
      count: 0,
      subtotal: 0,
      ivaAmount: 0,
      retencaoAmount: 0,
      totalAmount: 0,
    };
    cur.count += 1;
    cur.subtotal = round2(cur.subtotal + sub);
    cur.ivaAmount = round2(cur.ivaAmount + iva);
    cur.retencaoAmount = round2(cur.retencaoAmount + ret);
    cur.totalAmount = round2(cur.totalAmount + tot);
    catMap.set(cat, cur);
  }

  const ivaSaldo = round2(ivaLiquidadoNet - ivaDedutivel);
  const ivaPayable = round2(Math.max(0, ivaSaldo));
  const ivaCredit = round2(Math.max(0, -ivaSaldo));

  const payrollHasRun = Boolean(payrollSummary?.has_run);
  const payrollEmployeeCount = Number(payrollSummary?.employee_count || 0);
  const payrollTotalGross = round2(Number(payrollSummary?.total_gross || 0));
  const inssEmployee = round2(Number(payrollSummary?.total_inss_employee || 0));
  const inssEmployer = round2(Number(payrollSummary?.total_inss_employer || 0));
  const inssTotal = round2(inssEmployee + inssEmployer);
  const irpsTotal = round2(Number(payrollSummary?.total_irps || 0));

  const netSales = Math.max(0, round2(salesSubtotal - creditNotesSubtotal));
  const operatingResultEstimate = round2(
    netSales - expensesSubtotal - payrollTotalGross - inssEmployer,
  );
  const totalStateTaxesPayable = round2(
    ivaPayable + ispcMonthTax + retencaoTotal + irpsTotal + inssTotal,
  );

  const expensesByCategory = Array.from(catMap.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount,
  );

  return {
    year,
    month,
    quarter,
    salesCount,
    salesSubtotal: round2(salesSubtotal),
    salesGross: round2(salesGross),
    cashReceivedTotal: round2(cashReceivedTotal),
    pendingInvoicesTotal: round2(pendingInvoicesTotal),
    ivaLiquidadoGross: round2(ivaLiquidadoGross),
    creditNotesCount,
    creditNotesTotal: round2(creditNotesTotal),
    ivaRegularizadoNC: round2(ivaRegularizadoNC),
    ivaLiquidadoNet,
    expensesCount: monthExpenses.length,
    expensesPaidTotal: round2(expensesPaidTotal),
    expensesPendingTotal: round2(expensesPendingTotal),
    expensesSubtotal: round2(expensesSubtotal),
    expensesTotal: round2(expensesTotal),
    ivaDedutivel: round2(ivaDedutivel),
    retencaoTotal: round2(retencaoTotal),
    ivaSaldo,
    ivaPayable,
    ivaCredit,
    ispcMonthSales,
    ispcMonthTax,
    ispcQuarterVolume,
    ispcQuarterTax,
    payrollHasRun,
    payrollEmployeeCount,
    payrollTotalGross,
    inssEmployee,
    inssEmployer,
    inssTotal,
    irpsTotal,
    operatingResultEstimate,
    totalStateTaxesPayable,
    expensesByCategory,
    monthSalesDocs,
    monthCreditDocs,
    monthExpenses,
    withholdingExpenses,
    ispcQuarterDocs,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getMozFiscalDeadlines(
  summary: MozFiscalSummary,
  todayIso = new Date().toISOString().slice(0, 10),
): MozFiscalDeadline[] {
  const { year, month, quarter } = summary;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextLastDay = lastDayOfMonth(nextYear, nextMonth);

  const inssDue = `${nextYear}-${pad2(nextMonth)}-10`;
  const irpsDue = `${nextYear}-${pad2(nextMonth)}-20`;
  const ivaDue = `${nextYear}-${pad2(nextMonth)}-${pad2(nextLastDay)}`;

  const ispcDueMap: Record<number, { y: number; m: number; d: number; label: string }> = {
    1: { y: year, m: 4, d: 30, label: `30 Abr ${year}` },
    2: { y: year, m: 7, d: 31, label: `31 Jul ${year}` },
    3: { y: year, m: 10, d: 31, label: `31 Out ${year}` },
    4: { y: year + 1, m: 1, d: 31, label: `31 Jan ${year + 1}` },
  };
  const qDue = ispcDueMap[quarter] || ispcDueMap[1];
  const ispcDue = `${qDue.y}-${pad2(qDue.m)}-${pad2(qDue.d)}`;

  const nextMonthShort = (PT_MONTHS[nextMonth - 1] || "").slice(0, 3);
  const compLabel = `${PT_MONTHS[month - 1]} ${year}`;

  const deadlineStatus = (due: string, amt: number, allowCredit = false): MozFiscalDeadline["status"] => {
    if (allowCredit && summary.ivaCredit > 0) return "credito";
    if (amt <= 0) return "informativo";
    return due < todayIso ? "vencido" : "pendente";
  };

  return [
    {
      id: "inss",
      entity: "INSS",
      title: "Folha de Remunerações & Guia INSS (7%)",
      obligation: `Segurança Social de ${compLabel} (3% Trabalhador + 4% Entidade)`,
      dueDateIso: inssDue,
      dueLabel: `10 ${nextMonthShort} ${nextYear}`,
      amount: summary.inssTotal,
      note: summary.payrollHasRun
        ? `${summary.payrollEmployeeCount} colaborador(es) processado(s) no RH.`
        : "Processar folha salarial no RH para apurar automaticamente.",
      status: deadlineStatus(inssDue, summary.inssTotal),
    },
    {
      id: "irps-ret",
      entity: "AT",
      title: "Declaração IRPS & Retenções na Fonte",
      obligation: `IRPS Trabalho Dependente (${fmtMzCurrency(summary.irpsTotal)}) + Retenções Fornecedores (${fmtMzCurrency(summary.retencaoTotal)})`,
      dueDateIso: irpsDue,
      dueLabel: `20 ${nextMonthShort} ${nextYear}`,
      amount: round2(summary.irpsTotal + summary.retencaoTotal),
      note: "Entrega obrigatória até dia 20 do mês seguinte às Autoridades Tributárias.",
      status: deadlineStatus(irpsDue, summary.irpsTotal + summary.retencaoTotal),
    },
    {
      id: "iva",
      entity: "AT",
      title: "Declaração Periódica do IVA (Modelo A)",
      obligation: `IVA Liquidado (${fmtMzCurrency(summary.ivaLiquidadoNet)}) - IVA Dedutível (${fmtMzCurrency(summary.ivaDedutivel)})`,
      dueDateIso: ivaDue,
      dueLabel: `${nextLastDay} ${nextMonthShort} ${nextYear}`,
      amount: summary.ivaPayable,
      note:
        summary.ivaCredit > 0
          ? `Crédito de IVA a reportar: ${fmtMzCurrency(summary.ivaCredit)}. Submeter Modelo A mesmo com crédito.`
          : "Entrega até ao último dia do mês seguinte no Portal e-Declaração (AT).",
      status: deadlineStatus(ivaDue, summary.ivaPayable, true),
    },
    {
      id: "ispc",
      entity: "AT",
      title: `Declaração Trimestral ISPC (Modelo 30 · ${quarter}º Trim.)`,
      obligation: `Imposto Simplificado para Pequenos Contribuintes (3% sobre ${fmtMzCurrency(summary.ispcQuarterVolume)})`,
      dueDateIso: ispcDue,
      dueLabel: qDue.label,
      amount: summary.ispcQuarterTax,
      note: "Aplicável se a empresa optar pelo regime simplificado ISPC em vez do IVA.",
      status: deadlineStatus(ispcDue, summary.ispcQuarterTax),
    },
  ];
}

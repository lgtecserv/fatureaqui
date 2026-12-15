import assert from "node:assert/strict";
import test from "node:test";
import { computeMozFiscalSummary, getMozFiscalDeadlines } from "./finance-fiscal-core.ts";
import type { Document, FinanceExpense, PayrollFiscalSummary } from "../types/index.ts";

function makeDoc(overrides: Partial<Document>): Document {
  return {
    id: overrides.id || "doc-1",
    company_id: "comp-1",
    type: "FT",
    number: "FT 2026/1",
    sequence: 1,
    year: 2026,
    status: "emitido",
    date: "2026-02-15",
    time: "10:00",
    client_name: "Cliente Teste",
    client_company: "Cliente Lda",
    client_nuit: "400123456",
    client_phone: "",
    client_email: "",
    client_address: "",
    subtotal: 0,
    total_discount: 0,
    total_iva: 0,
    total_ispc: 0,
    total: 0,
    has_iva: true,
    has_ispc: false,
    observations: null,
    payment_terms: null,
    payment_method: "transferencia",
    amount_received: null,
    change: null,
    due_date: null,
    payment_deadline: null,
    expected_payment: null,
    invoice_number: null,
    invoice_date: null,
    amount_paid: null,
    payment_date: null,
    reference_invoice: null,
    reference_date: null,
    reason: null,
    adjustment_value: null,
    validity: null,
    delivery_deadline: null,
    commercial_terms: null,
    origin: null,
    destination: null,
    driver: null,
    vehicle_plate: null,
    expected_delivery: null,
    created_at: "2026-02-15T10:00:00Z",
    updated_at: "2026-02-15T10:00:00Z",
    ...overrides,
  };
}

function makeExpense(overrides: Partial<FinanceExpense>): FinanceExpense {
  return {
    id: overrides.id || "exp-1",
    company_id: "comp-1",
    user_id: "user-1",
    supplier_id: null,
    supplier_name: "Fornecedor Moz",
    supplier_nuit: "400999888",
    invoice_number: "FAT-99",
    expense_date: "2026-02-10",
    category: "servicos_terceiros",
    description: "Consultoria técnica",
    subtotal_amount: 10000,
    has_iva: true,
    iva_rate: 16,
    iva_amount: 1600,
    has_retencao: true,
    retencao_rate: 20,
    retencao_amount: 2000,
    total_amount: 9600,
    payment_method: "transferencia",
    status: "pago",
    notes: null,
    created_at: "2026-02-10T10:00:00Z",
    ...overrides,
  };
}

test("computes IVA Modelo A with NC credit abatement and Deductible input VAT", () => {
  const docs: Document[] = [
    makeDoc({
      id: "d1",
      type: "FT",
      subtotal: 100000,
      total_iva: 16000,
      total: 116000,
      status: "emitido",
    }),
    makeDoc({
      id: "d2",
      type: "VD",
      subtotal: 50000,
      total_iva: 8000,
      total: 58000,
      status: "pago",
    }),
    // Cancelled doc MUST be ignored
    makeDoc({
      id: "d-cancel",
      type: "FT",
      subtotal: 900000,
      total_iva: 144000,
      total: 1044000,
      status: "cancelado",
    }),
    // Credit Note abates IVA Liquidado
    makeDoc({
      id: "d-nc",
      type: "NC",
      subtotal: 20000,
      total_iva: 3200,
      total: 23200,
      status: "emitido",
    }),
  ];

  const expenses: FinanceExpense[] = [
    makeExpense({
      id: "e1",
      subtotal_amount: 25000,
      has_iva: true,
      iva_amount: 4000,
      has_retencao: true,
      retencao_rate: 20,
      retencao_amount: 5000,
      total_amount: 24000,
    }),
  ];

  const payroll: PayrollFiscalSummary = {
    has_run: true,
    nominative_shared: false,
    employee_count: 4,
    total_gross: 80000,
    total_inss_employee: 2400,
    total_inss_employer: 3200,
    total_irps: 6500,
    total_net: 71100,
    status: "fechado",
    items: [],
  };

  const s = computeMozFiscalSummary({
    documents: docs,
    expenses,
    year: 2026,
    month: 2,
    payrollSummary: payroll,
  });

  // 16000 + 8000 = 24000 gross liquidado - 3200 NC = 20800 net liquidado
  assert.equal(s.ivaLiquidadoGross, 24000);
  assert.equal(s.ivaRegularizadoNC, 3200);
  assert.equal(s.ivaLiquidadoNet, 20800);
  assert.equal(s.ivaDedutivel, 4000);
  assert.equal(s.ivaPayable, 16800);
  assert.equal(s.ivaCredit, 0);
  assert.equal(s.retencaoTotal, 5000);
  assert.equal(s.inssTotal, 5600);
  assert.equal(s.irpsTotal, 6500);
  assert.equal(s.totalStateTaxesPayable, 16800 + 5000 + 5600 + 6500);

  const deadlines = getMozFiscalDeadlines(s, "2026-03-05");
  assert.equal(deadlines.find((d) => d.id === "inss")?.dueDateIso, "2026-03-10");
  assert.equal(deadlines.find((d) => d.id === "irps-ret")?.dueDateIso, "2026-03-20");
  assert.equal(deadlines.find((d) => d.id === "iva")?.dueDateIso, "2026-03-31");
  assert.equal(deadlines.find((d) => d.id === "ispc")?.dueDateIso, "2026-04-30");
});

test("computes VAT credit to carry forward & Q1 quarterly ISPC 3%", () => {
  const docs: Document[] = [
    makeDoc({
      id: "ispc-jan",
      date: "2026-01-12",
      type: "VD",
      subtotal: 100000,
      has_iva: false,
      total_iva: 0,
      has_ispc: true,
      total_ispc: 3000,
      total: 103000,
      status: "pago",
    }),
    makeDoc({
      id: "ispc-mar",
      date: "2026-03-18",
      type: "FT",
      subtotal: 200000,
      has_iva: false,
      total_iva: 0,
      has_ispc: true,
      total_ispc: 6000,
      total: 206000,
      status: "emitido",
    }),
  ];

  const expenses: FinanceExpense[] = [
    makeExpense({
      id: "e-big-mar",
      expense_date: "2026-03-10",
      subtotal_amount: 50000,
      has_iva: true,
      iva_amount: 8000,
      has_retencao: false,
      retencao_amount: 0,
      total_amount: 58000,
    }),
  ];

  const s = computeMozFiscalSummary({
    documents: docs,
    expenses,
    year: 2026,
    month: 3,
  });

  assert.equal(s.ivaPayable, 0);
  assert.equal(s.ivaCredit, 8000);
  assert.equal(s.quarter, 1);
  assert.equal(s.ispcMonthTax, 6000);
  assert.equal(s.ispcQuarterVolume, 300000);
  assert.equal(s.ispcQuarterTax, 9000);
});

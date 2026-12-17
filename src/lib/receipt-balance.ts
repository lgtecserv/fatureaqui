export interface ReceiptBalanceCalculation {
  netInvoiceTotal: number;
  previousPaid: number;
  openBalanceBefore: number;
  paidNow: number;
  remainingAfter: number;
  isPartialPayment: boolean;
  isFullSettlement: boolean;
  isValid: boolean;
  errorReason: string | null;
}

export interface DocumentTotalsBreakdown {
  subtotal: number;
  totalDiscount: number;
  taxableBase: number;
  totalIva: number;
  totalIspc: number;
  total: number;
}

function round2(v: number): number {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

export function parseCurrencyInput(raw: string | number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  }
  const cleaned = String(raw || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/MT|MZN/gi, "")
    .replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function computeLinkedReceiptState(params: {
  netInvoiceTotal: number;
  previousPaid: number;
  paymentInput: string | number;
}): ReceiptBalanceCalculation {
  const netInvoiceTotal = round2(Math.max(0, params.netInvoiceTotal));
  const previousPaid = round2(Math.max(0, params.previousPaid));
  const openBalanceBefore = round2(Math.max(0, netInvoiceTotal - previousPaid));
  const paidNow = round2(parseCurrencyInput(params.paymentInput));

  if (openBalanceBefore <= 0.01) {
    return {
      netInvoiceTotal,
      previousPaid,
      openBalanceBefore: 0,
      paidNow,
      remainingAfter: 0,
      isPartialPayment: false,
      isFullSettlement: false,
      isValid: false,
      errorReason: "Esta fatura já se encontra totalmente liquidada (saldo restante 0,00 MT).",
    };
  }

  if (paidNow <= 0) {
    return {
      netInvoiceTotal,
      previousPaid,
      openBalanceBefore,
      paidNow: 0,
      remainingAfter: openBalanceBefore,
      isPartialPayment: false,
      isFullSettlement: false,
      isValid: false,
      errorReason: "Indique o valor pago pelo cliente neste recibo (superior a 0 MT).",
    };
  }

  if (paidNow > openBalanceBefore + 0.01) {
    return {
      netInvoiceTotal,
      previousPaid,
      openBalanceBefore,
      paidNow,
      remainingAfter: 0,
      isPartialPayment: false,
      isFullSettlement: false,
      isValid: false,
      errorReason: `O valor pago ultrapassa o saldo em aberto da fatura (${openBalanceBefore.toFixed(2)} MT).`,
    };
  }

  const clampedPaid = Math.min(paidNow, openBalanceBefore);
  const rawRemaining = round2(Math.max(0, openBalanceBefore - clampedPaid));
  const isFullSettlement = rawRemaining <= 0.01;
  const remainingAfter = isFullSettlement ? 0 : rawRemaining;

  return {
    netInvoiceTotal,
    previousPaid,
    openBalanceBefore,
    paidNow: round2(clampedPaid),
    remainingAfter,
    isPartialPayment: !isFullSettlement,
    isFullSettlement,
    isValid: true,
    errorReason: null,
  };
}

export function scaleTotalsForPartialReceipt(params: {
  fullTotals: DocumentTotalsBreakdown;
  paidNow: number;
}): DocumentTotalsBreakdown {
  const { fullTotals } = params;
  const paidNow = round2(Math.max(0, params.paidNow));
  if (fullTotals.total <= 0.01) {
    return {
      subtotal: paidNow,
      totalDiscount: 0,
      taxableBase: paidNow,
      totalIva: 0,
      totalIspc: 0,
      total: paidNow,
    };
  }
  const ratio = Math.min(1, Math.max(0, paidNow / fullTotals.total));
  if (ratio >= 0.9999 && Math.abs(paidNow - fullTotals.total) <= 0.01) {
    return fullTotals;
  }

  const subtotal = round2(fullTotals.subtotal * ratio);
  const totalDiscount = round2(fullTotals.totalDiscount * ratio);
  const taxableBase = round2(Math.max(0, subtotal - totalDiscount));
  const totalIspc = round2(fullTotals.totalIspc * ratio);
  // Compute IVA as remainder to guarantee exact sum === paidNow without 0.01 rounding drift
  const totalIva =
    fullTotals.totalIva > 0 ? round2(Math.max(0, paidNow - taxableBase - totalIspc)) : 0;

  return {
    subtotal,
    totalDiscount,
    taxableBase,
    totalIva,
    totalIspc,
    total: paidNow,
  };
}

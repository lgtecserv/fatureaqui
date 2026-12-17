import assert from "node:assert/strict";
import test from "node:test";
import {
  computeLinkedReceiptState,
  scaleTotalsForPartialReceipt,
} from "./receipt-balance.ts";

test("computes partial receipt installment and saved remaining balance accurately", () => {
  const first = computeLinkedReceiptState({
    netInvoiceTotal: 10000,
    previousPaid: 0,
    paymentInput: "4000",
  });
  assert.equal(first.isValid, true);
  assert.equal(first.openBalanceBefore, 10000);
  assert.equal(first.paidNow, 4000);
  assert.equal(first.remainingAfter, 6000);
  assert.equal(first.isPartialPayment, true);
  assert.equal(first.isFullSettlement, false);

  const second = computeLinkedReceiptState({
    netInvoiceTotal: 10000,
    previousPaid: 4000,
    paymentInput: "6000",
  });
  assert.equal(second.isValid, true);
  assert.equal(second.openBalanceBefore, 6000);
  assert.equal(second.paidNow, 6000);
  assert.equal(second.remainingAfter, 0);
  assert.equal(second.isPartialPayment, false);
  assert.equal(second.isFullSettlement, true);
});

test("rejects overpayment beyond open balance and settles zero remaining properly", () => {
  const over = computeLinkedReceiptState({
    netInvoiceTotal: 10000,
    previousPaid: 4000,
    paymentInput: "7500",
  });
  assert.equal(over.isValid, false);
  assert.match(over.errorReason || "", /ultrapassa/);

  const alreadyPaid = computeLinkedReceiptState({
    netInvoiceTotal: 10000,
    previousPaid: 10000,
    paymentInput: "100",
  });
  assert.equal(alreadyPaid.isValid, false);
});

test("scales subtotal and VAT proportionally so total matches partial payment exactly", () => {
  const scaled = scaleTotalsForPartialReceipt({
    fullTotals: {
      subtotal: 10000,
      totalDiscount: 0,
      taxableBase: 10000,
      totalIva: 1600,
      totalIspc: 0,
      total: 11600,
    },
    paidNow: 5800,
  });
  assert.equal(scaled.total, 5800);
  assert.equal(scaled.subtotal, 5000);
  assert.equal(scaled.totalIva, 800);
});

import type { InvoiceLanguage } from "@/lib/invoice-translations";
import type { TemplateProps } from "./types";

function MT(val: number) {
  return (
    new Intl.NumberFormat("pt-MZ", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val || 0) + " MT"
  );
}

interface ReceiptBalanceSummaryProps {
  documentData: TemplateProps["documentData"];
  language?: InvoiceLanguage;
  bordered?: boolean;
}

export function ReceiptBalanceSummary({
  documentData,
  language = "pt",
  bordered = false,
}: ReceiptBalanceSummaryProps) {
  if (
    documentData.type !== "RC" ||
    !documentData.reference_invoice ||
    documentData.referenced_invoice_total === undefined ||
    documentData.referenced_invoice_total === null
  ) {
    return null;
  }

  const invTotal = Number(documentData.referenced_invoice_total) || 0;
  const prevPaid = Number(documentData.previous_paid_amount) || 0;
  const paidNow = Number(documentData.amount_paid) || 0;
  const remaining = Math.max(0, Number(documentData.remaining_balance ?? 0) || 0);
  const isSettled = remaining <= 0.01;

  const labels =
    language === "en"
      ? {
          title: `Payment Summary (${documentData.reference_invoice})`,
          invTotal: "Invoice Total",
          prevPaid: "Previously Paid",
          paidNow: "Paid on This Receipt",
          remaining: "Remaining Balance",
          settled: "Settled",
        }
      : {
          title: `Resumo da Liquidação (${documentData.reference_invoice})`,
          invTotal: "Total da Fatura",
          prevPaid: "Pago Anteriormente",
          paidNow: "Pago Neste Recibo",
          remaining: "Remanescente em Aberto",
          settled: "Liquidado",
        };

  return (
    <div
      className={
        bordered
          ? "mt-3 border border-gray-900 bg-gray-50 p-2.5 text-[11px] space-y-1"
          : "mt-3 rounded-lg border border-gray-200 bg-gray-50/90 p-2.5 text-[11px] space-y-1"
      }
    >
      <div className="font-bold uppercase tracking-wider text-[10px] text-gray-800 border-b border-gray-200 pb-1 mb-1">
        {labels.title}
      </div>
      <div className="flex justify-between text-gray-600">
        <span>{labels.invTotal}:</span>
        <span className="font-semibold text-gray-900">{MT(invTotal)}</span>
      </div>
      {prevPaid > 0.01 && (
        <div className="flex justify-between text-gray-600">
          <span>{labels.prevPaid}:</span>
          <span className="font-semibold text-gray-900">{MT(prevPaid)}</span>
        </div>
      )}
      <div className="flex justify-between text-gray-700">
        <span>{labels.paidNow}:</span>
        <span className="font-bold text-gray-900">{MT(paidNow)}</span>
      </div>
      <div className="flex justify-between pt-1 border-t border-gray-200">
        <span className="font-bold text-gray-900">{labels.remaining}:</span>
        <span
          className={`font-black ${isSettled ? "text-emerald-700" : "text-amber-700"}`}
        >
          {MT(remaining)}
          {isSettled ? ` (${labels.settled})` : ""}
        </span>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Receipt, Repeat, X } from "lucide-react";
import { toast } from "sonner";

import { MT } from "@/lib/format";
import { toLocalIsoDate } from "@/lib/utils/financialMetrics";
import {
  RECURRENCE_LABELS,
  SCHEDULE_PAYMENT_METHODS,
  formatDatePt,
  liquidatePaymentSchedule,
} from "@/lib/payment-schedules";
import type { Company, PaymentSchedule, PaymentScheduleMethod } from "@/types";

interface LiquidateScheduleModalProps {
  schedule: PaymentSchedule | null;
  company: Company | null;
  onClose: () => void;
  onCompleted?: () => void;
}

export function LiquidateScheduleModal({
  schedule,
  company,
  onClose,
  onCompleted,
}: LiquidateScheduleModalProps) {
  const queryClient = useQueryClient();
  const [paidAmount, setPaidAmount] = useState("");
  const [paidDate, setPaidDate] = useState(() => toLocalIsoDate());
  const [paymentMethod, setPaymentMethod] = useState<PaymentScheduleMethod>("mpesa");
  const [accountDetails, setAccountDetails] = useState("");
  const [issueLinkedReceipt, setIssueLinkedReceipt] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!schedule) return;
    setPaidAmount(String(schedule.amount));
    setPaidDate(toLocalIsoDate());
    setPaymentMethod(schedule.payment_method);
    setAccountDetails(schedule.payment_account_details || "");
    setIssueLinkedReceipt(Boolean(schedule.document_id && schedule.direction === "receivable"));
  }, [schedule]);

  if (!schedule || !company) return null;

  const hasLinkedInvoice = Boolean(schedule.document_id && schedule.direction === "receivable");

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = parseFloat(paidAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Indique o valor efetivamente pago/recebido.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await liquidatePaymentSchedule({
        schedule,
        company,
        paidAmount: numericAmount,
        paidDate,
        paymentMethod,
        paymentAccountDetails: accountDetails,
        issueLinkedReceipt,
      });

      const details: string[] = [];
      if (res.receiptNumber) {
        details.push(`Recibo ${res.receiptNumber} emitido`);
      }
      if (res.nextDueDate) {
        details.push(`próximo ciclo agendado para ${formatDatePt(res.nextDueDate)}`);
      }

      toast.success(
        details.length > 0
          ? `Pagamento confirmado (${details.join(" · ")})!`
          : "Pagamento confirmado como liquidado!",
      );

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payment_schedules"] }),
        queryClient.invalidateQueries({ queryKey: ["documents"] }),
      ]);
      onCompleted?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao liquidar pagamento.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-extrabold text-foreground">Confirmar Pagamento</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              <strong>{schedule.counterparty_name}</strong> · {schedule.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="space-y-4">
          <div className="rounded-2xl bg-muted/40 p-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              Valor previsto ({formatDatePt(schedule.due_date)}):
            </span>
            <span className="font-extrabold tabular text-foreground">{MT(schedule.amount)}</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                Valor Pago (MT) *
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold tabular text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                Data do Pagamento *
              </label>
              <input
                type="date"
                required
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Como foi efetuado
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentScheduleMethod)}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              {Object.entries(SCHEDULE_PAYMENT_METHODS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Referência / Transação (opcional)
            </label>
            <input
              type="text"
              value={accountDetails}
              onChange={(e) => setAccountDetails(e.target.value)}
              placeholder="Ex: Ref. M-Pesa BKA123456"
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          {hasLinkedInvoice && (
            <label className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-primary-soft/30 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={issueLinkedReceipt}
                onChange={(e) => setIssueLinkedReceipt(e.target.checked)}
                className="mt-0.5 rounded border-primary text-primary focus:ring-primary"
              />
              <div className="text-xs">
                <div className="font-bold text-primary flex items-center gap-1">
                  <Receipt className="h-3.5 w-3.5" /> Emitir Recibo (RC) automaticamente
                </div>
                <p className="text-muted-foreground mt-0.5">
                  Cria o Recibo oficial e atualiza a Fatura associada como Paga ou Parcial.
                </p>
              </div>
            </label>
          )}

          {schedule.is_recurring && schedule.recurrence_interval && (
            <div className="flex items-center gap-2 rounded-2xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <Repeat className="h-4 w-4 text-primary shrink-0" />
              <span>
                Pagamento recorrente ({RECURRENCE_LABELS[schedule.recurrence_interval]}): o próximo
                mês será criado automaticamente.
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Confirmar Liquidado
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

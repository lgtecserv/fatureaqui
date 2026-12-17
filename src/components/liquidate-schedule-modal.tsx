import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Loader2, Receipt, Repeat, X } from "lucide-react";
import { toast } from "sonner";

import { MT } from "@/lib/format";
import { toLocalIsoDate } from "@/lib/utils/financialMetrics";
import {
  RECURRENCE_LABELS,
  SCHEDULE_PAYMENT_METHODS,
  formatDatePt,
  getScheduleRemainingAmount,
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
    const remaining = getScheduleRemainingAmount(schedule);
    setPaidAmount(String(remaining > 0 ? remaining : schedule.amount));
    setPaidDate(toLocalIsoDate());
    setPaymentMethod(schedule.payment_method);
    setAccountDetails(schedule.payment_account_details || "");
    setIssueLinkedReceipt(Boolean(schedule.document_id && schedule.direction === "receivable"));
  }, [schedule]);

  if (!schedule || !company || typeof document === "undefined") return null;

  const hasLinkedInvoice = Boolean(schedule.document_id && schedule.direction === "receivable");
  const alreadyPaid = Math.max(0, Number(schedule.paid_amount) || 0);
  const remainingBefore = getScheduleRemainingAmount(schedule);
  const parsedPayNow = Number.isFinite(parseFloat(paidAmount)) ? parseFloat(paidAmount) : 0;
  const isExceeding = parsedPayNow > remainingBefore + 0.01;
  const projectedRemaining =
    parsedPayNow > 0 && !isExceeding
      ? Math.max(0, Math.round((remainingBefore - parsedPayNow + Number.EPSILON) * 100) / 100)
      : remainingBefore;
  const isPartialEntry = parsedPayNow > 0 && !isExceeding && projectedRemaining > 0.01;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = parseFloat(paidAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Indique o valor efetivamente pago/recebido.");
      return;
    }
    if (numericAmount > remainingBefore + 0.01) {
      toast.error(
        `O valor não pode ultrapassar o saldo pendente de ${MT(remainingBefore)}.`,
      );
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
      if (res.isPartial) {
        details.push(`restam ${MT(res.remainingAfter)} pendentes`);
      }
      if (res.nextDueDate) {
        details.push(`próximo ciclo agendado para ${formatDatePt(res.nextDueDate)}`);
      }

      toast.success(
        res.isPartial
          ? `Pagamento parcial registado (${details.join(" · ")})!`
          : details.length > 0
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

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex w-full max-w-md max-h-[84dvh] flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-border bg-card shadow-2xl">
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-border bg-card px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-foreground">
              Confirmar Pagamento
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              <strong className="text-foreground">{schedule.counterparty_name}</strong> ·{" "}
              {schedule.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="shrink-0 grid h-8 w-8 place-items-center rounded-full border border-border/70 bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
            <div className="rounded-2xl bg-muted/40 p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Valor previsto ({formatDatePt(schedule.due_date)}):
                </span>
                <span className="font-bold tabular text-foreground">{MT(schedule.amount)}</span>
              </div>
              {alreadyPaid > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Já pago anteriormente:</span>
                  <span className="font-bold tabular text-primary">− {MT(alreadyPaid)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
                <span className="font-bold text-foreground">Saldo pendente atual:</span>
                <span className="font-extrabold tabular text-foreground">{MT(remainingBefore)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Valor Pago Agora (MT) *
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  max={remainingBefore}
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className={`h-10 w-full min-w-0 rounded-xl border bg-background px-3 text-sm font-bold tabular text-foreground focus:outline-none ${
                    isExceeding
                      ? "border-destructive focus:border-destructive"
                      : "border-border focus:border-primary"
                  }`}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Data do Pagamento *
                </label>
                <input
                  type="date"
                  required
                  value={paidDate}
                  onChange={(e) => setPaidDate(e.target.value)}
                  className="h-10 w-full min-w-0 appearance-none rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            {isExceeding && (
              <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  O valor digitado ultrapassa o saldo pendente de <strong>{MT(remainingBefore)}</strong>.
                </span>
              </div>
            )}

            {isPartialEntry && (
              <div className="flex items-start gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  <strong>Pagamento parcial:</strong> após este registo, permanecerão{" "}
                  <strong>{MT(projectedRemaining)}</strong> pendentes nesta{" "}
                  {schedule.direction === "receivable" ? "cobrança" : "despesa"}.
                </span>
              </div>
            )}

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

            {isExceeding && (
              <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  O valor digitado ultrapassa o saldo pendente de <strong>{MT(remainingBefore)}</strong>.
                </span>
              </div>
            )}

            {isPartialEntry && (
              <div className="flex items-start gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  <strong>Pagamento parcial:</strong> após este registo, permanecerão{" "}
                  <strong>{MT(projectedRemaining)}</strong> pendentes nesta{" "}
                  {schedule.direction === "receivable" ? "cobrança" : "despesa"}.
                </span>
              </div>
            )}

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
                    <Receipt className="h-3.5 w-3.5 shrink-0" /> Emitir Recibo (RC) automaticamente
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
                  Pagamento recorrente ({RECURRENCE_LABELS[schedule.recurrence_interval]}): o
                  próximo ciclo será criado automaticamente.
                </span>
              </div>
            )}
          </div>

          <div className="shrink-0 flex items-center justify-end gap-2 border-t border-border bg-card/95 px-4 py-3 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-border bg-background px-4 py-2 text-xs sm:text-sm font-semibold text-foreground hover:bg-muted transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || isExceeding}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-xs sm:text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60 transition"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {isPartialEntry ? "Confirmar Parcial" : "Confirmar Liquidado"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

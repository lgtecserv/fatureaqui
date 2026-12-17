import { parseIsoDateParts, toLocalIsoDate } from "./financialMetrics.ts";
import type {
  Company,
  PaymentRecurrenceInterval,
  PaymentSchedule,
  PaymentScheduleCategory,
  PaymentScheduleMethod,
  PaymentScheduleStatus,
} from "../../types";

export const SCHEDULE_PAYMENT_METHODS: Record<PaymentScheduleMethod, string> = {
  mpesa: "M-Pesa (Vodacom)",
  emola: "e-Mola (Movitel)",
  transferencia: "Transferência Bancária",
  numerario: "Numerário (Dinheiro)",
  cheque: "Cheque / Pos-datado",
  outro: "Outro método",
};

export const SCHEDULE_CATEGORIES: Record<PaymentScheduleCategory, string> = {
  fatura: "Fatura / Venda",
  fornecedor: "Fornecedor",
  renda: "Renda / Aluguer",
  salarios: "Salários & Equipa",
  impostos: "Impostos / AT / INSS",
  servicos: "Serviços & Energia / Net",
  geral: "Outro / Geral",
};

export const RECURRENCE_LABELS: Record<PaymentRecurrenceInterval, string> = {
  weekly: "Semanal",
  biweekly: "Quinzenal",
  monthly: "Mensal",
  quarterly: "Trimestral",
  yearly: "Anual",
};

export interface InstallmentPlanItem {
  installmentNumber: number;
  totalInstallments: number;
  dueDate: string;
  amount: number;
}

/**
 * Formats YYYY-MM-DD cleanly in dd/MM/yyyy without UTC drift.
 */
export function formatDatePt(isoDate?: string | null): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate || "—";
  const d = String(parts.day).padStart(2, "0");
  const m = String(parts.month + 1).padStart(2, "0");
  return `${d}/${m}/${parts.year}`;
}

/**
 * Computes day difference (dueDate - todayIso) in whole calendar days.
 * Positive = upcoming days left; 0 = due today; negative = overdue days.
 */
export function getDaysUntilDue(dueDate: string, referenceDate: Date = new Date()): number {
  const dueParts = parseIsoDateParts(dueDate);
  if (!dueParts) return 0;
  const refMid = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const dueMid = new Date(dueParts.year, dueParts.month, dueParts.day);
  return Math.round((dueMid.getTime() - refMid.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Resolves live status cleanly even before cron sweeps midnight transitions.
 */
export function getEffectiveScheduleStatus(
  schedule: Pick<PaymentSchedule, "status" | "due_date">,
  referenceDate: Date = new Date(),
): PaymentScheduleStatus {
  if (schedule.status === "paid" || schedule.status === "cancelled") {
    return schedule.status;
  }
  const todayIso = toLocalIsoDate(referenceDate);
  if (schedule.due_date < todayIso) {
    return "overdue";
  }
  return "pending";
}

/**
 * Returns the remaining open balance for a schedule entry (`amount - paid_amount`),
 * or 0 when already paid or cancelled.
 */
export function getScheduleRemainingAmount(
  schedule: Pick<PaymentSchedule, "amount" | "paid_amount" | "status">,
): number {
  if (schedule.status === "paid" || schedule.status === "cancelled") {
    return 0;
  }
  const total = Math.max(0, Number(schedule.amount) || 0);
  const paid = Math.max(0, Number(schedule.paid_amount) || 0);
  const remaining = Math.round((Math.max(0, total - paid) + Number.EPSILON) * 100) / 100;
  return remaining <= 0.01 ? 0 : remaining;
}

/**
 * True when a still-open schedule already has partial payment(s) recorded.
 */
export function isSchedulePartiallyPaid(
  schedule: Pick<PaymentSchedule, "amount" | "paid_amount" | "status">,
): boolean {
  if (schedule.status === "paid" || schedule.status === "cancelled") {
    return false;
  }
  const paid = Math.max(0, Number(schedule.paid_amount) || 0);
  return paid > 0.005 && getScheduleRemainingAmount(schedule) > 0.01;
}

/**
 * Advances a YYYY-MM-DD date cleanly by the recurrence interval,
 * clamping month-end days (e.g. Jan 31 -> Feb 28/29 -> Mar 31) via anchorDay.
 */
export function computeNextRecurrenceDate(
  currentIsoDate: string,
  interval: PaymentRecurrenceInterval,
  anchorDay?: number | null,
): string {
  const parts = parseIsoDateParts(currentIsoDate);
  if (!parts) return currentIsoDate;

  const targetDay = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : parts.day;

  if (interval === "weekly") {
    const next = new Date(parts.year, parts.month, parts.day + 7);
    return toLocalIsoDate(next);
  }
  if (interval === "biweekly") {
    const next = new Date(parts.year, parts.month, parts.day + 14);
    return toLocalIsoDate(next);
  }

  const monthsToAdd = interval === "monthly" ? 1 : interval === "quarterly" ? 3 : 12;
  const totalMonths = parts.year * 12 + parts.month + monthsToAdd;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = totalMonths % 12;
  const daysInMonth = new Date(nextYear, nextMonth + 1, 0).getDate();
  const clampedDay = Math.min(targetDay, daysInMonth);

  return toLocalIsoDate(new Date(nextYear, nextMonth, clampedDay));
}

/**
 * Generates an accurate installment schedule where cent rounding never drifts from totalAmount.
 */
export function buildInstallmentPlan(opts: {
  totalAmount: number;
  firstDueDate: string;
  count: number;
  interval: PaymentRecurrenceInterval;
}): InstallmentPlanItem[] {
  const count = Math.max(1, Math.min(36, Math.round(opts.count)));
  const totalCents = Math.max(1, Math.round(opts.totalAmount * 100));
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;
  const firstParts = parseIsoDateParts(opts.firstDueDate);
  const anchorDay = firstParts?.day ?? 1;

  const plan: InstallmentPlanItem[] = [];
  let cursorDate = opts.firstDueDate;

  for (let i = 1; i <= count; i++) {
    const cents = i === count ? baseCents + remainderCents : baseCents;
    plan.push({
      installmentNumber: i,
      totalInstallments: count,
      dueDate: cursorDate,
      amount: Number((cents / 100).toFixed(2)),
    });
    cursorDate = computeNextRecurrenceDate(cursorDate, opts.interval, anchorDay);
  }

  return plan;
}

/**
 * Suggests default payment account text from the company's settings.
 */
export function getDefaultCompanyAccountDetails(
  company:
    | Pick<
        Company,
        "name" | "mpesa_number" | "emola_number" | "bank_name" | "bank_account" | "bank_iban"
      >
    | null
    | undefined,
  method: PaymentScheduleMethod,
): string {
  if (!company) return "";
  if (method === "mpesa" && company.mpesa_number) {
    return `M-Pesa: ${company.mpesa_number} (${company.name})`;
  }
  if (method === "emola" && company.emola_number) {
    return `e-Mola: ${company.emola_number} (${company.name})`;
  }
  if (method === "transferencia") {
    const pieces = [
      company.bank_name ? `Banco: ${company.bank_name}` : "",
      company.bank_account ? `Conta: ${company.bank_account}` : "",
      company.bank_iban ? `NIB/IBAN: ${company.bank_iban}` : "",
    ].filter(Boolean);
    return pieces.join(" · ");
  }
  return "";
}

/**
 * Builds a clean Portuguese WhatsApp payment reminder message for receivables.
 */
export function buildWhatsAppReminderUrl(
  schedule: Pick<
    PaymentSchedule,
    | "counterparty_name"
    | "counterparty_phone"
    | "title"
    | "amount"
    | "paid_amount"
    | "status"
    | "due_date"
    | "payment_method"
    | "payment_account_details"
  >,
  company:
    | Pick<
        Company,
        "name" | "mpesa_number" | "emola_number" | "bank_name" | "bank_account" | "bank_iban"
      >
    | null
    | undefined,
): string | null {
  const rawPhone = (schedule.counterparty_phone || "").replace(/[^\d]/g, "");
  const phone = rawPhone.length === 9 && rawPhone.startsWith("8") ? `258${rawPhone}` : rawPhone;
  const remaining = getScheduleRemainingAmount(schedule);
  const isPartial = isSchedulePartiallyPaid(schedule);
  const amountFormatted = new Intl.NumberFormat("pt-MZ", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(remaining > 0 ? remaining : Number(schedule.amount) || 0);

  const methodText = SCHEDULE_PAYMENT_METHODS[schedule.payment_method] || schedule.payment_method;
  const accountInfo =
    schedule.payment_account_details ||
    getDefaultCompanyAccountDetails(company, schedule.payment_method);

  const lines = [
    `Olá *${schedule.counterparty_name}*,`,
    `Lembrete amigável referente a *${schedule.title}*:`,
    isPartial
      ? `• Valor remanescente pendente: *${amountFormatted} MT*`
      : `• Valor: *${amountFormatted} MT*`,
    `• Data prevista: *${formatDatePt(schedule.due_date)}*`,
    `• Método: *${methodText}*${accountInfo ? ` (${accountInfo})` : ""}`,
    company?.name ? `\nCom os melhores cumprimentos,\n*${company.name}*` : "",
  ].filter(Boolean);

  const encoded = encodeURIComponent(lines.join("\n"));
  if (!phone) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${phone}?text=${encoded}`;
}

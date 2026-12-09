import { supabase } from "@/lib/supabase";
import { parseIsoDateParts, toLocalIsoDate } from "@/lib/utils/financialMetrics";
import {
  RECURRENCE_LABELS,
  SCHEDULE_CATEGORIES,
  SCHEDULE_PAYMENT_METHODS,
  buildInstallmentPlan,
  buildWhatsAppReminderUrl,
  computeNextRecurrenceDate,
  formatDatePt,
  getDaysUntilDue,
  getDefaultCompanyAccountDetails,
  getEffectiveScheduleStatus,
} from "@/lib/utils/paymentScheduleMath";
import type {
  Company,
  Document,
  PaymentRecurrenceInterval,
  PaymentSchedule,
  PaymentScheduleCategory,
  PaymentScheduleDirection,
  PaymentScheduleMethod,
} from "@/types";

export {
  RECURRENCE_LABELS,
  SCHEDULE_CATEGORIES,
  SCHEDULE_PAYMENT_METHODS,
  buildInstallmentPlan,
  buildWhatsAppReminderUrl,
  computeNextRecurrenceDate,
  formatDatePt,
  getDaysUntilDue,
  getDefaultCompanyAccountDetails,
  getEffectiveScheduleStatus,
};
export type { InstallmentPlanItem } from "@/lib/utils/paymentScheduleMath";

export interface CreateScheduleInput {
  company: Company;
  userId: string;
  direction: PaymentScheduleDirection;
  counterpartyName: string;
  counterpartyPhone?: string | null;
  counterpartyEmail?: string | null;
  clientId?: string | null;
  supplierId?: string | null;
  documentId?: string | null;
  title: string;
  category: PaymentScheduleCategory;
  totalAmount: number;
  firstDueDate: string;
  paymentMethod: PaymentScheduleMethod;
  paymentAccountDetails?: string | null;
  notes?: string | null;
  mode: "single" | "installments" | "recurring";
  installmentCount?: number;
  recurrenceInterval?: PaymentRecurrenceInterval;
  remindDaysBefore: number[];
  remindOnOverdue: boolean;
}

/**
 * Inserts one schedule, N installments, or a recurring schedule seamlessly.
 */
export async function createPaymentScheduleEntries(input: CreateScheduleInput) {
  const firstParts = parseIsoDateParts(input.firstDueDate);
  const anchorDay = firstParts?.day ?? 1;
  const cleanDays = Array.from(new Set(input.remindDaysBefore)).sort((a, b) => b - a);

  if (input.mode === "installments" && (input.installmentCount ?? 1) > 1) {
    const groupId = crypto.randomUUID();
    const interval = input.recurrenceInterval || "monthly";
    const plan = buildInstallmentPlan({
      totalAmount: input.totalAmount,
      firstDueDate: input.firstDueDate,
      count: input.installmentCount || 2,
      interval,
    });

    const rows = plan.map((item) => ({
      company_id: input.company.id,
      user_id: input.userId,
      direction: input.direction,
      counterparty_name: input.counterpartyName.trim(),
      counterparty_phone: input.counterpartyPhone?.trim() || null,
      counterparty_email: input.counterpartyEmail?.trim() || null,
      client_id: input.clientId || null,
      supplier_id: input.supplierId || null,
      document_id: input.documentId || null,
      title: `${input.title.trim()} (${item.installmentNumber}/${item.totalInstallments})`,
      category: input.category,
      amount: item.amount,
      paid_amount: 0,
      currency: input.company.currency || "MZN",
      due_date: item.dueDate,
      installment_number: item.installmentNumber,
      total_installments: item.totalInstallments,
      installment_group_id: groupId,
      is_recurring: false,
      recurrence_interval: null,
      recurrence_day: null,
      payment_method: input.paymentMethod,
      payment_account_details: input.paymentAccountDetails?.trim() || null,
      notes: input.notes?.trim() || null,
      status: item.dueDate < toLocalIsoDate() ? "overdue" : "pending",
      remind_days_before: cleanDays,
      remind_on_overdue: input.remindOnOverdue,
    }));

    const { error } = await supabase.from("payment_schedules").insert(rows);
    if (error) throw error;
    return rows.length;
  }

  const isRecurring = input.mode === "recurring";
  const row = {
    company_id: input.company.id,
    user_id: input.userId,
    direction: input.direction,
    counterparty_name: input.counterpartyName.trim(),
    counterparty_phone: input.counterpartyPhone?.trim() || null,
    counterparty_email: input.counterpartyEmail?.trim() || null,
    client_id: input.clientId || null,
    supplier_id: input.supplierId || null,
    document_id: input.documentId || null,
    title: input.title.trim(),
    category: input.category,
    amount: Number(input.totalAmount.toFixed(2)),
    paid_amount: 0,
    currency: input.company.currency || "MZN",
    due_date: input.firstDueDate,
    installment_number: 1,
    total_installments: 1,
    installment_group_id: null,
    is_recurring: isRecurring,
    recurrence_interval: isRecurring ? input.recurrenceInterval || "monthly" : null,
    recurrence_day: isRecurring ? anchorDay : null,
    payment_method: input.paymentMethod,
    payment_account_details: input.paymentAccountDetails?.trim() || null,
    notes: input.notes?.trim() || null,
    status: input.firstDueDate < toLocalIsoDate() ? "overdue" : "pending",
    remind_days_before: cleanDays,
    remind_on_overdue: input.remindOnOverdue,
  };

  const { error } = await supabase.from("payment_schedules").insert(row);
  if (error) throw error;
  return 1;
}

export interface LiquidateScheduleInput {
  schedule: PaymentSchedule;
  company: Company;
  paidAmount: number;
  paidDate: string;
  paymentMethod: PaymentScheduleMethod;
  paymentAccountDetails?: string | null;
  issueLinkedReceipt: boolean;
}

/**
 * Marks a scheduled payment as paid, optionally issues an AT-sequential Receipt (RC)
 * & updates the linked Invoice (FT) status, and spawns the next cycle if recurring.
 */
export async function liquidatePaymentSchedule(input: LiquidateScheduleInput): Promise<{
  receiptNumber?: string;
  nextDueDate?: string;
}> {
  const { schedule, company } = input;
  if (schedule.status === "paid") {
    throw new Error("Este pagamento já foi liquidado anteriormente.");
  }
  const nowIso = new Date().toISOString();
  let createdReceiptId: string | null = null;
  let receiptNumber: string | undefined;
  let nextDueDate: string | undefined;

  // 1. Issue linked RC Receipt + synchronize FT balance if linked to an Invoice
  if (input.issueLinkedReceipt && schedule.direction === "receivable" && schedule.document_id) {
    const { data: linkedDoc, error: docFetchErr } = await supabase
      .from("documents")
      .select("*")
      .eq("id", schedule.document_id)
      .maybeSingle();

    if (docFetchErr) throw docFetchErr;

    if (linkedDoc && linkedDoc.type === "FT" && linkedDoc.status !== "cancelado") {
      const ftDoc = linkedDoc as Document;
      const paidYear = parseIsoDateParts(input.paidDate)?.year ?? new Date().getFullYear();

      const { data: lastRc } = await supabase
        .from("documents")
        .select("sequence")
        .eq("company_id", company.id)
        .eq("type", "RC")
        .eq("year", paidYear)
        .order("sequence", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextSeq = lastRc?.sequence ? Number(lastRc.sequence) + 1 : 1;
      receiptNumber = `RC ${paidYear}/${nextSeq}`;

      const taxMultiplier =
        1 +
        (ftDoc.has_iva ? (ftDoc.iva_rate ?? 16) / 100 : 0) +
        (ftDoc.has_ispc ? (ftDoc.ispc_rate ?? 3) / 100 : 0);
      const netBase = input.paidAmount / (taxMultiplier || 1);
      const rcIva = ftDoc.has_iva ? netBase * ((ftDoc.iva_rate ?? 16) / 100) : 0;
      const rcIspc = ftDoc.has_ispc ? netBase * ((ftDoc.ispc_rate ?? 3) / 100) : 0;

      const mappedDocMethod =
        input.paymentMethod === "numerario" ||
        input.paymentMethod === "mpesa" ||
        input.paymentMethod === "emola" ||
        input.paymentMethod === "transferencia"
          ? input.paymentMethod
          : "transferencia";

      const { data: createdRc, error: rcErr } = await supabase
        .from("documents")
        .insert({
          company_id: company.id,
          warehouse_id: null,
          type: "RC",
          number: receiptNumber,
          sequence: nextSeq,
          year: paidYear,
          status: "emitido",
          date: input.paidDate,
          time: new Date().toTimeString().split(" ")[0],
          client_name: ftDoc.client_name,
          client_company: ftDoc.client_company,
          client_nuit: ftDoc.client_nuit,
          client_phone: ftDoc.client_phone,
          client_email: ftDoc.client_email,
          client_address: ftDoc.client_address,
          subtotal: Number(netBase.toFixed(2)),
          total_discount: 0,
          total_iva: Number(rcIva.toFixed(2)),
          total_ispc: Number(rcIspc.toFixed(2)),
          total: Number(input.paidAmount.toFixed(2)),
          payment_method: mappedDocMethod,
          amount_paid: Number(input.paidAmount.toFixed(2)),
          payment_date: input.paidDate,
          reference_invoice: ftDoc.number,
          reference_date: ftDoc.date,
          observations: `Liquidado via ${SCHEDULE_PAYMENT_METHODS[input.paymentMethod]}${
            input.paymentAccountDetails ? ` (${input.paymentAccountDetails})` : ""
          }`,
          has_iva: Boolean(ftDoc.has_iva),
          has_ispc: Boolean(ftDoc.has_ispc),
          iva_rate: ftDoc.has_iva ? (ftDoc.iva_rate ?? 16) : 0,
          ispc_rate: ftDoc.has_ispc ? (ftDoc.ispc_rate ?? 3) : 0,
        })
        .select()
        .single();

      if (rcErr) throw rcErr;
      createdReceiptId = createdRc.id;

      await supabase.from("document_items").insert({
        document_id: createdRc.id,
        type: "servico",
        variant_id: null,
        description: `${schedule.title} · Ref. ${ftDoc.number}`,
        unit: "un",
        quantity: 1,
        unit_price: Number(netBase.toFixed(2)),
        iva_rate: ftDoc.has_iva ? (ftDoc.iva_rate ?? 16) : 0,
        discount_type: "percentagem",
        discount_value: 0,
        line_total: Number(netBase.toFixed(2)),
        order_index: 0,
      });

      // Compute cumulative paid vs FT net total (accounting for any NCs/NDs + previous RCs)
      const { data: relatedDocs } = await supabase
        .from("documents")
        .select("type, total, status")
        .eq("company_id", company.id)
        .eq("reference_invoice", ftDoc.number)
        .neq("status", "cancelado")
        .neq("status", "rascunho");

      let totalRcs = 0;
      let totalNcs = 0;
      let totalNds = 0;
      for (const rel of relatedDocs || []) {
        const val = Number(rel.total) || 0;
        if (rel.type === "RC") totalRcs += val;
        if (rel.type === "NC") totalNcs += val;
        if (rel.type === "ND") totalNds += val;
      }
      const netInvoiceTotal = Math.max(0, Number(ftDoc.total) + totalNds - totalNcs);
      const nextFtStatus = netInvoiceTotal - totalRcs <= 0.01 ? "pago" : "parcial";

      if (ftDoc.status !== nextFtStatus) {
        await supabase.from("documents").update({ status: nextFtStatus }).eq("id", ftDoc.id);
      }
    }
  }

  // 2. Mark current schedule row as paid
  const { error: updErr } = await supabase
    .from("payment_schedules")
    .update({
      status: "paid",
      paid_amount: Number(input.paidAmount.toFixed(2)),
      paid_date: input.paidDate,
      paid_at: nowIso,
      payment_method: input.paymentMethod,
      payment_account_details:
        input.paymentAccountDetails?.trim() || schedule.payment_account_details,
      receipt_document_id: createdReceiptId,
    })
    .eq("id", schedule.id);

  if (updErr) throw updErr;

  // 3. Auto-create next recurring entry if applicable
  if (schedule.is_recurring && schedule.recurrence_interval) {
    nextDueDate = computeNextRecurrenceDate(
      schedule.due_date,
      schedule.recurrence_interval,
      schedule.recurrence_day,
    );
    await supabase.from("payment_schedules").insert({
      company_id: schedule.company_id,
      user_id: schedule.user_id,
      direction: schedule.direction,
      counterparty_name: schedule.counterparty_name,
      counterparty_phone: schedule.counterparty_phone,
      counterparty_email: schedule.counterparty_email,
      client_id: schedule.client_id,
      supplier_id: schedule.supplier_id,
      document_id: schedule.document_id,
      title: schedule.title,
      category: schedule.category,
      amount: schedule.amount,
      paid_amount: 0,
      currency: schedule.currency,
      due_date: nextDueDate,
      installment_number: 1,
      total_installments: 1,
      installment_group_id: schedule.installment_group_id,
      is_recurring: true,
      recurrence_interval: schedule.recurrence_interval,
      recurrence_day: schedule.recurrence_day,
      payment_method: schedule.payment_method,
      payment_account_details: schedule.payment_account_details,
      notes: schedule.notes,
      status: nextDueDate < toLocalIsoDate() ? "overdue" : "pending",
      remind_days_before: schedule.remind_days_before,
      remind_on_overdue: schedule.remind_on_overdue,
    });
  }

  return { receiptNumber, nextDueDate };
}

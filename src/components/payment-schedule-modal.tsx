import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  Calendar,
  CreditCard,
  FileText,
  Loader2,
  Repeat,
  Split,
  User,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { MT } from "@/lib/format";
import { computeFinancialMetrics, toLocalIsoDate } from "@/lib/utils/financialMetrics";
import {
  RECURRENCE_LABELS,
  SCHEDULE_CATEGORIES,
  SCHEDULE_PAYMENT_METHODS,
  buildInstallmentPlan,
  createPaymentScheduleEntries,
  formatDatePt,
  getDefaultCompanyAccountDetails,
} from "@/lib/payment-schedules";
import {
  CounterpartySearchPicker,
  InvoiceSearchPicker,
  type OpenInvoiceOption,
} from "@/components/schedule-pickers";
import type {
  Company,
  Document,
  PaymentRecurrenceInterval,
  PaymentSchedule,
  PaymentScheduleCategory,
  PaymentScheduleDirection,
  PaymentScheduleMethod,
} from "@/types";

export interface PaymentSchedulePrefill {
  direction?: PaymentScheduleDirection;
  counterpartyName?: string;
  counterpartyPhone?: string;
  counterpartyEmail?: string;
  clientId?: string | null;
  supplierId?: string | null;
  documentId?: string | null;
  title?: string;
  category?: PaymentScheduleCategory;
  totalAmount?: number;
  firstDueDate?: string;
  paymentMethod?: PaymentScheduleMethod;
  paymentAccountDetails?: string;
  notes?: string;
}

interface PaymentScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  company: Company | null;
  editingSchedule?: PaymentSchedule | null;
  prefill?: PaymentSchedulePrefill | null;
  onSaved?: () => void;
}

const REMINDER_DAY_OPTIONS = [
  { day: 3, label: "3 dias antes" },
  { day: 1, label: "1 dia antes" },
  { day: 0, label: "No dia (08h00)" },
];

export function PaymentScheduleModal({
  isOpen,
  onClose,
  company,
  editingSchedule,
  prefill,
  onSaved,
}: PaymentScheduleModalProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [direction, setDirection] = useState<PaymentScheduleDirection>("receivable");
  const [counterpartyMode, setCounterpartyMode] = useState<"custom" | "client" | "supplier">(
    "custom",
  );
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>("");

  const [counterpartyName, setCounterpartyName] = useState("");
  const [counterpartyPhone, setCounterpartyPhone] = useState("");
  const [counterpartyEmail, setCounterpartyEmail] = useState("");

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PaymentScheduleCategory>("geral");
  const [totalAmount, setTotalAmount] = useState("");
  const [firstDueDate, setFirstDueDate] = useState(() => toLocalIsoDate());

  const [mode, setMode] = useState<"single" | "installments" | "recurring">("single");
  const [installmentCount, setInstallmentCount] = useState(2);
  const [recurrenceInterval, setRecurrenceInterval] =
    useState<PaymentRecurrenceInterval>("monthly");

  const [paymentMethod, setPaymentMethod] = useState<PaymentScheduleMethod>("mpesa");
  const [paymentAccountDetails, setPaymentAccountDetails] = useState("");
  const [notes, setNotes] = useState("");

  const [remindDaysBefore, setRemindDaysBefore] = useState<number[]>([1, 0]);
  const [remindOnOverdue, setRemindOnOverdue] = useState(true);
  const [saving, setSaving] = useState(false);

  const isEditing = Boolean(editingSchedule);

  const { data: clients = [] } = useQuery({
    queryKey: ["clients-for-schedules", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data } = await supabase
        .from("clients")
        .select("id, name, phone, email")
        .eq("company_id", company.id)
        .order("name");
      return data || [];
    },
    enabled: isOpen && Boolean(company?.id),
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers-for-schedules", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data } = await supabase
        .from("suppliers")
        .select("id, name, phone, email")
        .eq("company_id", company.id)
        .order("name");
      return data || [];
    },
    enabled: isOpen && Boolean(company?.id),
  });

  const { data: allDocs = [] } = useQuery({
    queryKey: ["documents", user?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data } = await supabase
        .from("documents")
        .select("*")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false });
      return (data || []) as Document[];
    },
    enabled: isOpen && Boolean(company?.id),
  });

  const openInvoices = useMemo<OpenInvoiceOption[]>(() => {
    if (!allDocs.length) return [];
    const metrics = computeFinancialMetrics(allDocs);
    return allDocs
      .filter((doc) => {
        if (doc.type !== "FT") return false;
        const info = metrics.invoiceBalancesById[doc.id];
        return (
          info &&
          info.effectiveStatus !== "pago" &&
          info.effectiveStatus !== "cancelado" &&
          info.effectiveStatus !== "rascunho"
        );
      })
      .map((doc) => {
        const info = metrics.invoiceBalancesById[doc.id];
        return {
          doc,
          remaining: info?.remainingAmount ?? Number(doc.total),
          effectiveStatus: info?.effectiveStatus ?? doc.status,
          paidAmount: info?.paidAmount ?? 0,
        };
      });
  }, [allDocs]);

  useEffect(() => {
    if (!isOpen) return;

    if (editingSchedule) {
      setDirection(editingSchedule.direction);
      setCounterpartyName(editingSchedule.counterparty_name);
      setCounterpartyPhone(editingSchedule.counterparty_phone || "");
      setCounterpartyEmail(editingSchedule.counterparty_email || "");
      setSelectedClientId(editingSchedule.client_id || "");
      setSelectedSupplierId(editingSchedule.supplier_id || "");
      setSelectedDocumentId(editingSchedule.document_id || "");
      setCounterpartyMode(
        editingSchedule.client_id ? "client" : editingSchedule.supplier_id ? "supplier" : "custom",
      );
      setTitle(editingSchedule.title);
      setCategory(editingSchedule.category);
      setTotalAmount(String(editingSchedule.amount));
      setFirstDueDate(editingSchedule.due_date);
      setMode(editingSchedule.is_recurring ? "recurring" : "single");
      setRecurrenceInterval(editingSchedule.recurrence_interval || "monthly");
      setPaymentMethod(editingSchedule.payment_method);
      setPaymentAccountDetails(editingSchedule.payment_account_details || "");
      setNotes(editingSchedule.notes || "");
      setRemindDaysBefore(editingSchedule.remind_days_before || [1, 0]);
      setRemindOnOverdue(editingSchedule.remind_on_overdue);
      return;
    }

    const dir = prefill?.direction || "receivable";
    const method = prefill?.paymentMethod || (dir === "receivable" ? "mpesa" : "transferencia");
    setDirection(dir);
    setCounterpartyName(prefill?.counterpartyName || "");
    setCounterpartyPhone(prefill?.counterpartyPhone || "");
    setCounterpartyEmail(prefill?.counterpartyEmail || "");
    setSelectedClientId(prefill?.clientId || "");
    setSelectedSupplierId(prefill?.supplierId || "");
    setSelectedDocumentId(prefill?.documentId || "");
    setCounterpartyMode(prefill?.clientId ? "client" : prefill?.supplierId ? "supplier" : "custom");
    setTitle(prefill?.title || "");
    setCategory(prefill?.category || (prefill?.documentId ? "fatura" : "geral"));
    setTotalAmount(prefill?.totalAmount ? String(prefill.totalAmount) : "");
    setFirstDueDate(prefill?.firstDueDate || toLocalIsoDate());
    setMode("single");
    setInstallmentCount(2);
    setRecurrenceInterval("monthly");
    setPaymentMethod(method);
    setPaymentAccountDetails(
      prefill?.paymentAccountDetails ??
        (dir === "receivable" ? getDefaultCompanyAccountDetails(company, method) : ""),
    );
    setNotes(prefill?.notes || "");
    setRemindDaysBefore([1, 0]);
    setRemindOnOverdue(true);
  }, [isOpen, editingSchedule, prefill, company]);

  const installmentPreview = useMemo(() => {
    const val = parseFloat(totalAmount) || 0;
    if (mode !== "installments" || val <= 0 || installmentCount < 2) return [];
    return buildInstallmentPlan({
      totalAmount: val,
      firstDueDate,
      count: installmentCount,
      interval: recurrenceInterval,
    });
  }, [mode, totalAmount, firstDueDate, installmentCount, recurrenceInterval]);

  if (!isOpen || typeof document === "undefined") return null;

  const handleSelectClient = (clientId: string) => {
    setSelectedClientId(clientId);
    const client = clients.find((c) => c.id === clientId);
    if (client) {
      setCounterpartyName(client.name);
      setCounterpartyPhone(client.phone || "");
      setCounterpartyEmail(client.email || "");
    }
  };

  const handleSelectSupplier = (supplierId: string) => {
    setSelectedSupplierId(supplierId);
    const sup = suppliers.find((s) => s.id === supplierId);
    if (sup) {
      setCounterpartyName(sup.name);
      setCounterpartyPhone(sup.phone || "");
      setCounterpartyEmail(sup.email || "");
    }
  };

  const handleSelectInvoice = (docId: string) => {
    setSelectedDocumentId(docId);
    const match = openInvoices.find((entry) => entry.doc.id === docId);
    if (!match) return;
    const { doc, remaining } = match;
    setDirection("receivable");
    setCategory("fatura");
    setCounterpartyName(doc.client_name);
    setCounterpartyPhone(doc.client_phone || "");
    setCounterpartyEmail(doc.client_email || "");
    setTitle(`Cobrança Fatura ${doc.number}`);
    setTotalAmount(remaining.toFixed(2));
    if (doc.due_date) setFirstDueDate(doc.due_date);
  };

  const toggleRemindDay = (day: number) => {
    setRemindDaysBefore((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => b - a),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company || !user) return;

    const parsedAmount = parseFloat(totalAmount);
    if (!counterpartyName.trim()) {
      toast.error("Indique quem vai pagar ou receber este valor.");
      return;
    }
    if (!title.trim()) {
      toast.error("Indique uma descrição/título para o pagamento.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Insira um valor válido maior que 0 MT.");
      return;
    }
    if (!firstDueDate) {
      toast.error("Escolha a data prevista do pagamento.");
      return;
    }

    setSaving(true);
    try {
      if (editingSchedule) {
        const isRecurring = mode === "recurring";
        const { error } = await supabase
          .from("payment_schedules")
          .update({
            direction,
            counterparty_name: counterpartyName.trim(),
            counterparty_phone: counterpartyPhone.trim() || null,
            counterparty_email: counterpartyEmail.trim() || null,
            client_id: counterpartyMode === "client" ? selectedClientId || null : null,
            supplier_id: counterpartyMode === "supplier" ? selectedSupplierId || null : null,
            document_id: selectedDocumentId || null,
            title: title.trim(),
            category,
            amount: Number(parsedAmount.toFixed(2)),
            due_date: firstDueDate,
            is_recurring: isRecurring,
            recurrence_interval: isRecurring ? recurrenceInterval : null,
            payment_method: paymentMethod,
            payment_account_details: paymentAccountDetails.trim() || null,
            notes: notes.trim() || null,
            remind_days_before: remindDaysBefore,
            remind_on_overdue: remindOnOverdue,
            status:
              editingSchedule.status === "paid" || editingSchedule.status === "cancelled"
                ? editingSchedule.status
                : firstDueDate < toLocalIsoDate()
                  ? "overdue"
                  : "pending",
          })
          .eq("id", editingSchedule.id);

        if (error) throw error;
        toast.success("Agendamento atualizado com sucesso!");
      } else {
        const createdCount = await createPaymentScheduleEntries({
          company,
          userId: user.id,
          direction,
          counterpartyName,
          counterpartyPhone,
          counterpartyEmail,
          clientId: counterpartyMode === "client" ? selectedClientId || null : null,
          supplierId: counterpartyMode === "supplier" ? selectedSupplierId || null : null,
          documentId: selectedDocumentId || null,
          title,
          category,
          totalAmount: parsedAmount,
          firstDueDate,
          paymentMethod,
          paymentAccountDetails,
          notes,
          mode,
          installmentCount,
          recurrenceInterval,
          remindDaysBefore,
          remindOnOverdue,
        });

        toast.success(
          createdCount > 1
            ? `${createdCount} parcelas agendadas com lembretes ativos!`
            : "Dia de pagamento registado com lembretes automáticos!",
        );
      }

      await queryClient.invalidateQueries({ queryKey: ["payment_schedules"] });
      onSaved?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao guardar pagamento.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex w-full max-w-2xl max-h-[82dvh] sm:max-h-[86dvh] flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-border bg-card shadow-2xl">
        {/* Pinned Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-border bg-card px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-foreground leading-snug">
              {isEditing ? "Editar Agendamento de Pagamento" : "Registar Dia de Pagamento"}
            </h2>
            <p className="mt-0.5 text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
              Defina quem paga, quando vence, como será pago e ative lembretes automáticos.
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

        {/* Scrollable Body + Pinned Footer inside form */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
            {/* 1. Direction */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => {
                  setDirection("receivable");
                  if (!paymentAccountDetails) {
                    setPaymentAccountDetails(
                      getDefaultCompanyAccountDetails(company, paymentMethod),
                    );
                  }
                }}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-3 py-3 text-center transition sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:text-left ${
                  direction === "receivable"
                    ? "border-primary bg-primary-soft/60 text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40"
                }`}
              >
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                    direction === "receivable"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  <Wallet className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs sm:text-sm font-bold leading-tight">
                    A Receber
                  </span>
                  <span className="block text-[11px] font-medium opacity-80 leading-tight mt-0.5">
                    Entrada de valor
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDirection("payable")}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-3 py-3 text-center transition sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:text-left ${
                  direction === "payable"
                    ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "border-border bg-background text-muted-foreground hover:border-amber-500/40"
                }`}
              >
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                    direction === "payable"
                      ? "bg-amber-600 text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs sm:text-sm font-bold leading-tight">A Pagar</span>
                  <span className="block text-[11px] font-medium opacity-80 leading-tight mt-0.5">
                    Saída / Obrigação
                  </span>
                </span>
              </button>
            </div>

            {/* 2. Optional invoice link for receivables */}
            {direction === "receivable" && openInvoices.length > 0 && (
              <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary mt-0.5">
                    <FileText className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wide text-primary">
                      Associar a Fatura Pendente
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Opcional — permite emitir Recibo (RC) automático ao liquidar.
                    </p>
                  </div>
                </div>
                <InvoiceSearchPicker
                  invoices={openInvoices}
                  selectedDocumentId={selectedDocumentId}
                  onSelect={handleSelectInvoice}
                />
              </div>
            )}

            {/* 3. QUEM (Who) */}
            <div className="rounded-2xl border border-border bg-muted/20 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                    <User className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                    {direction === "receivable" ? "Quem vai pagar" : "A quem vai pagar"}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-full bg-background p-0.5 border border-border text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setCounterpartyMode("custom")}
                    className={`rounded-full px-2.5 py-1 text-center transition ${
                      counterpartyMode === "custom"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Livre
                  </button>
                  <button
                    type="button"
                    onClick={() => setCounterpartyMode("client")}
                    className={`rounded-full px-2.5 py-1 text-center transition ${
                      counterpartyMode === "client"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Clientes
                  </button>
                  <button
                    type="button"
                    onClick={() => setCounterpartyMode("supplier")}
                    className={`rounded-full px-2.5 py-1 text-center transition ${
                      counterpartyMode === "supplier"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Fornecedores
                  </button>
                </div>
              </div>

              {counterpartyMode === "client" && (
                <CounterpartySearchPicker
                  items={clients}
                  selectedId={selectedClientId}
                  onSelect={handleSelectClient}
                  placeholder="Pesquisar cliente registado"
                  emptyText="Nenhum cliente encontrado."
                />
              )}

              {counterpartyMode === "supplier" && (
                <CounterpartySearchPicker
                  items={suppliers}
                  selectedId={selectedSupplierId}
                  onSelect={handleSelectSupplier}
                  placeholder="Pesquisar fornecedor registado"
                  emptyText="Nenhum fornecedor encontrado."
                />
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2 min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Nome completo / Empresa *
                  </label>
                  <input
                    type="text"
                    required
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder="Ex: Construções Maputo Lda / João M. / Senhorio"
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Telefone / WhatsApp (opcional)
                  </label>
                  <input
                    type="tel"
                    value={counterpartyPhone}
                    onChange={(e) => setCounterpartyPhone(e.target.value)}
                    placeholder="Ex: 84 123 4567"
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Email (opcional)
                  </label>
                  <input
                    type="email"
                    value={counterpartyEmail}
                    onChange={(e) => setCounterpartyEmail(e.target.value)}
                    placeholder="financeiro@empresa.co.mz"
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 4. O QUE & QUANTO */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2 min-w-0">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Descrição do Pagamento *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Renda do escritório, Parcela Fatura FT 2026/12..."
                  className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Categoria
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PaymentScheduleCategory)}
                  className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                >
                  {Object.entries(SCHEDULE_CATEGORIES).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 5. QUANDO (Data, Parcelas & Recorrência) */}
            <div className="rounded-2xl border border-border bg-muted/20 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                    <Calendar className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                    Quando &amp; Periodicidade
                  </span>
                </div>
                {!isEditing && (
                  <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-full bg-background p-0.5 border border-border text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setMode("single")}
                      className={`rounded-full px-2.5 py-1 text-center transition ${
                        mode === "single"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Único
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("installments")}
                      className={`inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 transition ${
                        mode === "installments"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Split className="h-3 w-3 shrink-0" /> Parcelas
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("recurring")}
                      className={`inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 transition ${
                        mode === "recurring"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Repeat className="h-3 w-3 shrink-0" /> Recorrente
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    {mode === "installments" ? "Valor Total (a dividir) em MT *" : "Valor (MT) *"}
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm font-bold tabular text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    {mode === "installments"
                      ? "Data da 1.ª Parcela *"
                      : "Data Prevista do Pagamento *"}
                  </label>
                  <input
                    type="date"
                    required
                    value={firstDueDate}
                    onChange={(e) => setFirstDueDate(e.target.value)}
                    className="h-10 w-full min-w-0 appearance-none rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                {mode === "installments" && !isEditing && (
                  <>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Número de Parcelas
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={36}
                        value={installmentCount}
                        onChange={(e) =>
                          setInstallmentCount(
                            Math.max(2, Math.min(36, Number(e.target.value) || 2)),
                          )
                        }
                        className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                        Intervalo entre Parcelas
                      </label>
                      <select
                        value={recurrenceInterval}
                        onChange={(e) =>
                          setRecurrenceInterval(e.target.value as PaymentRecurrenceInterval)
                        }
                        className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="weekly">Semanal</option>
                        <option value="biweekly">Quinzenal</option>
                        <option value="monthly">Mensal</option>
                        <option value="quarterly">Trimestral</option>
                      </select>
                    </div>
                  </>
                )}

                {mode === "recurring" && (
                  <div className="sm:col-span-2 min-w-0">
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                      Frequência da Repetição Automática
                    </label>
                    <select
                      value={recurrenceInterval}
                      onChange={(e) =>
                        setRecurrenceInterval(e.target.value as PaymentRecurrenceInterval)
                      }
                      className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      {Object.entries(RECURRENCE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label} (cria o ciclo seguinte ao liquidar)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {installmentPreview.length > 1 && (
                <div className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Pré-visualização das {installmentPreview.length} parcelas:
                  </div>
                  <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {installmentPreview.map((p) => (
                      <div
                        key={p.installmentNumber}
                        className="flex items-center justify-between rounded-lg bg-muted/40 px-2.5 py-1.5"
                      >
                        <span className="font-semibold text-foreground">
                          {p.installmentNumber}/{p.totalInstallments} · {formatDatePt(p.dueDate)}
                        </span>
                        <span className="font-bold tabular text-primary">{MT(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 6. COMO (How) */}
            <div className="rounded-2xl border border-border bg-muted/20 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                    <CreditCard className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                    Como será pago
                  </span>
                </div>
                {direction === "receivable" && (
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentAccountDetails(
                        getDefaultCompanyAccountDetails(company, paymentMethod),
                      )
                    }
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Preencher conta da empresa
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Método de Pagamento
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value as PaymentScheduleMethod;
                      setPaymentMethod(nextMethod);
                      if (direction === "receivable" && !paymentAccountDetails) {
                        setPaymentAccountDetails(
                          getDefaultCompanyAccountDetails(company, nextMethod),
                        );
                      }
                    }}
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  >
                    {Object.entries(SCHEDULE_PAYMENT_METHODS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Conta / Número / Referência
                  </label>
                  <input
                    type="text"
                    value={paymentAccountDetails}
                    onChange={(e) => setPaymentAccountDetails(e.target.value)}
                    placeholder="Ex: M-Pesa 84 123 4567 ou NIB BCI"
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2 min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Observações (opcional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Detalhes combinados com o cliente ou fornecedor..."
                    className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 7. LEMBRETES PUSH */}
            <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                  <BellRing className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wide text-primary">
                  Lembretes Push (mesmo fora da app)
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {REMINDER_DAY_OPTIONS.map((opt) => {
                  const active = remindDaysBefore.includes(opt.day);
                  return (
                    <button
                      key={opt.day}
                      type="button"
                      onClick={() => toggleRemindDay(opt.day)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      {active ? "✓ " : ""}
                      {opt.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setRemindOnOverdue((v) => !v)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                    remindOnOverdue
                      ? "border-amber-600 bg-amber-600 text-white"
                      : "border-border bg-background text-muted-foreground hover:border-amber-500/40"
                  }`}
                >
                  {remindOnOverdue ? "✓ " : ""}
                  Alertar se atrasar
                </button>
              </div>
            </div>
          </div>

          {/* Pinned Footer */}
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
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-xs sm:text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60 transition"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEditing ? "Guardar Alterações" : "Guardar Agendamento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

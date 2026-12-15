import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Receipt, Save, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MT } from "@/lib/format";
import { FINANCE_CATEGORY_LABELS } from "@/lib/finance-fiscal";
import type { FinanceSupplierOption } from "@/hooks/use-finance-workspace";
import type {
  FinanceExpense,
  FinanceExpenseCategory,
  PaymentScheduleMethod,
} from "@/types";

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function FinanceExpenseModal({
  open,
  companyId,
  userId,
  editingExpense,
  suppliers,
  defaultDate,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  userId: string;
  editingExpense: FinanceExpense | null;
  suppliers: FinanceSupplierOption[];
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [supplierId, setSupplierId] = useState<string>("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierNuit, setSupplierNuit] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [expenseDate, setExpenseDate] = useState(
    defaultDate || new Date().toISOString().slice(0, 10),
  );
  const [category, setCategory] = useState<FinanceExpenseCategory>("compras_mercadoria");
  const [description, setDescription] = useState("");
  const [subtotalInput, setSubtotalInput] = useState("");
  const [hasIva, setHasIva] = useState(true);
  const [ivaRateInput, setIvaRateInput] = useState("16");
  const [hasRetencao, setHasRetencao] = useState(false);
  const [retencaoRateInput, setRetencaoRateInput] = useState("20");
  const [paymentMethod, setPaymentMethod] = useState<PaymentScheduleMethod>("transferencia");
  const [status, setStatus] = useState<"pago" | "pendente">("pago");
  const [notes, setNotes] = useState("");
  const [alsoSchedulePayable, setAlsoSchedulePayable] = useState(false);
  const [dueDateForSchedule, setDueDateForSchedule] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingExpense) {
      setSupplierId(editingExpense.supplier_id || "");
      setSupplierName(editingExpense.supplier_name || "");
      setSupplierNuit(editingExpense.supplier_nuit || "");
      setInvoiceNumber(editingExpense.invoice_number || "");
      setExpenseDate(editingExpense.expense_date || new Date().toISOString().slice(0, 10));
      setCategory(editingExpense.category || "compras_mercadoria");
      setDescription(editingExpense.description || "");
      setSubtotalInput(String(editingExpense.subtotal_amount ?? 0));
      setHasIva(Boolean(editingExpense.has_iva));
      setIvaRateInput(String(editingExpense.iva_rate ?? 16));
      setHasRetencao(Boolean(editingExpense.has_retencao));
      setRetencaoRateInput(String(editingExpense.retencao_rate ?? 20));
      setPaymentMethod((editingExpense.payment_method as PaymentScheduleMethod) || "transferencia");
      setStatus(editingExpense.status || "pago");
      setNotes(editingExpense.notes || "");
      setAlsoSchedulePayable(false);
      setDueDateForSchedule("");
    } else {
      const d = defaultDate || new Date().toISOString().slice(0, 10);
      setSupplierId("");
      setSupplierName("");
      setSupplierNuit("");
      setInvoiceNumber("");
      setExpenseDate(d);
      setCategory("compras_mercadoria");
      setDescription("");
      setSubtotalInput("");
      setHasIva(true);
      setIvaRateInput("16");
      setHasRetencao(false);
      setRetencaoRateInput("20");
      setPaymentMethod("transferencia");
      setStatus("pago");
      setNotes("");
      setAlsoSchedulePayable(false);
      setDueDateForSchedule(d);
    }
  }, [open, editingExpense, defaultDate]);

  if (!open) return null;

  const subtotal = Math.max(0, Number(subtotalInput) || 0);
  const ivaRate = hasIva ? Math.max(0, Number(ivaRateInput) || 0) : 0;
  const ivaAmount = hasIva ? round2((subtotal * ivaRate) / 100) : 0;
  const retRate = hasRetencao ? Math.max(0, Number(retencaoRateInput) || 0) : 0;
  const retAmount = hasRetencao ? round2((subtotal * retRate) / 100) : 0;
  const totalAmount = round2(Math.max(0, subtotal + ivaAmount - retAmount));

  const handleSelectSupplier = (id: string) => {
    setSupplierId(id);
    if (!id) return;
    const match = suppliers.find((s) => s.id === id);
    if (match) {
      setSupplierName(match.name);
      if (match.nuit) setSupplierNuit(match.nuit);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierName.trim() || !description.trim()) {
      toast.error("Indique o fornecedor e a descrição da despesa.");
      return;
    }
    if (subtotal <= 0) {
      toast.error("O valor base da despesa deve ser superior a 0.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        company_id: companyId,
        user_id: userId,
        supplier_id: supplierId || null,
        supplier_name: supplierName.trim(),
        supplier_nuit: supplierNuit.trim() || null,
        invoice_number: invoiceNumber.trim() || null,
        expense_date: expenseDate,
        category,
        description: description.trim(),
        subtotal_amount: round2(subtotal),
        has_iva: hasIva,
        iva_rate: round2(ivaRate),
        iva_amount: ivaAmount,
        has_retencao: hasRetencao,
        retencao_rate: round2(retRate),
        retencao_amount: retAmount,
        total_amount: totalAmount,
        payment_method: paymentMethod,
        status,
        notes: notes.trim() || null,
      };

      if (editingExpense) {
        const { error } = await supabase
          .from("finance_expenses")
          .update(payload)
          .eq("id", editingExpense.id);
        if (error) throw error;
        toast.success("Despesa atualizada com sucesso!");
      } else {
        const { error } = await supabase.from("finance_expenses").insert(payload);
        if (error) throw error;

        if (status === "pendente" && alsoSchedulePayable) {
          const schedCategory =
            category === "renda"
              ? "renda"
              : category === "impostos_taxas"
                ? "impostos"
                : category === "servicos_terceiros"
                  ? "servicos"
                  : "fornecedor";
          const chosenSupplier = suppliers.find((s) => s.id === supplierId);
          await supabase.from("payment_schedules").insert({
            company_id: companyId,
            user_id: userId,
            direction: "payable",
            counterparty_name: supplierName.trim(),
            counterparty_phone: chosenSupplier?.phone || null,
            counterparty_email: chosenSupplier?.email || null,
            supplier_id: supplierId || null,
            title: `${invoiceNumber ? `${invoiceNumber} · ` : ""}${description.trim()}`,
            category: schedCategory,
            amount: totalAmount,
            paid_amount: 0,
            currency: "MZN",
            due_date: dueDateForSchedule || expenseDate,
            payment_method: paymentMethod,
            status: "pending",
            remind_days_before: [1, 0],
            remind_on_overdue: true,
          });
        }
        toast.success("Despesa registada e contabilizada no IVA Dedutível!");
      }

      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar despesa.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-elevated">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">
                {editingExpense ? "Editar Despesa / Compra" : "Registar Despesa & IVA Dedutível"}
              </h3>
              <p className="text-xs text-muted-foreground">
                Alimenta automaticamente o Apuramento de IVA e Mapa de Retenções para a AT.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {suppliers.length > 0 && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Selecionar Fornecedor Cadastrado (opcional)
                </label>
                <select
                  value={supplierId}
                  onChange={(e) => handleSelectSupplier(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
                >
                  <option value="">-- Introduzir manualmente abaixo --</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.nuit ? `(NUIT: ${s.nuit})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Fornecedor / Prestador *
              </label>
              <input
                type="text"
                required
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Ex: EDM / Vodacom / Fornecedor"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                NUIT do Fornecedor (importante p/ AT)
              </label>
              <input
                type="text"
                value={supplierNuit}
                onChange={(e) => setSupplierNuit(e.target.value)}
                placeholder="Ex: 400123456"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Nº da Fatura / Recibo
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Ex: FT 2026/084"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">Data *</label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">Categoria *</label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as FinanceExpenseCategory;
                  setCategory(val);
                  if (val === "servicos_terceiros") {
                    setHasRetencao(true);
                    setRetencaoRateInput("20");
                  } else if (val === "renda") {
                    setHasRetencao(true);
                    setRetencaoRateInput("20");
                  }
                }}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              >
                {Object.entries(FINANCE_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Valor Base sem IVA (MZN) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={subtotalInput}
                onChange={(e) => setSubtotalInput(e.target.value)}
                placeholder="0.00"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus:border-primary focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Descrição da Despesa *
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Compra de stock, renda do escritório, serviços de auditoria..."
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Tax options: IVA & Retencao */}
          <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-border bg-muted/25 p-3.5">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasIva}
                  onChange={(e) => setHasIva(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                Tem IVA Dedutível (Suportado)
              </label>
              {hasIva && (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="30"
                    value={ivaRateInput}
                    onChange={(e) => setIvaRateInput(e.target.value)}
                    className="h-8 w-20 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                  />
                  <span className="text-xs text-muted-foreground">% = {MT(ivaAmount)}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasRetencao}
                  onChange={(e) => setHasRetencao(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                Aplicar Retenção na Fonte (IRPS/IRPC)
              </label>
              {hasRetencao && (
                <div className="flex items-center gap-2">
                  <select
                    value={retencaoRateInput}
                    onChange={(e) => setRetencaoRateInput(e.target.value)}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                  >
                    <option value="20">20% (Serviços / Rendas)</option>
                    <option value="10">10% (Outros / Reduzida)</option>
                  </select>
                  <span className="text-xs text-muted-foreground">= -{MT(retAmount)}</span>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Método de Pagamento
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentScheduleMethod)}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              >
                <option value="transferencia">Transferência Bancária</option>
                <option value="mpesa">M-Pesa</option>
                <option value="emola">e-Mola</option>
                <option value="numerario">Numerário</option>
                <option value="cheque">Cheque</option>
                <option value="outro">Outro</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Estado de Liquidação
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "pago" | "pendente")}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              >
                <option value="pago">Pago</option>
                <option value="pendente">Pendente a Pagar</option>
              </select>
            </div>
          </div>

          {!editingExpense && status === "pendente" && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoSchedulePayable}
                  onChange={(e) => setAlsoSchedulePayable(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                Criar lembrete automático em Pagamentos &amp; Agenda (Contas a Pagar)
              </label>
              {alsoSchedulePayable && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Data de Vencimento:</span>
                  <input
                    type="date"
                    value={dueDateForSchedule}
                    onChange={(e) => setDueDateForSchedule(e.target.value)}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  />
                </div>
              )}
            </div>
          )}

          {/* Computed Live Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
              <span>
                Base: <strong className="text-foreground">{MT(subtotal)}</strong>
              </span>
              <span>
                IVA (+): <strong className="text-emerald-700">{MT(ivaAmount)}</strong>
              </span>
              <span>
                Retenção (-): <strong className="text-amber-700">{MT(retAmount)}</strong>
              </span>
            </div>
            <div className="text-sm font-bold text-primary">
              Total Líquido: {MT(totalAmount)}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {editingExpense ? "Guardar Alterações" : "Registar Despesa"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

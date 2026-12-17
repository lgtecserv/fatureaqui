import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  BellRing,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit2,
  Loader2,
  MessageCircle,
  Plus,
  Receipt,
  Repeat,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { toLocalIsoDate } from "@/lib/utils/financialMetrics";
import { PeriodFilterBar } from "@/components/period-filter-bar";
import {
  computePeriodRange,
  createInitialPeriodFilter,
  isIsoDateInBounds,
  type PeriodFilterState,
} from "@/lib/period-filter";
import { getPushServerHealth } from "@/lib/push-notifications";
import {
  PaymentScheduleModal,
  type PaymentSchedulePrefill,
} from "@/components/payment-schedule-modal";
import { LiquidateScheduleModal } from "@/components/liquidate-schedule-modal";
import {
  RECURRENCE_LABELS,
  SCHEDULE_CATEGORIES,
  SCHEDULE_PAYMENT_METHODS,
  buildWhatsAppReminderUrl,
  formatDatePt,
  getDaysUntilDue,
  getEffectiveScheduleStatus,
  getScheduleRemainingAmount,
  isSchedulePartiallyPaid,
} from "@/lib/payment-schedules";
import type { Company, PaymentSchedule } from "@/types";

export const Route = createFileRoute("/painel/pagamentos")({
  component: PagamentosAgendaPage,
});

type ViewTab = "agenda" | "calendar" | "recurring" | "paid";
type DirectionFilter = "all" | "receivable" | "payable" | "overdue";

const WEEKDAY_NAMES = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function PagamentosAgendaPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<ViewTab>("agenda");
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterState>(() =>
    createInitialPeriodFilter("all"),
  );
  const [searchQuery, setSearchQuery] = useState("");

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<PaymentSchedule | null>(null);
  const [formPrefill, setFormPrefill] = useState<PaymentSchedulePrefill | null>(null);
  const [liquidatingSchedule, setLiquidatingSchedule] = useState<PaymentSchedule | null>(null);
  const [syncingReminders, setSyncingReminders] = useState(false);

  const nowDate = new Date();
  const [calYear, setCalYear] = useState(nowDate.getFullYear());
  const [calMonth, setCalMonth] = useState(nowDate.getMonth());
  const [selectedCalDate, setSelectedCalDate] = useState(() => toLocalIsoDate(nowDate));

  const { data: company } = useQuery({
    queryKey: ["company", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const { data } = await supabase
        .from("companies")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      return data as Company | null;
    },
    enabled: Boolean(user?.id),
  });

  const { data: schedules = [], isLoading } = useQuery({
    queryKey: ["payment_schedules", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("payment_schedules")
        .select("*")
        .eq("company_id", company.id)
        .order("due_date", { ascending: true });
      if (error) throw error;
      return (data || []) as PaymentSchedule[];
    },
    enabled: Boolean(company?.id),
  });

  // Realtime sync on payment_schedules
  useEffect(() => {
    if (!company?.id) return;
    const channel = supabase
      .channel(`payment-schedules-${company.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payment_schedules",
          filter: `company_id=eq.${company.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["payment_schedules", company.id] });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [company?.id, queryClient]);

  const periodRange = useMemo(() => computePeriodRange(periodFilter), [periodFilter]);

  const enriched = useMemo(() => {
    const today = new Date();
    return schedules.map((item) => {
      const effectiveStatus = getEffectiveScheduleStatus(item, today);
      const daysUntil = getDaysUntilDue(item.due_date, today);
      return { item, effectiveStatus, daysUntil };
    });
  }, [schedules]);

  const periodScopedEnriched = useMemo(() => {
    if (!periodRange.isFiltered) return enriched;
    return enriched.filter(({ item, effectiveStatus }) => {
      const targetDate =
        effectiveStatus === "paid" && item.paid_date ? item.paid_date : item.due_date;
      return isIsoDateInBounds(targetDate, periodRange.startIso, periodRange.endIso);
    });
  }, [enriched, periodRange]);

  const kpis = useMemo(() => {
    let receivableTotal = 0;
    let receivableCount = 0;
    let payableTotal = 0;
    let payableCount = 0;
    let upcoming7Total = 0;
    let upcoming7Count = 0;
    let overdueTotal = 0;
    let overdueCount = 0;

    for (const { item, effectiveStatus, daysUntil } of periodScopedEnriched) {
      if (effectiveStatus === "paid" || effectiveStatus === "cancelled") continue;
      const amt = getScheduleRemainingAmount(item);
      if (amt <= 0) continue;

      if (item.direction === "receivable") {
        receivableTotal += amt;
        receivableCount += 1;
      } else {
        payableTotal += amt;
        payableCount += 1;
      }

      if (daysUntil >= 0 && daysUntil <= 7) {
        upcoming7Total += amt;
        upcoming7Count += 1;
      }

      if (effectiveStatus === "overdue") {
        overdueTotal += amt;
        overdueCount += 1;
      }
    }

    return {
      receivableTotal,
      receivableCount,
      payableTotal,
      payableCount,
      upcoming7Total,
      upcoming7Count,
      overdueTotal,
      overdueCount,
    };
  }, [periodScopedEnriched]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodScopedEnriched.filter(({ item, effectiveStatus }) => {
      if (activeTab === "paid") {
        if (effectiveStatus !== "paid" && effectiveStatus !== "cancelled") return false;
      } else {
        if (effectiveStatus === "paid" || effectiveStatus === "cancelled") return false;
        if (activeTab === "recurring" && !item.is_recurring) return false;
      }

      if (directionFilter === "receivable" && item.direction !== "receivable") return false;
      if (directionFilter === "payable" && item.direction !== "payable") return false;
      if (directionFilter === "overdue" && effectiveStatus !== "overdue") return false;

      if (q) {
        const methodText = SCHEDULE_PAYMENT_METHODS[item.payment_method] || "";
        const haystack = [
          item.counterparty_name,
          item.title,
          item.payment_account_details || "",
          methodText,
          SCHEDULE_CATEGORIES[item.category] || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [periodScopedEnriched, activeTab, directionFilter, searchQuery]);

  // Calendar grid computation
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(calYear, calMonth, 1);
    const jsDay = firstOfMonth.getDay(); // 0 Sun..6 Sat
    const leadingBlanks = jsDay === 0 ? 6 : jsDay - 1;
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

    const byDate: Record<string, typeof enriched> = {};
    for (const entry of enriched) {
      if (entry.effectiveStatus === "cancelled") continue;
      if (!byDate[entry.item.due_date]) byDate[entry.item.due_date] = [];
      byDate[entry.item.due_date].push(entry);
    }

    const cells: Array<{
      iso: string | null;
      dayNum: number | null;
      entries: typeof enriched;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ iso: null, dayNum: null, entries: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toLocalIsoDate(new Date(calYear, calMonth, d));
      cells.push({ iso, dayNum: d, entries: byDate[iso] || [] });
    }
    return cells;
  }, [calYear, calMonth, enriched]);

  const selectedDayEntries = useMemo(
    () =>
      enriched.filter(
        ({ item, effectiveStatus }) =>
          item.due_date === selectedCalDate && effectiveStatus !== "cancelled",
      ),
    [enriched, selectedCalDate],
  );

  const openNewSchedule = (prefill?: PaymentSchedulePrefill) => {
    setEditingSchedule(null);
    setFormPrefill(prefill || null);
    setIsFormOpen(true);
  };

  const handleCancelSchedule = async (item: PaymentSchedule) => {
    if (!window.confirm(`Anular agendamento "${item.title}" (${item.counterparty_name})?`)) return;
    const { error } = await supabase
      .from("payment_schedules")
      .update({ status: "cancelled" })
      .eq("id", item.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Agendamento anulado e movido para o histórico.");
    queryClient.invalidateQueries({ queryKey: ["payment_schedules"] });
  };

  const handleDeleteSchedule = async (item: PaymentSchedule) => {
    if (!window.confirm(`Remover "${item.title}" (${item.counterparty_name})?`)) return;
    const { error } = await supabase.from("payment_schedules").delete().eq("id", item.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Agendamento removido.");
    queryClient.invalidateQueries({ queryKey: ["payment_schedules"] });
  };

  const handleSyncRemindersNow = async () => {
    setSyncingReminders(true);
    try {
      const [rpcRes, serverHealth] = await Promise.all([
        supabase.rpc("sync_company_payment_reminders"),
        getPushServerHealth(),
      ]);
      if (rpcRes.error) throw rpcRes.error;
      const sentCount = Number(rpcRes.data) || 0;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payment_schedules"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
      if (serverHealth && !serverHealth.fcmConfigured) {
        toast.warning(
          sentCount > 0
            ? `${sentCount} alerta(s) criado(s) na app, mas o servidor Firebase (FCM) não tem chave privada configurada — pushes Android fora da app estão bloqueados.`
            : "Servidor Push Android (FIREBASE_SERVICE_ACCOUNT_JSON) por configurar no Supabase — apenas alertas internos funcionam.",
          { duration: 7000 },
        );
      } else if (sentCount > 0) {
        toast.success(`${sentCount} lembrete(s) enviado(s) com notificação Push!`);
      } else {
        toast.info("Agenda verificada: não há novos lembretes pendentes de envio hoje.");
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Execute a migração 0040 no Supabase para ativar a sincronização de lembretes.";
      toast.error(msg);
    } finally {
      setSyncingReminders(false);
    }
  };

  const shiftCalendarMonth = (delta: number) => {
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
  };

  const renderDueBadge = (daysUntil: number, effectiveStatus: string) => {
    if (effectiveStatus === "paid") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-bold text-primary">
          <CheckCircle2 className="h-3 w-3" /> Liquidado
        </span>
      );
    }
    if (daysUntil < 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 border border-destructive/20 px-2.5 py-0.5 text-[11px] font-bold text-destructive">
          <AlertTriangle className="h-3 w-3" /> Atrasado {Math.abs(daysUntil)}d
        </span>
      );
    }
    if (daysUntil === 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
          <Clock className="h-3 w-3" /> Vence hoje
        </span>
      );
    }
    if (daysUntil === 1) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
          Amanhã
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
        Em {daysUntil} dias
      </span>
    );
  };

  const renderScheduleCard = (entry: (typeof enriched)[number]) => {
    const { item, effectiveStatus, daysUntil } = entry;
    const isReceivable = item.direction === "receivable";
    const isActive = effectiveStatus === "pending" || effectiveStatus === "overdue";
    const remainingAmt = getScheduleRemainingAmount(item);
    const isPartial = isSchedulePartiallyPaid(item);
    const paidPct =
      item.amount > 0 ? Math.min(100, Math.round(((Number(item.paid_amount) || 0) / Number(item.amount)) * 100)) : 0;
    const reminderLabels = (item.remind_days_before || [])
      .slice()
      .sort((a, b) => b - a)
      .map((d) => (d === 0 ? "No dia" : `${d}d antes`));
    if (item.remind_on_overdue) reminderLabels.push("Atraso");

    const waUrl = isReceivable ? buildWhatsAppReminderUrl(item, company) : null;

    return (
      <div
        key={item.id}
        className={`rounded-2xl border bg-card p-4 shadow-soft transition hover:border-primary/35 ${
          effectiveStatus === "overdue"
            ? "border-destructive/35 bg-destructive/[0.02]"
            : "border-border"
        }`}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  isReceivable
                    ? "bg-primary-soft text-primary"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                }`}
              >
                {isReceivable ? (
                  <Wallet className="h-3 w-3 shrink-0" />
                ) : (
                  <CreditCard className="h-3 w-3 shrink-0" />
                )}
                {isReceivable ? "A Receber" : "A Pagar"}
              </span>

              {renderDueBadge(daysUntil, effectiveStatus)}

              {isPartial && (
                <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  Parcial ({paidPct}%)
                </span>
              )}

              {item.total_installments > 1 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
                  Parcela {item.installment_number}/{item.total_installments}
                </span>
              )}

              {item.is_recurring && item.recurrence_interval && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                  <Repeat className="h-3 w-3 shrink-0" />{" "}
                  {RECURRENCE_LABELS[item.recurrence_interval]}
                </span>
              )}

              <span className="rounded-full border border-border px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                {SCHEDULE_CATEGORIES[item.category] || item.category}
              </span>
            </div>

            <div className="space-y-0.5">
              <h3 className="text-sm sm:text-base font-bold text-foreground break-words leading-snug">
                {item.counterparty_name}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground break-words leading-snug">
                {item.title}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                <strong className="text-foreground">Quando:</strong>{" "}
                {formatDatePt(
                  effectiveStatus === "paid" && item.paid_date ? item.paid_date : item.due_date,
                )}
              </span>
              <span>
                <strong className="text-foreground">Como:</strong>{" "}
                {SCHEDULE_PAYMENT_METHODS[item.payment_method] || item.payment_method}
                {item.payment_account_details ? ` · ${item.payment_account_details}` : ""}
              </span>
              {isActive && reminderLabels.length > 0 && (
                <span className="inline-flex items-center gap-1 text-primary font-medium">
                  <BellRing className="h-3 w-3 shrink-0" /> {reminderLabels.join(" · ")}
                </span>
              )}
              {item.receipt_document_id && (
                <span className="inline-flex items-center gap-1 text-primary font-semibold">
                  <Receipt className="h-3 w-3 shrink-0" /> Recibo gerado
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-3 lg:flex-nowrap lg:border-t-0 lg:pt-0 lg:gap-4">
            <div className="text-left lg:text-right shrink-0">
              <div className="text-base sm:text-lg font-extrabold tabular text-foreground">
                {MT(isActive ? remainingAmt : item.amount)}
              </div>
              {isPartial && (
                <div className="mt-0.5 space-y-1">
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Pago {MT(item.paid_amount)} de {MT(item.amount)}
                  </div>
                  <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted lg:ml-auto">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${paidPct}%` }}
                    />
                  </div>
                </div>
              )}
              {effectiveStatus === "paid" && item.paid_amount > 0 && (
                <div className="text-[11px] font-semibold text-primary">
                  Pago: {MT(item.paid_amount)}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {isActive && (
                <button
                  type="button"
                  onClick={() => setLiquidatingSchedule(item)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 transition whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {isPartial
                    ? isReceivable
                      ? "Receber Restante"
                      : "Pagar Restante"
                    : isReceivable
                      ? "Recebido"
                      : "Pagar"}
                </button>
              )}

              {isActive && waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 p-2 sm:px-3 sm:py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500 hover:text-white transition dark:text-emerald-300"
                  title="Enviar lembrete via WhatsApp"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">WhatsApp</span>
                </a>
              )}

              {isActive && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSchedule(item);
                      setFormPrefill(null);
                      setIsFormOpen(true);
                    }}
                    className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground transition"
                    title="Editar"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelSchedule(item)}
                    className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-muted-foreground hover:border-amber-500/40 hover:text-amber-700 transition"
                    title="Anular agendamento"
                  >
                    <Ban className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => handleDeleteSchedule(item)}
                className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-muted-foreground hover:border-destructive/40 hover:text-destructive transition"
                title="Remover"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <Topbar
        title="Pagamentos & Agenda"
        subtitle="Controle quem paga, quando vence e como será pago com notificações automáticas"
        actions={
          <button
            type="button"
            onClick={() => openNewSchedule()}
            className="inline-flex h-9 sm:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 sm:px-5 text-xs sm:text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-95 transition"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="sm:hidden">Agendar</span>
            <span className="hidden sm:inline">Registar Pagamento</span>
          </button>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-5 p-3.5 sm:p-6 pb-24">
        <PeriodFilterBar value={periodFilter} onChange={setPeriodFilter} />

        {/* KPI Summary Grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border-2 border-primary/25 bg-primary-soft/20 p-3 sm:p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-primary truncate">
                A Receber
              </span>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                <Wallet className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="mt-2 text-base sm:text-xl lg:text-2xl font-extrabold tabular text-foreground leading-tight">
              {MT(kpis.receivableTotal)}
            </div>
            <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground truncate">
              {kpis.receivableCount}{" "}
              {kpis.receivableCount === 1 ? "cobrança agendada" : "cobranças agendadas"}
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground truncate">
                A Pagar
              </span>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <CreditCard className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="mt-2 text-base sm:text-xl lg:text-2xl font-extrabold tabular text-foreground leading-tight">
              {MT(kpis.payableTotal)}
            </div>
            <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground truncate">
              {kpis.payableCount}{" "}
              {kpis.payableCount === 1 ? "pagamento previsto" : "pagamentos previstos"}
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground truncate">
                Próximos 7d
              </span>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Clock className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="mt-2 text-base sm:text-xl lg:text-2xl font-extrabold tabular text-foreground leading-tight">
              {MT(kpis.upcoming7Total)}
            </div>
            <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground truncate">
              {kpis.upcoming7Count} {kpis.upcoming7Count === 1 ? "compromisso" : "compromissos"}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-3 sm:p-4 shadow-soft ${
              kpis.overdueCount > 0
                ? "border-destructive/35 bg-destructive/5"
                : "border-border bg-card"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] sm:text-xs font-bold uppercase tracking-wider truncate ${
                  kpis.overdueCount > 0 ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                Em Atraso
              </span>
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-xl ${
                  kpis.overdueCount > 0
                    ? "bg-destructive/15 text-destructive"
                    : "bg-primary/10 text-primary"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
            </div>
            <div
              className={`mt-2 text-base sm:text-xl lg:text-2xl font-extrabold tabular leading-tight ${
                kpis.overdueCount > 0 ? "text-destructive" : "text-foreground"
              }`}
            >
              {MT(kpis.overdueTotal)}
            </div>
            <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground truncate">
              {kpis.overdueCount === 0 ? "Sem atrasos ✓" : `${kpis.overdueCount} vencido(s)`}
            </p>
          </div>
        </div>

        {/* Navigation Tabs + Filters + Reminders */}
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 sm:p-4 shadow-soft">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
              {(
                [
                  { id: "agenda", label: "Agenda & Pendentes" },
                  { id: "calendar", label: "Calendário do Mês" },
                  { id: "recurring", label: "Recorrentes" },
                  { id: "paid", label: "Histórico" },
                ] as { id: ViewTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-full px-3 py-2 sm:py-1.5 text-center text-xs font-bold transition truncate ${
                    activeTab === tab.id
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleSyncRemindersNow}
              disabled={syncingReminders}
              className="inline-flex h-9 w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft/25 px-4 text-xs font-bold text-primary hover:bg-primary hover:text-primary-foreground disabled:opacity-60 transition"
              title="Verificar vencimentos e enviar lembretes Push pendentes de hoje"
            >
              {syncingReminders ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <BellRing className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Verificar Lembretes Push</span>
            </button>
          </div>

          {activeTab !== "calendar" && (
            <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "Todos" },
                    { id: "receivable", label: "A Receber" },
                    { id: "payable", label: "A Pagar" },
                    { id: "overdue", label: "Em Atraso" },
                  ] as { id: DirectionFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setDirectionFilter(f.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      directionFilter === f.id
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar cliente, descrição ou conta..."
                  className="h-9 sm:h-10 w-full rounded-full border border-border bg-background pl-10 pr-4 text-xs sm:text-sm focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Content */}
        {isLoading ? (
          <div className="flex items-center justify-center rounded-2xl border border-border bg-card p-12 text-muted-foreground gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> A carregar agenda de
            pagamentos...
          </div>
        ) : activeTab === "calendar" ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Monthly Calendar Grid */}
            <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-soft space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                  <CalendarIcon className="h-4 w-4 text-primary" />
                  {MONTH_NAMES[calMonth]} {calYear}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(-1)}
                    className="rounded-lg border border-border p-1.5 hover:bg-muted"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setCalYear(now.getFullYear());
                      setCalMonth(now.getMonth());
                      setSelectedCalDate(toLocalIsoDate(now));
                    }}
                    className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(1)}
                    className="rounded-lg border border-border p-1.5 hover:bg-muted"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[10.5px] sm:text-[11px] font-bold uppercase text-muted-foreground">
                {WEEKDAY_NAMES.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {calendarDays.map((cell, idx) => {
                  if (!cell.iso || !cell.dayNum) {
                    return (
                      <div
                        key={`blank-${idx}`}
                        className="h-12 sm:h-20 rounded-lg sm:rounded-xl bg-muted/15"
                      />
                    );
                  }
                  const isToday = cell.iso === toLocalIsoDate();
                  const isSelected = cell.iso === selectedCalDate;
                  const hasReceivable = cell.entries.some(
                    (e) => e.item.direction === "receivable" && e.effectiveStatus !== "paid",
                  );
                  const hasPayable = cell.entries.some(
                    (e) => e.item.direction === "payable" && e.effectiveStatus !== "paid",
                  );
                  const hasOverdue = cell.entries.some((e) => e.effectiveStatus === "overdue");
                  const hasOnlyPaid = cell.entries.length > 0 && !hasReceivable && !hasPayable;

                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setSelectedCalDate(cell.iso!)}
                      className={`h-12 sm:h-20 rounded-lg sm:rounded-xl border p-1 sm:p-1.5 text-left flex flex-col justify-between transition ${
                        isSelected
                          ? "border-2 border-primary bg-primary-soft/30"
                          : isToday
                            ? "border-primary/50 bg-primary-soft/10"
                            : "border-border bg-background hover:border-primary/40"
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span
                          className={`text-[11px] sm:text-xs font-bold ${
                            isToday ? "text-primary underline" : "text-foreground"
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                        {hasOverdue && (
                          <span
                            className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-destructive shrink-0"
                            title="Em atraso"
                          />
                        )}
                      </div>

                      {/* Mobile compact indicator dots */}
                      <div className="flex items-center gap-1 sm:hidden">
                        {hasReceivable && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                        {hasPayable && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                        {hasOnlyPaid && (
                          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
                        )}
                      </div>

                      {/* Tablet/Desktop crisp pills */}
                      <div className="hidden sm:block space-y-0.5 overflow-hidden">
                        {hasReceivable && (
                          <div className="truncate rounded bg-primary/15 px-1 py-0.5 text-[9.5px] font-bold text-primary">
                            Receber
                          </div>
                        )}
                        {hasPayable && (
                          <div className="truncate rounded bg-amber-500/20 px-1 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-300">
                            Pagar
                          </div>
                        )}
                        {hasOnlyPaid && (
                          <div className="truncate rounded bg-muted px-1 py-0.5 text-[9.5px] font-semibold text-muted-foreground">
                            Pago ✓
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Details */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Dia Selecionado
                  </div>
                  <div className="text-base font-extrabold text-foreground">
                    {formatDatePt(selectedCalDate)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openNewSchedule({ firstDueDate: selectedCalDate })}
                  className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-95"
                >
                  <Plus className="h-3.5 w-3.5" /> Agendar
                </button>
              </div>

              {selectedDayEntries.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  Nenhum pagamento agendado para este dia. Clique em <strong>Agendar</strong> para
                  adicionar.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {selectedDayEntries.map(({ item, effectiveStatus }) => {
                    const remaining = getScheduleRemainingAmount(item);
                    const isPartial = isSchedulePartiallyPaid(item);
                    return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border bg-background p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                              item.direction === "receivable"
                                ? "bg-primary-soft text-primary"
                                : "bg-amber-500/15 text-amber-700"
                            }`}
                          >
                            {item.direction === "receivable" ? "A Receber" : "A Pagar"}
                          </span>
                          {isPartial && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700">
                              Parcial
                            </span>
                          )}
                        </div>
                        <span className="font-extrabold text-sm tabular text-foreground">
                          {MT(effectiveStatus === "paid" ? item.amount : remaining)}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-foreground">
                        {item.counterparty_name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.title} · {SCHEDULE_PAYMENT_METHODS[item.payment_method]}
                      </div>
                      {isPartial && (
                        <div className="text-[11px] font-semibold text-amber-700">
                          Pago {MT(item.paid_amount)} de {MT(item.amount)} · Falta {MT(remaining)}
                        </div>
                      )}
                      {effectiveStatus !== "paid" ? (
                        <button
                          type="button"
                          onClick={() => setLiquidatingSchedule(item)}
                          className="w-full rounded-lg bg-primary py-1.5 text-xs font-bold text-primary-foreground hover:opacity-95"
                        >
                          {isPartial
                            ? item.direction === "receivable"
                              ? "Receber Restante"
                              : "Pagar Restante"
                            : `Marcar como ${item.direction === "receivable" ? "Recebido" : "Pago"}`}
                        </button>
                      ) : (
                        <div className="text-center text-[11px] font-bold text-primary">
                          ✓ Liquidado
                        </div>
                      )}
                    </div>
                  );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center space-y-3">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <CalendarIcon className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-foreground">Nenhum pagamento nesta vista</h3>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Registe recebimentos de faturas, parcelas, rendas, fornecedores ou salários para
              receber notificações Push no dia exato.
            </p>
            <button
              type="button"
              onClick={() => openNewSchedule()}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground shadow-soft"
            >
              <Plus className="h-4 w-4" /> Registar Primeiro Pagamento
            </button>
          </div>
        ) : (
          <div className="space-y-3">{filteredList.map(renderScheduleCard)}</div>
        )}
      </div>

      <PaymentScheduleModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingSchedule(null);
          setFormPrefill(null);
        }}
        company={company || null}
        editingSchedule={editingSchedule}
        prefill={formPrefill}
      />

      <LiquidateScheduleModal
        schedule={liquidatingSchedule}
        company={company || null}
        onClose={() => setLiquidatingSchedule(null)}
      />
    </>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import {
  TrendingUp,
  TrendingDown,
  FileText,
  Users,
  Wallet,
  Plus,
  ArrowUpRight,
  ShieldCheck,
  CircleDot,
  CalendarClock,
  Loader2,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Topbar } from "@/components/topbar";
import { MT, num } from "@/lib/format";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import type { Company, Document, PaymentSchedule } from "@/types";
import {
  SCHEDULE_PAYMENT_METHODS,
  formatDatePt,
  getDaysUntilDue,
  getEffectiveScheduleStatus,
  getScheduleRemainingAmount,
  isSchedulePartiallyPaid,
} from "@/lib/payment-schedules";
import { useTranslation } from "react-i18next";
import {
  buildFinancialChartSeries,
  computeFinancialMetrics,
  computeRangeFinancialMetrics,
  getEffectiveDocumentStatus,
  type ChartPeriod,
} from "@/lib/utils/financialMetrics";
import { PeriodFilterBar } from "@/components/period-filter-bar";
import {
  computePeriodRange,
  createInitialPeriodFilter,
  type PeriodFilterState,
} from "@/lib/period-filter";
import { InvoiceViewModal } from "@/components/invoice-view-modal";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { WhatsappBanner } from "@/components/whatsapp-banner";

export const Route = createFileRoute("/painel/")({
  component: DashboardPage,
});

function statusStyle(s: string) {
  const status = s.toLowerCase();
  if (status === "pago")
    return "bg-primary-soft text-primary-soft-foreground border border-primary/20";
  if (status === "parcial") return "bg-amber/20 text-amber-foreground border border-amber/40";
  if (status === "pendente")
    return "bg-warning/15 text-warning-foreground border border-warning/30";
  if (status === "rascunho") return "bg-muted text-foreground border border-dashed border-border";
  if (status === "cancelado")
    return "bg-destructive/10 text-destructive border border-destructive/20";
  return "bg-muted text-muted-foreground";
}

function statusLabel(s: string) {
  switch (s.toLowerCase()) {
    case "pago":
      return "Pago";
    case "parcial":
      return "Parcial";
    case "rascunho":
      return "Rascunho";
    case "cancelado":
      return "Anulado";
    case "pendente":
      return "Pendente";
    default:
      return "Emitido";
  }
}

function DashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("year");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterState>(() =>
    createInitialPeriodFilter("monthly"),
  );
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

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
    enabled: !!user,
  });

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ["documents", user?.id],
    queryFn: async () => {
      if (!company) return [];

      const { data, error } = await supabase
        .from("documents")
        .select("*")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as Document[];
    },
    enabled: !!company,
  });

  const { data: upcomingSchedules = [] } = useQuery({
    queryKey: ["payment_schedules", "dashboard", company?.id],
    queryFn: async () => {
      if (!company) return [];
      const { data, error } = await supabase
        .from("payment_schedules")
        .select("*")
        .eq("company_id", company.id)
        .in("status", ["pending", "overdue"])
        .order("due_date", { ascending: true })
        .limit(4);

      if (error) return [];
      return (data || []) as PaymentSchedule[];
    },
    enabled: !!company,
  });

  const periodRange = useMemo(() => computePeriodRange(periodFilter), [periodFilter]);
  const metrics = useMemo(() => computeFinancialMetrics(documents), [documents]);
  const rangeMetrics = useMemo(
    () =>
      computeRangeFinancialMetrics(
        documents,
        metrics,
        periodRange.startIso,
        periodRange.endIso,
        periodRange.prevStartIso,
        periodRange.prevEndIso,
      ),
    [documents, metrics, periodRange],
  );
  const salesData = useMemo(
    () => buildFinancialChartSeries(documents, chartPeriod),
    [documents, chartPeriod],
  );

  const kpis = [
    {
      label: periodFilter.preset === "monthly" ? t("dashboard.earned_month") : `Ganho Real (${periodRange.shortLabel})`,
      value: MT(rangeMetrics.earned),
      caption: `${periodRange.label} · Recibos (RC) + VD`,
      delta: periodRange.isFiltered ? rangeMetrics.earnedDeltaPct : null,
      comparisonLabel: periodRange.comparisonLabel,
      positive: rangeMetrics.earnedDeltaPct >= 0,
      highlight: true,
      icon: Wallet,
    },
    {
      label: periodRange.isFiltered ? `Por Receber (${periodRange.shortLabel})` : t("dashboard.debt"),
      value: MT(periodRange.isFiltered ? rangeMetrics.pendingTotal : metrics.pendingTotal),
      caption: `${periodRange.isFiltered ? rangeMetrics.pendingCount : metrics.pendingCount} ${(periodRange.isFiltered ? rangeMetrics.pendingCount : metrics.pendingCount) === 1 ? "fatura aguarda recibo" : "faturas aguardam recibo"}`,
      delta: null as number | null,
      comparisonLabel: periodRange.comparisonLabel,
      positive: (periodRange.isFiltered ? rangeMetrics.pendingTotal : metrics.pendingTotal) === 0,
      highlight: false,
      icon: CircleDot,
    },
    {
      label: periodFilter.preset === "monthly" ? t("dashboard.invoiced_month") : `Faturado (${periodRange.shortLabel})`,
      value: MT(rangeMetrics.invoiced),
      caption: `${rangeMetrics.ftCount} ${rangeMetrics.ftCount === 1 ? "fatura emitida" : "faturas emitidas"} · não é ganho até recibo`,
      delta: periodRange.isFiltered ? rangeMetrics.invoicedDeltaPct : null,
      comparisonLabel: periodRange.comparisonLabel,
      positive: rangeMetrics.invoicedDeltaPct >= 0,
      highlight: false,
      icon: FileText,
    },
    {
      label: periodFilter.preset === "monthly" ? t("dashboard.active_clients") : `Clientes (${periodRange.shortLabel})`,
      value: num(rangeMetrics.activeClients),
      caption: `Clientes com movimento (${periodRange.shortLabel})`,
      delta: periodRange.isFiltered ? rangeMetrics.activeClientsDeltaPct : null,
      comparisonLabel: periodRange.comparisonLabel,
      positive: rangeMetrics.activeClientsDeltaPct >= 0,
      highlight: false,
      icon: Users,
    },
  ];

  const recentInvoices = documents.slice(0, 6);

  return (
    <>
      <Topbar
        title={t("dashboard.title")}
        subtitle={t("dashboard.subtitle")}
        actions={
          <Link
            to="/painel/facturacao/nova"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-soft transition hover:opacity-95"
          >
            <Plus className="h-4 w-4" /> {t("dashboard.new_invoice")}
          </Link>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
        <WhatsappBanner />
        <OnboardingChecklist />

        {/* Banda superior estilo Mozeconomia */}
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
            <ShieldCheck className="h-3.5 w-3.5" /> {t("dashboard.certified")}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary-soft-foreground">
            {t("dashboard.online")}
          </span>
          <span className="ml-auto text-xs text-muted-foreground">
            {t("dashboard.last_sent")} 09:14
          </span>
        </div>

        {/* Filtro temporal (Diário / Semanal / Mensal / Anual) */}
        <PeriodFilterBar value={periodFilter} onChange={setPeriodFilter} />

        {/* KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k) => (
            <div
              key={k.label}
              className={`rounded-2xl p-5 shadow-soft ${
                k.highlight
                  ? "border-2 border-primary/35 bg-primary-soft/25"
                  : "border border-border bg-card"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <span
                    className={`text-xs font-bold uppercase tracking-wider ${
                      k.highlight ? "text-primary" : "text-muted-foreground font-medium"
                    }`}
                  >
                    {k.label}
                  </span>
                  {k.highlight && (
                    <div>
                      <span className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                        Receita Real Recebida
                      </span>
                    </div>
                  )}
                </div>
                <div
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                    k.highlight
                      ? "bg-primary text-primary-foreground"
                      : "bg-primary-soft text-primary-soft-foreground"
                  }`}
                >
                  <k.icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold tracking-tight text-foreground tabular">
                {isLoading ? (
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                ) : (
                  k.value
                )}
              </div>
              {!isLoading && (
                <div className="mt-2 space-y-1">
                  <p className="text-[11px] text-muted-foreground">{k.caption}</p>
                  {k.delta !== null && (
                    <div className="flex items-center gap-1 text-xs font-semibold">
                      {k.positive ? (
                        <TrendingUp className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5 text-destructive" />
                      )}
                      <span className={k.positive ? "text-primary" : "text-destructive"}>
                        {k.delta > 0 ? `+${k.delta}` : k.delta}%
                      </span>
                      <span className="text-muted-foreground">{k.comparisonLabel}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Gráfico de Ganho Real vs Faturado */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-foreground">{t("dashboard.sales_year")}</h3>
              <p className="text-xs text-muted-foreground">{t("dashboard.sales_year_sub")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                  Ganho Real (RC + VD)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber" />
                  Faturado (FT)
                </span>
              </div>
              <div className="flex gap-1 rounded-full bg-muted p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChartPeriod("week")}
                  className={`rounded-full px-3 py-1 transition ${
                    chartPeriod === "week"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("dashboard.week")}
                </button>
                <button
                  type="button"
                  onClick={() => setChartPeriod("month")}
                  className={`rounded-full px-3 py-1 transition ${
                    chartPeriod === "month"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("dashboard.month")}
                </button>
                <button
                  type="button"
                  onClick={() => setChartPeriod("year")}
                  className={`rounded-full px-3 py-1 transition ${
                    chartPeriod === "year"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("dashboard.year")}
                </button>
              </div>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer>
              <AreaChart data={salesData} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="fillGreen" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="fillAmber" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-amber)" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="var(--color-amber)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="var(--color-muted-foreground)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="var(--color-muted-foreground)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val: number) =>
                    val >= 1_000_000
                      ? `${(val / 1_000_000).toFixed(1)}M`
                      : val >= 1_000
                        ? `${Math.round(val / 1_000)}k`
                        : `${val}`
                  }
                />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    MT(Number(value) || 0),
                    name === "earned" ? "Ganho Real (RC + VD)" : "Faturado (FT)",
                  ]}
                  contentStyle={{
                    background: "var(--color-card)",
                    border: "1px solid var(--color-border)",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="invoiced"
                  name="invoiced"
                  stroke="var(--color-amber)"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  fill="url(#fillAmber)"
                />
                <Area
                  type="monotone"
                  dataKey="earned"
                  name="earned"
                  stroke="var(--color-primary)"
                  strokeWidth={2.5}
                  fill="url(#fillGreen)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Últimas facturas / Documentos recentes */}
        <div className="rounded-2xl border border-border bg-card shadow-soft">
          <div className="flex items-center justify-between border-b border-border p-5">
            <div>
              <h3 className="text-base font-bold text-foreground">
                {t("dashboard.latest_invoices")}
              </h3>
              <p className="text-xs text-muted-foreground">{t("dashboard.latest_invoices_sub")}</p>
            </div>
            <Link
              to="/painel/facturacao"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              {t("dashboard.see_all")} <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3">{t("dashboard.invoice_no")}</th>
                  <th className="px-5 py-3">{t("dashboard.client")}</th>
                  <th className="px-5 py-3 text-right">{t("dashboard.value")}</th>
                  <th className="px-5 py-3">{t("dashboard.status")}</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">
                      <div className="flex items-center justify-center gap-2">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span>{t("dashboard.loading")}</span>
                      </div>
                    </td>
                  </tr>
                ) : recentInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">
                      {t("dashboard.no_docs")}
                    </td>
                  </tr>
                ) : (
                  recentInvoices.map((r) => {
                    const effectiveStatus = getEffectiveDocumentStatus(r, metrics);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => setSelectedDocId(r.id)}
                        className="border-t border-border hover:bg-muted/40 cursor-pointer transition"
                      >
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-foreground">
                          <div className="flex items-center gap-2">
                            <span>{r.number}</span>
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                              {r.type}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-foreground">{r.client_name}</td>
                        <td className="px-5 py-3.5 text-right font-bold tabular text-foreground">
                          {MT(r.total)}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(
                              effectiveStatus,
                            )}`}
                          >
                            {statusLabel(effectiveStatus)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Próximos Pagamentos & Cobranças Agendadas */}
        <div className="rounded-2xl border border-border bg-card shadow-soft">
          <div className="flex items-center justify-between border-b border-border p-5">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
                <CalendarClock className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Agenda de Pagamentos</h3>
                <p className="text-xs text-muted-foreground">
                  Próximas datas de recebimento e pagamentos agendados com alertas
                </p>
              </div>
            </div>
            <Link
              to="/painel/pagamentos"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Gerir Agenda <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {upcomingSchedules.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Nenhum pagamento agendado ainda.{" "}
              <Link to="/painel/pagamentos" className="font-bold text-primary hover:underline">
                Registar datas de pagamento →
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {upcomingSchedules.map((sch) => {
                const eff = getEffectiveScheduleStatus(sch);
                const diff = getDaysUntilDue(sch.due_date);
                const remaining = getScheduleRemainingAmount(sch);
                const isPartial = isSchedulePartiallyPaid(sch);
                return (
                  <Link
                    key={sch.id}
                    to="/painel/pagamentos"
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/40 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sch.direction === "receivable"
                              ? "bg-primary-soft text-primary"
                              : "bg-amber-500/15 text-amber-700"
                          }`}
                        >
                          {sch.direction === "receivable" ? "Receber" : "Pagar"}
                        </span>
                        {isPartial && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            Parcial
                          </span>
                        )}
                        <span className="text-sm font-bold text-foreground truncate">
                          {sch.counterparty_name}
                        </span>
                        <span className="text-xs text-muted-foreground truncate hidden sm:inline">
                          · {sch.title}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {formatDatePt(sch.due_date)} ·{" "}
                        {SCHEDULE_PAYMENT_METHODS[sch.payment_method]}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold tabular text-foreground">
                        {MT(remaining > 0 ? remaining : sch.amount)}
                      </div>
                      {isPartial && (
                        <div className="text-[10px] font-semibold text-amber-700">
                          Pago {MT(sch.paid_amount)} de {MT(sch.amount)}
                        </div>
                      )}
                      <div
                        className={`text-[11px] font-bold ${
                          eff === "overdue"
                            ? "text-destructive"
                            : diff === 0
                              ? "text-amber-600"
                              : "text-primary"
                        }`}
                      >
                        {eff === "overdue"
                          ? `Atrasado ${Math.abs(diff)}d`
                          : diff === 0
                            ? "Vence hoje!"
                            : diff === 1
                              ? "Amanhã"
                              : `Em ${diff} dias`}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <InvoiceViewModal
        isOpen={!!selectedDocId}
        onClose={() => setSelectedDocId(null)}
        documentId={selectedDocId}
        company={company || null}
      />
    </>
  );
}

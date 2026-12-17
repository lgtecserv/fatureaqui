import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Plus,
  Filter,
  Download,
  Search,
  Loader2,
  Eye,
  Edit2,
  Trash2,
  AlertTriangle,
  Ban,
  Receipt,
  Copy,
  FileText,
  Sparkles,
  TrendingUp,
  Clock,
  Calendar,
  X,
} from "lucide-react";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import type { Document, Company, DocumentStatus } from "@/types";
import { useTranslation } from "react-i18next";
import { InvoiceViewModal } from "@/components/invoice-view-modal";
import { saveBlobDownload } from "@/lib/native-download";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  computeFinancialMetrics,
  computeRangeFinancialMetrics,
  getEffectiveDocumentStatus,
  toLocalIsoDate,
} from "@/lib/utils/financialMetrics";
import { PeriodFilterBar } from "@/components/period-filter-bar";
import {
  computePeriodRange,
  createInitialPeriodFilter,
  isIsoDateInBounds,
  type PeriodFilterState,
} from "@/lib/period-filter";
import { toast } from "sonner";
import {
  PaymentScheduleModal,
  type PaymentSchedulePrefill,
} from "@/components/payment-schedule-modal";

export const Route = createFileRoute("/painel/facturacao/")({
  component: FacturacaoPage,
});

const STATUS_OPTIONS: { id: "all" | DocumentStatus; label: string }[] = [
  { id: "all", label: "Todos os estados" },
  { id: "rascunho", label: "Rascunho" },
  { id: "emitido", label: "Emitido" },
  { id: "parcial", label: "Pago Parcialmente" },
  { id: "pago", label: "Pago" },
  { id: "cancelado", label: "Anulado" },
];

const PAGE_SIZE = 20;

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

function typeBadgeColor(t: string) {
  switch (t) {
    case "FT":
      return "bg-primary-soft text-primary-soft-foreground";
    case "VD":
      return "bg-amber/15 text-amber-foreground";
    case "RC":
      return "bg-primary/10 text-primary";
    case "NC":
      return "bg-destructive/10 text-destructive";
    case "ND":
      return "bg-warning/15 text-warning-foreground";
    case "CT":
      return "bg-muted text-muted-foreground";
    case "GR":
      return "bg-secondary text-secondary-foreground";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function FacturacaoPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeType, setActiveType] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DocumentStatus>("all");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterState>(() =>
    createInitialPeriodFilter("all"),
  );
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [docToDelete, setDocToDelete] = useState<Document | null>(null);
  const [docToCancel, setDocToCancel] = useState<Document | null>(null);
  const [docToAction, setDocToAction] = useState<Document | null>(null);
  const [schedulePrefill, setSchedulePrefill] = useState<PaymentSchedulePrefill | null>(null);

  const DOCUMENT_TYPES = [
    { id: "all", label: t("invoicing.types.all") },
    { id: "VD", label: t("invoicing.types.vd") },
    { id: "FT", label: t("invoicing.types.ft") },
    { id: "RC", label: t("invoicing.types.rc") },
    { id: "NC", label: t("invoicing.types.nc") },
    { id: "ND", label: t("invoicing.types.nd") },
    { id: "CT", label: t("invoicing.types.ct") },
    { id: "GR", label: t("invoicing.types.gr") },
  ];

  // Fetch company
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
    queryKey: ["documents", company?.id],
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

  const deleteDocumentMutation = useMutation({
    mutationFn: async (docId: string) => {
      await supabase.from("document_items").delete().eq("document_id", docId);
      const { error } = await supabase.from("documents").delete().eq("id", docId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.success("Rascunho apagado com sucesso!");
      setDocToDelete(null);
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao apagar documento.");
    },
  });

  const cancelDocumentMutation = useMutation({
    mutationFn: async (doc: Document) => {
      if (doc.type === "FT") {
        const activeReceipts = documents.filter(
          (d) =>
            d.type === "RC" &&
            d.reference_invoice === doc.number &&
            d.status !== "rascunho" &&
            d.status !== "cancelado",
        );
        if (activeReceipts.length > 0) {
          throw new Error(
            `Existem ${activeReceipts.length} recibo(s) ativo(s) ligado(s) à fatura ${doc.number}. Anule primeiro os recibos antes de anular esta fatura.`,
          );
        }
      }
      const { error } = await supabase
        .from("documents")
        .update({ status: "cancelado", updated_at: new Date().toISOString() })
        .eq("id", doc.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["reference_doc_search"] });
      queryClient.invalidateQueries({ queryKey: ["payment_schedules"] });
      queryClient.invalidateQueries({ queryKey: ["stock_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["stock_movements"] });
      toast.success("Documento anulado com sucesso.");
      setDocToCancel(null);
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao anular documento.");
    },
  });

  const periodRange = useMemo(() => computePeriodRange(periodFilter), [periodFilter]);
  const metrics = useMemo(() => computeFinancialMetrics(documents), [documents]);
  const rangeMetrics = useMemo(
    () =>
      periodRange.isFiltered
        ? computeRangeFinancialMetrics(
            documents,
            metrics,
            periodRange.startIso,
            periodRange.endIso,
            periodRange.prevStartIso,
            periodRange.prevEndIso,
          )
        : null,
    [documents, metrics, periodRange],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (
        periodRange.isFiltered &&
        !isIsoDateInBounds(d.date, periodRange.startIso, periodRange.endIso)
      ) {
        return false;
      }
      if (activeType !== "all" && d.type !== activeType) return false;
      const effStatus = getEffectiveDocumentStatus(d, metrics);
      if (statusFilter !== "all" && effStatus !== statusFilter) return false;
      if (q) {
        const hay = [d.number, d.client_name, d.client_nuit, d.reference_invoice]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, activeType, statusFilter, searchQuery, metrics, periodRange]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );

  const handleExportCsv = async () => {
    if (filtered.length === 0) {
      toast.error("Não existem documentos para exportar.");
      return;
    }
    const headers = ["Número", "Tipo", "Cliente", "NUIT", "Data", "Total", "Estado", "Referência"];
    const rows = filtered.map((d) => {
      const eff = statusLabel(getEffectiveDocumentStatus(d, metrics));
      return [
        d.number,
        d.type,
        `"${(d.client_name || "").replace(/"/g, '""')}"`,
        d.client_nuit || "",
        d.date,
        String(d.total ?? 0),
        eff,
        d.reference_invoice || "",
      ].join(",");
    });
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    await saveBlobDownload(blob, `documentos-${toLocalIsoDate()}.csv`, "text/csv;charset=utf-8");
    toast.success("Lista exportada em CSV.");
  };

  return (
    <>
      <Topbar
        title={t("invoicing.title")}
        subtitle={t("invoicing.subtitle")}
        actions={
          <Link
            to="/painel/facturacao/nova"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-soft transition hover:opacity-95"
          >
            <Plus className="h-4 w-4" /> {t("invoicing.new_invoice")}
          </Link>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
        <PeriodFilterBar
          value={periodFilter}
          onChange={(next) => {
            setPeriodFilter(next);
            setCurrentPage(1);
          }}
        />

        {/* Financial Summary Cards: Clear separation between Real Earnings (RC+VD) and Invoiced (FT) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border-2 border-primary/30 bg-primary-soft/30 p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">
                {rangeMetrics ? `Ganho Real (${periodRange.shortLabel})` : t("invoicing.earned_month")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                <TrendingUp className="h-3 w-3" /> Ganho
              </span>
            </div>
            <div className="mt-2 text-lg font-black tabular text-foreground sm:text-xl">
              {MT(rangeMetrics ? rangeMetrics.earned : metrics.earnedMonth)}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {rangeMetrics ? (
                <>
                  {periodRange.label} · RC + VD
                </>
              ) : (
                <>
                  Hoje: <strong className="text-foreground">{MT(metrics.earnedToday)}</strong> · Recibos
                  (RC) + VD
                </>
              )}
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {rangeMetrics ? `Faturado (${periodRange.shortLabel})` : t("invoicing.invoiced_month")}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                FT
              </span>
            </div>
            <div className="mt-2 text-lg font-extrabold tabular text-foreground sm:text-xl">
              {MT(rangeMetrics ? rangeMetrics.invoiced : metrics.invoicedMonth)}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {rangeMetrics ? rangeMetrics.ftCount : metrics.ftCountMonth}{" "}
              {(rangeMetrics ? rangeMetrics.ftCount : metrics.ftCountMonth) === 1
                ? "fatura"
                : "faturas"}{" "}
              · não é ganho até recibo
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {rangeMetrics ? `Por Receber (${periodRange.shortLabel})` : t("invoicing.pending")}
              </span>
              <Clock className="h-3.5 w-3.5 text-warning-foreground" />
            </div>
            <div className="mt-2 text-lg font-extrabold tabular text-foreground sm:text-xl">
              {MT(rangeMetrics ? rangeMetrics.pendingTotal : metrics.pendingTotal)}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {rangeMetrics ? rangeMetrics.pendingCount : metrics.pendingCount}{" "}
              {(rangeMetrics ? rangeMetrics.pendingCount : metrics.pendingCount) === 1
                ? "fatura aguarda recibo"
                : "faturas aguardam recibo"}
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {rangeMetrics ? `Anulado (${periodRange.shortLabel})` : t("invoicing.canceled")}
              </span>
              {(rangeMetrics ? rangeMetrics.draftsCount : metrics.draftsCount) > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
                  {rangeMetrics ? rangeMetrics.draftsCount : metrics.draftsCount}{" "}
                  {(rangeMetrics ? rangeMetrics.draftsCount : metrics.draftsCount) === 1
                    ? "rascunho"
                    : "rascunhos"}
                </span>
              )}
            </div>
            <div className="mt-2 text-lg font-extrabold tabular text-foreground sm:text-xl">
              {MT(rangeMetrics ? rangeMetrics.canceledTotal : metrics.canceledMonth)}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {rangeMetrics ? `Anulado em ${periodRange.label}` : "Total anulado no mês atual"}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card shadow-soft">
          <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder={t("invoicing.search")}
                className="h-10 w-full rounded-full border border-border bg-background pl-10 pr-4 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DOCUMENT_TYPES.map((dt) => (
                <button
                  key={dt.id}
                  type="button"
                  onClick={() => {
                    setActiveType(dt.id);
                    setCurrentPage(1);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    activeType === dt.id
                      ? "bg-primary-soft text-primary-soft-foreground"
                      : "border border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  {dt.label}
                </button>
              ))}
            </div>

            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                    statusFilter !== "all"
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border text-foreground hover:border-primary/40"
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" />
                  {statusFilter === "all"
                    ? t("invoicing.filters")
                    : STATUS_OPTIONS.find((s) => s.id === statusFilter)?.label}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-52 p-2 rounded-2xl">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-2 py-1">
                  Filtrar por Estado
                </div>
                <div className="space-y-1 mt-1">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.id);
                        setCurrentPage(1);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                        statusFilter === opt.id
                          ? "bg-primary-soft text-primary font-semibold"
                          : "hover:bg-muted text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:border-primary/40"
            >
              <Download className="h-3.5 w-3.5" /> {t("invoicing.export")}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3">{t("invoicing.table.num")}</th>
                  <th className="px-5 py-3">{t("invoicing.table.type")}</th>
                  <th className="px-5 py-3">{t("invoicing.table.client")}</th>
                  <th className="px-5 py-3">{t("invoicing.table.nuit")}</th>
                  <th className="px-5 py-3">{t("invoicing.table.date")}</th>
                  <th className="px-5 py-3 text-right">{t("invoicing.table.total")}</th>
                  <th className="px-5 py-3">{t("invoicing.table.status")}</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-muted-foreground">
                      <div className="flex items-center justify-center gap-2">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span>{t("invoicing.loading")}</span>
                      </div>
                    </td>
                  </tr>
                ) : paginated.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-muted-foreground">
                      {t("invoicing.empty")}
                    </td>
                  </tr>
                ) : (
                  paginated.map((r, i) => {
                    const effectiveStatus = getEffectiveDocumentStatus(r, metrics);
                    const ftBalance =
                      r.type === "FT" ? metrics.invoiceBalancesById[r.id] : undefined;
                    const isDraft = r.status === "rascunho";
                    const isCanceled = r.status === "cancelado";

                    return (
                      <tr
                        key={r.id}
                        className={`border-t border-border hover:bg-muted/40 transition ${
                          i % 2 === 1 ? "bg-muted/20" : ""
                        }`}
                      >
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-foreground">
                          <div>{r.number}</div>
                          {r.reference_invoice && (
                            <div className="text-[10px] font-normal text-muted-foreground mt-0.5">
                              Ref: {r.reference_invoice}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${typeBadgeColor(
                              r.type,
                            )}`}
                          >
                            {r.type}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-medium text-foreground">{r.client_name}</td>
                        <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">
                          {r.client_nuit || "—"}
                        </td>
                        <td className="px-5 py-3.5 text-muted-foreground">{r.date}</td>
                        <td className="px-5 py-3.5 text-right font-bold tabular text-foreground">
                          <div>{MT(r.amount_paid ?? r.total)}</div>
                          {ftBalance && effectiveStatus === "parcial" && (
                            <div className="text-[10px] font-medium text-amber-foreground">
                              Falta {MT(ftBalance.remainingAmount)}
                            </div>
                          )}
                          {r.type === "RC" &&
                            r.reference_invoice &&
                            r.remaining_balance !== null &&
                            r.remaining_balance !== undefined && (
                              <div
                                className={`text-[10px] font-medium ${
                                  Number(r.remaining_balance) > 0.01
                                    ? "text-amber-foreground"
                                    : "text-emerald-600 dark:text-emerald-400"
                                }`}
                              >
                                {Number(r.remaining_balance) > 0.01
                                  ? `Restam ${MT(r.remaining_balance)}`
                                  : "Liquidado"}
                              </div>
                            )}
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
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedDocId(r.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-primary-soft hover:text-primary transition"
                              title="Ver / Baixar PDF"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span className="hidden xl:inline">Ver</span>
                            </button>

                            {isDraft ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate({
                                      to: "/painel/facturacao/nova",
                                      search: { editId: r.id },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-amber/15 hover:text-amber-foreground transition"
                                  title="Editar Rascunho"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDocToDelete(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition"
                                  title="Apagar Rascunho"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">Apagar</span>
                                </button>
                              </>
                            ) : isCanceled ? (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate({
                                    to: "/painel/facturacao/nova",
                                    search: { type: r.type, copyId: r.id },
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition"
                                title="Criar Nova Versão"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                <span className="hidden xl:inline">Nova Versão</span>
                              </button>
                            ) : (
                              <>
                                {r.type === "FT" && effectiveStatus !== "pago" && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSchedulePrefill({
                                          direction: "receivable",
                                          documentId: r.id,
                                          counterpartyName: r.client_name,
                                          counterpartyPhone: r.client_phone || "",
                                          counterpartyEmail: r.client_email || "",
                                          title: `Cobrança ${r.number}`,
                                          category: "fatura",
                                          totalAmount: Number(
                                            (ftBalance
                                              ? ftBalance.remainingAmount
                                              : Number(r.total)
                                            ).toFixed(2),
                                          ),
                                          firstDueDate: r.due_date || toLocalIsoDate(),
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500 hover:text-white transition dark:text-amber-300"
                                      title="Agendar dias de pagamento desta Fatura"
                                    >
                                      <Calendar className="h-3.5 w-3.5" />
                                      <span className="hidden xl:inline">Agendar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        navigate({
                                          to: "/painel/facturacao/nova",
                                          search: { type: "RC", refId: r.id },
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition"
                                      title={
                                        ftBalance && effectiveStatus === "parcial"
                                          ? `Emitir Recibo do Remanescente (${MT(ftBalance.remainingAmount)})`
                                          : "Emitir Recibo desta Fatura"
                                      }
                                    >
                                      <Receipt className="h-3.5 w-3.5" />
                                      <span className="hidden xl:inline">
                                        {effectiveStatus === "parcial" ? "Recibo Restante" : "Recibo"}
                                      </span>
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setDocToAction(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-amber/15 hover:text-amber-foreground transition"
                                  title="Retificar (NC/ND) ou Gerar Nova Versão"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">Retificar</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setDocToCancel(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition"
                                  title="Anular Documento"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">Anular</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border p-4 text-xs text-muted-foreground">
            <span>
              {t("invoicing.showing", { count: paginated.length, total: filtered.length })}
              {totalPages > 1 ? ` · Página ${safePage} de ${totalPages}` : ""}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:border-primary/40 disabled:opacity-50"
              >
                {t("invoicing.prev")}
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
              >
                {t("invoicing.next")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal de Visualização e Exportação de Documento */}
      <InvoiceViewModal
        isOpen={!!selectedDocId}
        onClose={() => setSelectedDocId(null)}
        documentId={selectedDocId}
        company={company || null}
      />

      {/* Modal de Ações Legais / Retificação / Nova Versão */}
      {docToAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl bg-card border border-border p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-foreground text-base">
                  Retificar ou Criar Nova Versão
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Documento{" "}
                  <strong className="font-mono text-foreground">{docToAction.number}</strong> ·{" "}
                  {docToAction.client_name} ({MT(docToAction.total)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDocToAction(null)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed bg-muted/40 rounded-xl p-3 border border-border/60">
              Pela conformidade fiscal (AT), documentos já emitidos não podem ser sobrescritos.
              Escolha a ação pretendida e todos os dados serão preenchidos automaticamente:
            </p>

            <div className="space-y-2">
              {(docToAction.type === "FT" || docToAction.type === "VD") && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const id = docToAction.id;
                      setDocToAction(null);
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: "NC", refId: id },
                      });
                    }}
                    className="w-full flex items-start gap-3 rounded-2xl border border-border bg-background p-3 text-left hover:border-destructive/40 hover:bg-destructive/5 transition"
                  >
                    <FileText className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        Emitir Nota de Crédito (NC)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Anular total ou parcialmente valores desta fatura.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const id = docToAction.id;
                      setDocToAction(null);
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: "ND", refId: id },
                      });
                    }}
                    className="w-full flex items-start gap-3 rounded-2xl border border-border bg-background p-3 text-left hover:border-warning/50 hover:bg-warning/10 transition"
                  >
                    <FileText className="h-5 w-5 text-warning-foreground shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        Emitir Nota de Débito (ND)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Aumentar ou acrescentar valores anteriormente faturados.
                      </div>
                    </div>
                  </button>
                </>
              )}

              {docToAction.type === "FT" &&
                getEffectiveDocumentStatus(docToAction, metrics) !== "pago" && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = docToAction.id;
                      setDocToAction(null);
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: "RC", refId: id },
                      });
                    }}
                    className="w-full flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary-soft/40 p-3 text-left hover:bg-primary-soft transition"
                  >
                    <Receipt className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        {metrics.invoiceBalancesById[docToAction.id]?.paidAmount > 0
                          ? `Emitir Recibo (Em falta: ${MT(
                              metrics.invoiceBalancesById[docToAction.id]?.remainingAmount ?? 0,
                            )})`
                          : "Emitir Recibo (RC)"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Registar pagamento total ou parcial (remanescente fica guardado).
                      </div>
                    </div>
                  </button>
                )}

              {docToAction.type === "CT" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const id = docToAction.id;
                      setDocToAction(null);
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: "FT", copyId: id },
                      });
                    }}
                    className="w-full flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary-soft/40 p-3 text-left hover:bg-primary-soft transition"
                  >
                    <Sparkles className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        Converter em Fatura (FT)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Gerar fatura com todos os artigos e cliente desta cotação.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const id = docToAction.id;
                      setDocToAction(null);
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: "VD", copyId: id },
                      });
                    }}
                    className="w-full flex items-start gap-3 rounded-2xl border border-border bg-background p-3 text-left hover:bg-muted transition"
                  >
                    <Sparkles className="h-5 w-5 text-amber-foreground shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        Converter em Venda a Dinheiro (VD)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Gerar venda a pronto pagamento a partir desta cotação.
                      </div>
                    </div>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  const id = docToAction.id;
                  const type = docToAction.type;
                  setDocToAction(null);
                  navigate({ to: "/painel/facturacao/nova", search: { type, copyId: id } });
                }}
                className="w-full flex items-start gap-3 rounded-2xl border border-border bg-background p-3 text-left hover:bg-muted transition"
              >
                <Copy className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-foreground">
                    Nova Versão (Duplicar {docToAction.type})
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Abrir um novo rascunho/documento pré-preenchido para editar e baixar PDF.
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Anulação (Documentos Emitidos) */}
      {docToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-destructive">
              <div className="rounded-full bg-destructive/10 p-2.5">
                <Ban className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-bold text-foreground text-base">Anular Documento</h3>
                <p className="text-xs text-muted-foreground">
                  O número fiscal é preservado e o estado passará para Anulado.
                </p>
              </div>
            </div>

            <p className="text-sm text-foreground">
              Tem certeza de que deseja anular o documento{" "}
              <strong className="font-mono text-primary">{docToCancel.number}</strong> (
              {docToCancel.client_name} · {MT(docToCancel.total)})?
            </p>

            {docToCancel.type === "FT" &&
              documents.some(
                (d) =>
                  d.type === "RC" &&
                  d.reference_invoice === docToCancel.number &&
                  d.status !== "rascunho" &&
                  d.status !== "cancelado",
              ) && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
                  Atenção: existem recibos ativos ligados a esta fatura. Anule primeiro os recibos
                  associados para poder anular a fatura.
                </div>
              )}

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setDocToCancel(null)}
                disabled={cancelDocumentMutation.isPending}
                className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => cancelDocumentMutation.mutate(docToCancel)}
                disabled={
                  cancelDocumentMutation.isPending ||
                  (docToCancel.type === "FT" &&
                    documents.some(
                      (d) =>
                        d.type === "RC" &&
                        d.reference_invoice === docToCancel.number &&
                        d.status !== "rascunho" &&
                        d.status !== "cancelado",
                    ))
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-5 py-2 text-xs font-semibold text-white hover:bg-destructive/90 transition disabled:opacity-50"
              >
                {cancelDocumentMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Ban className="h-4 w-4" />
                )}
                <span>Confirmar Anulação</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Eliminação (Apenas Rascunhos) */}
      {docToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-destructive">
              <div className="rounded-full bg-destructive/10 p-2.5">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-bold text-foreground text-base">Apagar Rascunho</h3>
                <p className="text-xs text-muted-foreground">Esta ação não poderá ser desfeita.</p>
              </div>
            </div>

            <p className="text-sm text-foreground">
              Tem certeza de que deseja apagar permanentemente o rascunho{" "}
              <strong className="font-mono text-primary">{docToDelete.number}</strong> (
              {docToDelete.client_name})?
            </p>

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setDocToDelete(null)}
                disabled={deleteDocumentMutation.isPending}
                className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => deleteDocumentMutation.mutate(docToDelete.id)}
                disabled={deleteDocumentMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-5 py-2 text-xs font-semibold text-white hover:bg-destructive/90 transition disabled:opacity-50"
              >
                {deleteDocumentMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                <span>Confirmar e Apagar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <PaymentScheduleModal
        isOpen={Boolean(schedulePrefill)}
        onClose={() => setSchedulePrefill(null)}
        company={company || null}
        prefill={schedulePrefill}
      />
    </>
  );
}

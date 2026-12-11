import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, FileText, Receipt, Search, User, X } from "lucide-react";

import { MT } from "@/lib/format";
import { formatDatePt } from "@/lib/payment-schedules";
import { toLocalIsoDate } from "@/lib/utils/financialMetrics";
import type { Document, DocumentStatus } from "@/types";

export interface OpenInvoiceOption {
  doc: Document;
  remaining: number;
  effectiveStatus: DocumentStatus;
  paidAmount: number;
}

type InvoiceQuickFilter = "all" | "overdue" | "partial";
type InvoiceSortMode = "recent" | "oldest" | "highest";

interface InvoiceSearchPickerProps {
  invoices: OpenInvoiceOption[];
  selectedDocumentId: string;
  onSelect: (docId: string) => void;
}

export function InvoiceSearchPicker({
  invoices,
  selectedDocumentId,
  onSelect,
}: InvoiceSearchPickerProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<InvoiceQuickFilter>("all");
  const [sortBy, setSortBy] = useState<InvoiceSortMode>("recent");

  const todayIso = toLocalIsoDate();

  const selectedEntry = useMemo(
    () => invoices.find((entry) => entry.doc.id === selectedDocumentId) || null,
    [invoices, selectedDocumentId],
  );

  const counts = useMemo(() => {
    let overdue = 0;
    let partial = 0;
    for (const entry of invoices) {
      if (entry.doc.due_date && entry.doc.due_date < todayIso) overdue += 1;
      if (entry.effectiveStatus === "parcial") partial += 1;
    }
    return { total: invoices.length, overdue, partial };
  }, [invoices, todayIso]);

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();

    const filtered = invoices.filter(({ doc, remaining, effectiveStatus }) => {
      const isOverdue = Boolean(doc.due_date && doc.due_date < todayIso);
      if (quickFilter === "overdue" && !isOverdue) return false;
      if (quickFilter === "partial" && effectiveStatus !== "parcial") return false;

      if (!q) return true;
      const haystack = [
        doc.number,
        doc.client_name,
        doc.client_company || "",
        doc.client_nuit || "",
        doc.client_phone || "",
        doc.date,
        doc.due_date || "",
        remaining.toFixed(2),
        MT(remaining),
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });

    return filtered.slice().sort((a, b) => {
      if (sortBy === "highest") {
        return b.remaining - a.remaining;
      }
      if (sortBy === "oldest") {
        return (a.doc.date || "").localeCompare(b.doc.date || "");
      }
      return (b.doc.created_at || b.doc.date || "").localeCompare(
        a.doc.created_at || a.doc.date || "",
      );
    });
  }, [invoices, query, quickFilter, sortBy, todayIso]);

  return (
    <div className="space-y-2.5">
      {selectedEntry ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-primary/35 bg-background p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary">
                <Receipt className="h-3 w-3 shrink-0" />
                {selectedEntry.doc.number}
              </span>
              {selectedEntry.effectiveStatus === "parcial" && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  Parcial
                </span>
              )}
              {selectedEntry.doc.due_date && selectedEntry.doc.due_date < todayIso && (
                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                  Vencida
                </span>
              )}
              <span className="text-xs font-bold tabular text-foreground">
                · Em falta: {MT(selectedEntry.remaining)}
              </span>
            </div>
            <div className="truncate text-xs font-semibold text-foreground">
              {selectedEntry.doc.client_name}
              {selectedEntry.doc.client_nuit ? (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · NUIT {selectedEntry.doc.client_nuit}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:border-primary/40 transition"
            >
              {expanded ? "Fechar" : "Trocar"}
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                onSelect("");
                setExpanded(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:border-destructive/40 hover:text-destructive transition"
              title="Desassociar fatura (registo livre)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-left text-sm transition hover:border-primary/50"
        >
          <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
            <Search className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate text-xs sm:text-sm">
              Pesquisar e associar fatura ({counts.total} por receber)...
            </span>
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>
      )}

      {expanded && (
        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          {/* Search + Sort Header */}
          <div className="space-y-2 border-b border-border bg-muted/25 p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar nº (ex: 2026/6), cliente, NUIT ou valor..."
                className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQuickFilter("all")}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    quickFilter === "all"
                      ? "bg-primary text-primary-foreground"
                      : "bg-card border border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Todas ({counts.total})
                </button>
                {counts.overdue > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter("overdue")}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      quickFilter === "overdue"
                        ? "bg-destructive text-white"
                        : "bg-card border border-border text-destructive hover:border-destructive/40"
                    }`}
                  >
                    Vencidas ({counts.overdue})
                  </button>
                )}
                {counts.partial > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter("partial")}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      quickFilter === "partial"
                        ? "bg-amber-600 text-white"
                        : "bg-card border border-border text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    Parciais ({counts.partial})
                  </button>
                )}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as InvoiceSortMode)}
                aria-label="Ordenar faturas"
                className="h-7 rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground focus:border-primary focus:outline-none"
              >
                <option value="recent">Mais recentes</option>
                <option value="highest">Maior em falta</option>
                <option value="oldest">Mais antigas</option>
              </select>
            </div>
          </div>

          {/* Results List */}
          <div className="max-h-56 divide-y divide-border overflow-y-auto overscroll-contain">
            {selectedDocumentId && (
              <button
                type="button"
                onClick={() => {
                  onSelect("");
                  setExpanded(false);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-muted-foreground hover:bg-muted/40 transition"
              >
                <span>Sem fatura associada / Registo livre</span>
                <X className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}

            {filteredInvoices.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                Nenhuma fatura encontrada para &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filteredInvoices.map(({ doc, remaining, effectiveStatus }) => {
                const isSelected = doc.id === selectedDocumentId;
                const isOverdue = Boolean(doc.due_date && doc.due_date < todayIso);

                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      onSelect(doc.id);
                      setExpanded(false);
                    }}
                    className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left transition ${
                      isSelected ? "bg-primary-soft/35" : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground">
                          <FileText className="h-3 w-3 text-primary" />
                          {doc.number}
                        </span>
                        {isOverdue && (
                          <span className="shrink-0 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-bold text-destructive">
                            Vencida
                          </span>
                        )}
                        {effectiveStatus === "parcial" && (
                          <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                            Parcial
                          </span>
                        )}
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      </div>

                      <span className="shrink-0 text-xs font-extrabold tabular text-primary">
                        {MT(remaining)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate font-medium text-foreground">
                        {doc.client_name}
                        {doc.client_nuit ? ` · ${doc.client_nuit}` : ""}
                      </span>
                      <span className="shrink-0 tabular">
                        {doc.due_date
                          ? `Vence ${formatDatePt(doc.due_date)}`
                          : formatDatePt(doc.date)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border bg-muted/20 px-3 py-1.5 text-[10.5px] text-muted-foreground">
            <span>
              {filteredInvoices.length} de {counts.total} faturas pendentes
            </span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="font-semibold text-primary hover:underline"
            >
              Fechar lista
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface CounterpartyOption {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
}

interface CounterpartySearchPickerProps {
  items: CounterpartyOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  placeholder: string;
  emptyText: string;
}

export function CounterpartySearchPicker({
  items,
  selectedId,
  onSelect,
  placeholder,
  emptyText,
}: CounterpartySearchPickerProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedId) || null,
    [items, selectedId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      [item.name, item.phone || "", item.email || ""].join(" ").toLowerCase().includes(q),
    );
  }, [items, query]);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-left text-xs sm:text-sm transition hover:border-primary/50"
      >
        <span className="flex min-w-0 items-center gap-2">
          <User className="h-3.5 w-3.5 shrink-0 text-primary" />
          {selectedItem ? (
            <span className="truncate font-semibold text-foreground">
              {selectedItem.name}
              {selectedItem.phone ? (
                <span className="font-normal text-muted-foreground"> · {selectedItem.phone}</span>
              ) : null}
            </span>
          ) : (
            <span className="truncate text-muted-foreground">
              {placeholder} ({items.length})
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <div className="border-b border-border bg-muted/25 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar por nome, telefone ou email..."
                className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-44 divide-y divide-border overflow-y-auto overscroll-contain">
            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-muted-foreground">{emptyText}</div>
            ) : (
              filtered.map((item) => {
                const active = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item.id);
                      setExpanded(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                      active ? "bg-primary-soft/35" : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-foreground">{item.name}</div>
                      {(item.phone || item.email) && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {[item.phone, item.email].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </div>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

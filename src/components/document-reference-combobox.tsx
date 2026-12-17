import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, X, FileText } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MT } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Document, DocumentStatus, DocumentType } from "@/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export interface ReferenceBalanceSummary {
  netTotal: number;
  paidAmount: number;
  remainingAmount: number;
  creditNotesTotal: number;
  debitNotesTotal: number;
  effectiveStatus: DocumentStatus;
}

interface DocumentReferenceComboboxProps {
  companyId?: string;
  allowedTypes: DocumentType[];
  selectedNumber: string;
  onSelect: (doc: Document | null, balance?: ReferenceBalanceSummary) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  showBalance?: boolean;
  clearable?: boolean;
  prioritizeUnpaid?: boolean;
}

function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()]/g, " ").trim();
}

export function DocumentReferenceCombobox({
  companyId,
  allowedTypes,
  selectedNumber,
  onSelect,
  placeholder = "Selecione ou pesquise um documento...",
  searchPlaceholder = "Pesquisar por nº, nome do cliente ou NUIT...",
  emptyText = "Nenhum documento encontrado.",
  disabled = false,
  showBalance = true,
  clearable = true,
  prioritizeUnpaid = false,
}: DocumentReferenceComboboxProps) {
  const [open, setOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(sanitizeSearchTerm(searchInput));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset search when popover closes
  useEffect(() => {
    if (!open) {
      setSearchInput("");
      setDebouncedSearch("");
    }
  }, [open]);

  const typesKey = allowedTypes.join(",");

  const { data: searchResults, isFetching } = useQuery({
    queryKey: ["reference_doc_search", companyId, typesKey, debouncedSearch, showBalance],
    queryFn: async () => {
      if (!companyId || allowedTypes.length === 0) {
        return { docs: [] as Document[], balances: {} as Record<string, ReferenceBalanceSummary> };
      }

      let query = supabase
        .from("documents")
        .select("*")
        .eq("company_id", companyId)
        .in("type", allowedTypes)
        .not("status", "in", "(rascunho,cancelado)")
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(40);

      if (debouncedSearch) {
        query = query.or(
          `number.ilike.%${debouncedSearch}%,client_name.ilike.%${debouncedSearch}%,client_nuit.ilike.%${debouncedSearch}%`,
        );
      }

      const { data: docsData, error } = await query;
      if (error) throw error;
      const docs = (docsData || []) as Document[];

      const balances: Record<string, ReferenceBalanceSummary> = {};
      if (showBalance && docs.length > 0) {
        const ftNumbers = docs.filter((d) => d.type === "FT").map((d) => d.number);
        if (ftNumbers.length > 0) {
          const { data: linkedDocs } = await supabase
            .from("documents")
            .select("type, total, amount_paid, status, reference_invoice")
            .eq("company_id", companyId)
            .in("reference_invoice", ftNumbers)
            .in("type", ["RC", "NC", "ND"])
            .not("status", "in", "(rascunho,cancelado)");

          const rcMap: Record<string, number> = {};
          const ncMap: Record<string, number> = {};
          const ndMap: Record<string, number> = {};

          for (const ld of linkedDocs || []) {
            const ref = ld.reference_invoice;
            if (!ref) continue;
            const total =
              ld.type === "RC"
                ? Number(ld.amount_paid ?? ld.total) || 0
                : Number(ld.total) || 0;
            if (ld.type === "RC") rcMap[ref] = (rcMap[ref] || 0) + total;
            else if (ld.type === "NC") ncMap[ref] = (ncMap[ref] || 0) + total;
            else if (ld.type === "ND") ndMap[ref] = (ndMap[ref] || 0) + total;
          }

          for (const doc of docs) {
            if (doc.type !== "FT") continue;
            const orig = Number(doc.total) || 0;
            const paidAmount = rcMap[doc.number] || 0;
            const creditNotesTotal = ncMap[doc.number] || 0;
            const debitNotesTotal = ndMap[doc.number] || 0;
            const netTotal = Math.max(0, orig + debitNotesTotal - creditNotesTotal);
            const remainingAmount = Math.max(0, netTotal - paidAmount);

            let effectiveStatus: DocumentStatus = "emitido";
            if (remainingAmount <= 0.01 && (paidAmount > 0 || creditNotesTotal >= orig)) {
              effectiveStatus = "pago";
            } else if (paidAmount > 0.01) {
              effectiveStatus = "parcial";
            } else if ((doc.status || "").toLowerCase() === "pago") {
              effectiveStatus = "pago";
            }

            balances[doc.number] = {
              netTotal,
              paidAmount,
              remainingAmount: effectiveStatus === "pago" ? 0 : remainingAmount,
              creditNotesTotal,
              debitNotesTotal,
              effectiveStatus,
            };
          }
        }
      }

      if (prioritizeUnpaid) {
        docs.sort((a, b) => {
          const aPaid = balances[a.number]?.effectiveStatus === "pago" ? 1 : 0;
          const bPaid = balances[b.number]?.effectiveStatus === "pago" ? 1 : 0;
          return aPaid - bPaid;
        });
      }

      return { docs, balances };
    },
    enabled: !!companyId && open,
    staleTime: 10_000,
  });

  // Fetch selected document details when selectedNumber isn't yet in current searchResults
  const matchedInResults = searchResults?.docs.find((d) => d.number === selectedNumber);
  const { data: selectedDocRecord } = useQuery({
    queryKey: ["reference_doc_selected", companyId, selectedNumber],
    queryFn: async () => {
      if (!companyId || !selectedNumber) return null;
      const { data } = await supabase
        .from("documents")
        .select("*")
        .eq("company_id", companyId)
        .eq("number", selectedNumber)
        .maybeSingle();
      return (data as Document | null) || null;
    },
    enabled: !!companyId && !!selectedNumber && !matchedInResults,
  });

  const activeSelectedDoc = matchedInResults || selectedDocRecord;
  const docs = searchResults?.docs || [];
  const balances = searchResults?.balances || {};

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "mt-1 flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 text-left text-sm transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60",
            !selectedNumber && "text-muted-foreground",
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
            {selectedNumber ? (
              <span className="truncate font-medium text-foreground">
                {activeSelectedDoc
                  ? `${activeSelectedDoc.number} — ${activeSelectedDoc.client_name} (${MT(activeSelectedDoc.total)})`
                  : selectedNumber}
              </span>
            ) : (
              <span className="truncate">{placeholder}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {clearable && selectedNumber && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(null);
                }}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Limpar referência"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronsUpDown className="h-4 w-4 text-muted-foreground opacity-70" />
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[min(92vw,460px)] p-0 rounded-2xl border border-border shadow-xl"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={searchInput}
            onValueChange={setSearchInput}
            placeholder={searchPlaceholder}
          />
          <CommandList className="max-h-[320px]">
            {isFetching ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>A pesquisar documentos...</span>
              </div>
            ) : docs.length === 0 ? (
              <CommandEmpty className="py-8 text-xs text-muted-foreground">
                {emptyText}
              </CommandEmpty>
            ) : (
              <CommandGroup heading={`Documentos (${docs.length}${docs.length === 40 ? "+" : ""})`}>
                {docs.map((doc) => {
                  const bal = balances[doc.number];
                  const isSelected = doc.number === selectedNumber;
                  const statusLabel = bal?.effectiveStatus || doc.status;

                  return (
                    <CommandItem
                      key={doc.id}
                      value={doc.number}
                      onSelect={() => {
                        onSelect(doc, bal);
                        setOpen(false);
                      }}
                      className="flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 cursor-pointer"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Check
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0 text-primary",
                            isSelected ? "opacity-100" : "opacity-0",
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {doc.number}
                            </span>
                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
                              {doc.type}
                            </span>
                            {doc.type === "FT" && bal && (
                              <span
                                className={cn(
                                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                                  statusLabel === "pago"
                                    ? "bg-primary-soft text-primary-soft-foreground"
                                    : statusLabel === "parcial"
                                      ? "bg-amber/20 text-amber-foreground"
                                      : "bg-warning/15 text-warning-foreground",
                                )}
                              >
                                {statusLabel === "pago"
                                  ? "Pago"
                                  : statusLabel === "parcial"
                                    ? `Falta ${MT(bal.remainingAmount)}`
                                    : "Por receber"}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs font-medium text-foreground mt-0.5">
                            {doc.client_name}
                            {doc.client_nuit ? ` · NUIT ${doc.client_nuit}` : ""}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Data: {doc.date}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold tabular text-foreground">
                          {MT(doc.total)}
                        </div>
                        {bal && bal.paidAmount > 0 && bal.remainingAmount > 0 && (
                          <div className="text-[10px] font-medium text-primary">
                            Pago: {MT(bal.paidAmount)}
                          </div>
                        )}
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

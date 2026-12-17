import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Topbar } from "@/components/topbar";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  Save,
  Loader2,
  UserPlus,
  FileEdit,
  Download,
  Copy,
  Receipt,
  AlertTriangle,
  FileText,
  Sparkles,
  Lock,
  Unlink,
  CheckCircle2,
} from "lucide-react";
import { MT } from "@/lib/format";
import { EmailPromptModal } from "@/components/email-prompt-modal";
import { PaymentScheduleModal } from "@/components/payment-schedule-modal";
import { sendDocumentByEmail } from "@/lib/document-email";
import type {
  Document,
  DocumentItem,
  DocumentType,
  DocumentStatus,
  DocumentItemFormState,
  InvoiceTemplateId,
} from "@/types";
import { ClientModal } from "@/components/client-modal";
import { ProductModal } from "@/components/product-modal";
import { DocumentPreview } from "@/components/document-preview";
import { InvoiceTemplateSelector } from "@/components/invoice-template-selector";
import { InvoiceLanguageSelector } from "@/components/invoice-language-selector";
import type { InvoiceLanguage } from "@/lib/invoice-translations";
import { SuccessModal, type SuccessModalMode } from "@/components/success-modal";
import {
  DocumentReferenceCombobox,
  type ReferenceBalanceSummary,
} from "@/components/document-reference-combobox";
import { parseIsoDateParts, toLocalIsoDate } from "@/lib/utils/financialMetrics";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { exportElementToPdf, printInvoiceElement } from "@/lib/pdf-export";
import { exportDocumentDataToVectorPdf } from "@/lib/invoice-vector-pdf";
import { useProPlan } from "@/hooks/use-pro-plan";
import { computePlanAccess } from "@/lib/plans";
import {
  computeLinkedReceiptState,
  scaleTotalsForPartialReceipt,
} from "@/lib/receipt-balance";
import {
  DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH,
  buildDocumentItemDescription,
} from "@/lib/utils/catalogLimits";

const VALID_DOC_TYPES: DocumentType[] = ["FT", "VD", "RC", "NC", "ND", "CT", "GR"];

export const Route = createFileRoute("/painel/facturacao/nova")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    editId?: string;
    type?: DocumentType;
    refId?: string;
    copyId?: string;
  } => {
    const rawType = typeof search.type === "string" ? search.type.toUpperCase() : undefined;
    return {
      editId: typeof search.editId === "string" ? search.editId : undefined,
      type: VALID_DOC_TYPES.includes(rawType as DocumentType)
        ? (rawType as DocumentType)
        : undefined,
      refId: typeof search.refId === "string" ? search.refId : undefined,
      copyId: typeof search.copyId === "string" ? search.copyId : undefined,
    };
  },
  component: NovaFacturaPage,
});

function NovaFacturaPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isPro, hasEnterpriseAccess } = useProPlan();
  const search = Route.useSearch();
  const editId = search?.editId;
  const isEditing = Boolean(editId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Modals & Post-save state
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [activeItemRowId, setActiveItemRowId] = useState<string | null>(null);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [lastGeneratedNumber, setLastGeneratedNumber] = useState("");
  const [lastSavedDocId, setLastSavedDocId] = useState<string | null>(null);
  const [lastSaveMode, setLastSaveMode] = useState<SuccessModalMode>("issued");
  const [lastSavedStatus, setLastSavedStatus] = useState<DocumentStatus | undefined>(undefined);
  const [isExportingNow, setIsExportingNow] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isEmailPromptOpen, setIsEmailPromptOpen] = useState(false);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);

  // Template & Language State
  const [selectedTemplate, setSelectedTemplate] = useState<InvoiceTemplateId>("classic");
  const [documentLanguage, setDocumentLanguage] = useState<InvoiceLanguage>("pt");

  // Core Document State
  const [docType, setDocType] = useState<DocumentType>(search?.type || "FT");
  const [clientId, setClientId] = useState<string>("");
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>("");
  const [date, setDate] = useState(toLocalIsoDate());
  const [observations, setObservations] = useState("");

  // Reference Fields (RC, NC, ND, or optional source import)
  const [referenceInvoice, setReferenceInvoice] = useState("");
  const [referenceDate, setReferenceDate] = useState("");
  const [reason, setReason] = useState("");
  const [importedDocNumber, setImportedDocNumber] = useState("");
  const [selectedInvoiceBalance, setSelectedInvoiceBalance] =
    useState<ReferenceBalanceSummary | null>(null);
  const [selectedRefOriginalTotal, setSelectedRefOriginalTotal] = useState<number | null>(null);
  const [rcAmountPaidInput, setRcAmountPaidInput] = useState("");
  const [isApplyingReference, setIsApplyingReference] = useState(false);

  // Guard refs so background refetches don't overwrite user edits
  const populatedEditRef = useRef<string | null>(null);
  const populatedSourceRef = useRef<string | null>(null);

  // Sync docType from URL param when navigating between rectification/receipt actions
  useEffect(() => {
    if (!editId && search?.type) {
      setDocType(search.type);
    }
  }, [editId, search?.type]);

  // Transport Fields (GR)
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [driver, setDriver] = useState("");
  const [vehiclePlate, setVehiclePlate] = useState("");

  // Ocasional Client State
  const [ocasionalClient, setOcasionalClient] = useState({
    name: "",
    nuit: "",
    email: "",
    phone: "",
    address: "",
  });

  const [items, setItems] = useState<DocumentItemFormState[]>([
    {
      id: Math.random().toString(36).substring(7),
      type: "servico",
      variant_id: "custom",
      description: "",
      unit: "un",
      quantity: "1",
      unit_price: "0",
      discount_type: "percentagem",
      discount_value: "0",
    },
  ]);
  const [hasIva, setHasIva] = useState<boolean>(true);
  const [ivaRate, setIvaRate] = useState<number>(16);
  const [hasIspc, setHasIspc] = useState<boolean>(false);
  const [ispcRate, setIspcRate] = useState<number>(3);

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
      return data;
    },
    enabled: !!user,
  });

  // Sync default template from company settings
  useEffect(() => {
    if (company?.invoice_template) {
      setSelectedTemplate(company.invoice_template as InvoiceTemplateId);
    }
  }, [company?.invoice_template]);

  // Fetch clients
  const { data: clients = [], isFetched: clientsFetched } = useQuery({
    queryKey: ["clients", company?.id],
    queryFn: async () => {
      if (!company) return [];
      const { data } = await supabase
        .from("clients")
        .select("*")
        .eq("company_id", company.id)
        .order("name");
      return data || [];
    },
    enabled: !!company,
  });

  // Fetch products & services catalog (products + variants)
  const { data: catalogItems = [] } = useQuery({
    queryKey: ["all_items_catalog", company?.id],
    queryFn: async () => {
      if (!company) return [];
      const { data, error } = await supabase
        .from("product_variants")
        .select(
          `
          id,
          sku,
          price,
          products!inner (
            *
          )
        `,
        )
        .eq("products.company_id", company.id)
        .order("id");

      if (error) throw error;
      return data || [];
    },
    enabled: !!company,
  });

  // Enterprise Stock & Warehouses: fetch active warehouses and live balances
  const isStockEligibleDoc =
    hasEnterpriseAccess && (docType === "FT" || docType === "VD" || docType === "GR");

  const { data: activeWarehouses = [] } = useQuery({
    queryKey: ["warehouses_active", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data } = await supabase
        .from("warehouses")
        .select("id, name, is_default")
        .eq("company_id", company.id)
        .eq("is_active", true)
        .order("is_default", { ascending: false })
        .order("name", { ascending: true });
      return (data || []) as Array<{ id: string; name: string; is_default: boolean }>;
    },
    enabled: !!company?.id && hasEnterpriseAccess,
  });

  useEffect(() => {
    if (!selectedWarehouseId && activeWarehouses.length > 0) {
      const def = activeWarehouses.find((w) => w.is_default) || activeWarehouses[0];
      setSelectedWarehouseId(def.id);
    }
  }, [activeWarehouses, selectedWarehouseId]);

  const { data: warehouseStockRows = [] } = useQuery({
    queryKey: ["stock_inventory", company?.id, selectedWarehouseId],
    queryFn: async () => {
      if (!company?.id || !selectedWarehouseId) return [];
      const { data } = await supabase
        .from("stock_inventory")
        .select("variant_id, quantity")
        .eq("company_id", company.id)
        .eq("warehouse_id", selectedWarehouseId);
      return (data || []) as Array<{ variant_id: string; quantity: number }>;
    },
    enabled: !!company?.id && !!selectedWarehouseId && isStockEligibleDoc,
  });

  const warehouseStockByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of warehouseStockRows) {
      map.set(row.variant_id, (map.get(row.variant_id) || 0) + (Number(row.quantity) || 0));
    }
    return map;
  }, [warehouseStockRows]);

  // Fetch document if in edit mode
  const { data: editingDoc } = useQuery({
    queryKey: ["editing_document", editId],
    queryFn: async () => {
      if (!editId) return null;
      const { data: doc, error: docErr } = await supabase
        .from("documents")
        .select("*")
        .eq("id", editId)
        .single();
      if (docErr) throw docErr;

      const { data: docItems, error: itemsErr } = await supabase
        .from("document_items")
        .select("*")
        .eq("document_id", editId)
        .order("order_index", { ascending: true });
      if (itemsErr) throw itemsErr;

      let refBalance: ReferenceBalanceSummary | null = null;
      let refOriginalTotal: number | null = null;
      if (doc.type === "RC" && doc.reference_invoice) {
        const { data: refDoc } = await supabase
          .from("documents")
          .select("id, total, status")
          .eq("company_id", doc.company_id)
          .eq("number", doc.reference_invoice)
          .maybeSingle();

        if (refDoc) {
          refOriginalTotal = Number(refDoc.total) || 0;
          const { data: linkedDocs } = await supabase
            .from("documents")
            .select("id, type, total, amount_paid, status")
            .eq("company_id", doc.company_id)
            .eq("reference_invoice", doc.reference_invoice)
            .in("type", ["RC", "NC", "ND"])
            .not("status", "in", "(rascunho,cancelado)");

          let paidOtherRcs = 0;
          let creditNotesTotal = 0;
          let debitNotesTotal = 0;
          for (const ld of linkedDocs || []) {
            if (ld.id === doc.id) continue;
            const val =
              ld.type === "RC"
                ? Number((ld as { amount_paid?: number | null }).amount_paid ?? ld.total) || 0
                : Number(ld.total) || 0;
            if (ld.type === "RC") paidOtherRcs += val;
            else if (ld.type === "NC") creditNotesTotal += val;
            else if (ld.type === "ND") debitNotesTotal += val;
          }

          const netTotal = Math.max(0, refOriginalTotal + debitNotesTotal - creditNotesTotal);
          const remainingAmount = Math.max(0, netTotal - paidOtherRcs);
          let effectiveStatus: DocumentStatus = "emitido";
          if (remainingAmount <= 0.01 && (paidOtherRcs > 0 || creditNotesTotal >= refOriginalTotal)) {
            effectiveStatus = "pago";
          } else if (paidOtherRcs > 0.01) {
            effectiveStatus = "parcial";
          }
          refBalance = {
            netTotal,
            paidAmount: paidOtherRcs,
            remainingAmount: effectiveStatus === "pago" ? 0 : remainingAmount,
            creditNotesTotal,
            debitNotesTotal,
            effectiveStatus,
          };
        }
      }

      return { doc: doc as Document, items: docItems || [], refBalance, refOriginalTotal };
    },
    enabled: !!editId,
  });

  // Fetch source document when opened via ?refId=... or ?copyId=...
  const sourceDocId = !editId ? search?.refId || search?.copyId : undefined;
  const { data: sourceDocData } = useQuery({
    queryKey: ["source_document", sourceDocId],
    queryFn: async () => {
      if (!sourceDocId) return null;
      const { data: doc, error: docErr } = await supabase
        .from("documents")
        .select("*")
        .eq("id", sourceDocId)
        .single();
      if (docErr) throw docErr;

      const { data: docItems, error: itemsErr } = await supabase
        .from("document_items")
        .select("*")
        .eq("document_id", sourceDocId)
        .order("order_index", { ascending: true });
      if (itemsErr) throw itemsErr;

      let balance: ReferenceBalanceSummary | null = null;
      if (doc.type === "FT") {
        const { data: linkedDocs } = await supabase
          .from("documents")
          .select("type, total, amount_paid, status")
          .eq("company_id", doc.company_id)
          .eq("reference_invoice", doc.number)
          .in("type", ["RC", "NC", "ND"])
          .not("status", "in", "(rascunho,cancelado)");

        let paidAmount = 0;
        let creditNotesTotal = 0;
        let debitNotesTotal = 0;
        for (const ld of linkedDocs || []) {
          const val =
            ld.type === "RC"
              ? Number((ld as { amount_paid?: number | null }).amount_paid ?? ld.total) || 0
              : Number(ld.total) || 0;
          if (ld.type === "RC") paidAmount += val;
          else if (ld.type === "NC") creditNotesTotal += val;
          else if (ld.type === "ND") debitNotesTotal += val;
        }
        const netTotal = Math.max(0, (Number(doc.total) || 0) + debitNotesTotal - creditNotesTotal);
        const remainingAmount = Math.max(0, netTotal - paidAmount);
        let effectiveStatus: DocumentStatus = "emitido";
        if (
          remainingAmount <= 0.01 &&
          (paidAmount > 0 || creditNotesTotal >= (Number(doc.total) || 0))
        ) {
          effectiveStatus = "pago";
        } else if (paidAmount > 0.01) {
          effectiveStatus = "parcial";
        }
        balance = {
          netTotal,
          paidAmount,
          remainingAmount: effectiveStatus === "pago" ? 0 : remainingAmount,
          creditNotesTotal,
          debitNotesTotal,
          effectiveStatus,
        };
      }

      return { doc: doc as Document, items: docItems || [], balance };
    },
    enabled: !!sourceDocId,
  });

  const matchAndPopulateClient = useCallback(
    (
      sourceDoc: Pick<
        Document,
        "client_name" | "client_nuit" | "client_email" | "client_phone" | "client_address"
      >,
    ) => {
      const targetName = (sourceDoc.client_name || "").trim().toLowerCase();
      const targetNuit = (sourceDoc.client_nuit || "").trim();
      const matched = clients.find(
        (c) =>
          (targetNuit && c.nuit && c.nuit.trim() === targetNuit) ||
          (targetName && c.name && c.name.trim().toLowerCase() === targetName),
      );

      if (matched) {
        setClientId(matched.id);
      } else {
        setClientId("ocasional");
        setOcasionalClient({
          name: sourceDoc.client_name || "",
          nuit: sourceDoc.client_nuit || "",
          email: sourceDoc.client_email || "",
          phone: sourceDoc.client_phone || "",
          address: sourceDoc.client_address || "",
        });
      }
    },
    [clients],
  );

  const applySourceDocument = useCallback(
    (
      sourceDoc: Document,
      sourceItems: Array<Partial<DocumentItem> & { variant_id?: string | null }>,
      options: {
        asReference: boolean;
        targetType: DocumentType;
        balance?: ReferenceBalanceSummary | null;
      },
    ) => {
      const { asReference, targetType, balance } = options;

      matchAndPopulateClient(sourceDoc);

      if (asReference) {
        setReferenceInvoice(sourceDoc.number);
        setReferenceDate(sourceDoc.date || "");
        setImportedDocNumber("");
        setSelectedInvoiceBalance(balance || null);
        setSelectedRefOriginalTotal(Number(sourceDoc.total) || 0);
        if (targetType === "RC") {
          const defaultPayNow =
            balance != null ? Math.max(0, balance.remainingAmount) : Number(sourceDoc.total) || 0;
          setRcAmountPaidInput(defaultPayNow > 0 ? defaultPayNow.toFixed(2) : "0");
        } else {
          setRcAmountPaidInput("");
        }
      } else {
        setReferenceInvoice("");
        setReferenceDate("");
        setImportedDocNumber(sourceDoc.number);
        setSelectedInvoiceBalance(null);
        setSelectedRefOriginalTotal(null);
        setRcAmountPaidInput("");
      }

      if (targetType === "GR") {
        setOrigin(sourceDoc.origin || "");
        setDestination(sourceDoc.destination || sourceDoc.client_address || "");
        setDriver(sourceDoc.driver || "");
        setVehiclePlate(sourceDoc.vehicle_plate || "");
      }

      if (sourceItems && sourceItems.length > 0) {
        setItems(
          sourceItems.map((item) => ({
            id: Math.random().toString(36).substring(7),
            type: item.type || "servico",
            variant_id: item.variant_id || "custom",
            description: item.description || "",
            unit: item.unit || "un",
            quantity: item.quantity?.toString() || "1",
            unit_price: item.unit_price?.toString() || "0",
            discount_type: item.discount_type || "percentagem",
            discount_value: item.discount_value?.toString() || "0",
          })),
        );
      }

      setHasIva(sourceDoc.has_iva ?? true);
      setIvaRate(sourceDoc.iva_rate ?? 16);

      if (targetType === "VD" || targetType === "CT" || (asReference && targetType === "RC")) {
        setHasIspc(sourceDoc.has_ispc ?? false);
        setIspcRate(sourceDoc.ispc_rate ?? 3);
      } else {
        setHasIspc(false);
      }

      if (targetType === "RC") {
        setObservations(`Pagamento referente ao documento ${sourceDoc.number}`);
      } else if (
        !asReference &&
        sourceDoc.type === "CT" &&
        (targetType === "FT" || targetType === "VD")
      ) {
        setObservations(
          sourceDoc.observations
            ? `${sourceDoc.observations}\nReferente à Cotação ${sourceDoc.number}`
            : `Referente à Cotação ${sourceDoc.number}`,
        );
      } else {
        setObservations(sourceDoc.observations || "");
      }
    },
    [matchAndPopulateClient],
  );

  // Populate form with existing document data (Edit Mode)
  useEffect(() => {
    if (!editId || !editingDoc?.doc) return;
    if (company && !clientsFetched) return;
    if (populatedEditRef.current === editId) return;
    populatedEditRef.current = editId;

    const d = editingDoc.doc;
    setDocType(d.type as DocumentType);
    setDate(d.date || toLocalIsoDate());
    setObservations(d.observations || "");
    setReferenceInvoice(d.reference_invoice || "");
    setReferenceDate(d.reference_date || "");
    setReason(d.reason || "");
    setOrigin(d.origin || "");
    setDestination(d.destination || "");
    setDriver(d.driver || "");
    setVehiclePlate(d.vehicle_plate || "");
    setHasIva(d.has_iva ?? true);
    setIvaRate(d.iva_rate ?? 16);
    setHasIspc(d.has_ispc ?? false);
    setIspcRate(d.ispc_rate ?? 3);
    setNextDocNumber(d.number);
    setLastSavedStatus(d.status);
    setSelectedInvoiceBalance(editingDoc.refBalance || null);
    setSelectedRefOriginalTotal(editingDoc.refOriginalTotal ?? d.referenced_invoice_total ?? null);
    if (d.type === "RC" && d.reference_invoice) {
      const initialPaid = Number(d.amount_paid ?? d.total ?? 0);
      setRcAmountPaidInput(initialPaid > 0 ? initialPaid.toFixed(2) : "");
    } else {
      setRcAmountPaidInput("");
    }

    matchAndPopulateClient(d);

    if (editingDoc.items && editingDoc.items.length > 0) {
      setItems(
        editingDoc.items.map((it: Partial<DocumentItem> & { variant_id?: string | null }) => ({
          id: it.id || Math.random().toString(36).substring(7),
          type: it.type || "servico",
          variant_id: it.variant_id || "custom",
          description: it.description || "",
          unit: it.unit || "un",
          quantity: it.quantity?.toString() || "1",
          unit_price: it.unit_price?.toString() || "0",
          discount_type: it.discount_type || "percentagem",
          discount_value: it.discount_value?.toString() || "0",
        })),
      );
    }
  }, [editId, editingDoc, company, clientsFetched, matchAndPopulateClient]);

  // Populate form from URL ?refId=... or ?copyId=...
  useEffect(() => {
    if (editId || !sourceDocId || !sourceDocData?.doc) return;
    if (company && !clientsFetched) return;
    const key = `${sourceDocId}:${search?.type || ""}`;
    if (populatedSourceRef.current === key) return;
    populatedSourceRef.current = key;

    const targetType = search?.type || (sourceDocData.doc.type as DocumentType);
    const asReference = Boolean(search?.refId) && ["RC", "NC", "ND", "GR"].includes(targetType);
    setDocType(targetType);
    applySourceDocument(sourceDocData.doc, sourceDocData.items, {
      asReference,
      targetType,
      balance: sourceDocData.balance,
    });
  }, [
    editId,
    sourceDocId,
    sourceDocData,
    search?.type,
    search?.refId,
    company,
    clientsFetched,
    applySourceDocument,
  ]);

  const [nextDocNumber, setNextDocNumber] = useState<string>("");
  const [previewScale, setPreviewScale] = useState<number>(1);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  // Fetch next sequence live (also handles draft changing type or year)
  useEffect(() => {
    async function fetchNextSequence() {
      if (!company?.id) return;
      const year = parseIsoDateParts(date)?.year || new Date().getFullYear();

      if (isEditing && editingDoc?.doc) {
        if (editingDoc.doc.type === docType && editingDoc.doc.year === year) {
          setNextDocNumber(editingDoc.doc.number);
          return;
        }
      }

      const { data: lastDoc } = await supabase
        .from("documents")
        .select("sequence")
        .eq("company_id", company.id)
        .eq("type", docType)
        .eq("year", year)
        .order("sequence", { ascending: false })
        .limit(1)
        .maybeSingle();

      const sequence = lastDoc?.sequence ? lastDoc.sequence + 1 : 1;
      setNextDocNumber(`${docType} ${year}/${sequence}`);
    }

    fetchNextSequence();
  }, [docType, date, company?.id, isEditing, editingDoc]);

  // Auto-scale Preview
  useEffect(() => {
    if (!previewContainerRef.current) return;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width } = entry.contentRect;
        const scaleX = (width - 48) / 794;
        setPreviewScale(Math.min(scaleX, 1));
      }
    });
    resizeObserver.observe(previewContainerRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  const selectedClient = clients.find((c) => c.id === clientId);

  const handleReferenceSelect = async (
    selectedDoc: Document | null,
    balance?: ReferenceBalanceSummary,
    options?: { asReference?: boolean },
  ) => {
    const asReference = options?.asReference ?? ["RC", "NC", "ND"].includes(docType);

    if (!selectedDoc) {
      if (asReference) {
        setReferenceInvoice("");
        setReferenceDate("");
        setSelectedInvoiceBalance(null);
        setSelectedRefOriginalTotal(null);
        setRcAmountPaidInput("");
      } else {
        setImportedDocNumber("");
      }
      return;
    }

    setIsApplyingReference(true);
    try {
      const { data: pastItems, error } = await supabase
        .from("document_items")
        .select("*")
        .eq("document_id", selectedDoc.id)
        .order("order_index", { ascending: true });

      if (error) throw error;

      applySourceDocument(selectedDoc, pastItems || [], {
        asReference,
        targetType: docType,
        balance: balance || null,
      });

      toast.success(`Dados de ${selectedDoc.number} carregados automaticamente.`);
    } catch (err) {
      console.error(err);
      const message =
        err instanceof Error ? err.message : "Erro ao carregar itens do documento selecionado.";
      toast.error(message);
    } finally {
      setIsApplyingReference(false);
    }
  };

  const unlinkReferenceInvoice = () => {
    setReferenceInvoice("");
    setReferenceDate("");
    setSelectedInvoiceBalance(null);
    setSelectedRefOriginalTotal(null);
    setRcAmountPaidInput("");
    if (observations.startsWith("Pagamento referente ao documento ")) {
      setObservations("");
    }
    toast.info("Ligação à fatura removida. Agora pode editar este recibo livremente.");
  };

  // Reset ISPC if docType changes and is not VD or CT
  useEffect(() => {
    if (hasIspc && docType !== "VD" && docType !== "CT") {
      setHasIspc(false);
    }
  }, [docType, hasIspc]);

  const addItem = () => {
    setItems([
      ...items,
      {
        id: Math.random().toString(36).substring(7),
        type: "servico",
        variant_id: "custom",
        description: "",
        unit: "un",
        quantity: "1",
        unit_price: "0",
        discount_type: "percentagem",
        discount_value: "0",
      },
    ]);
  };

  const removeItem = (id: string) => {
    if (items.length === 1) return;
    setItems(items.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, field: keyof DocumentItemFormState, value: string) => {
    setItems(items.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const isLockedEmittedDoc = Boolean(
    isEditing && editingDoc?.doc && editingDoc.doc.status !== "rascunho",
  );
  const isLinkedReceipt = docType === "RC" && Boolean(referenceInvoice.trim());
  const isLockedLinkedInvoiceData = isLockedEmittedDoc || isLinkedReceipt;

  const fullCalculations = useMemo(() => {
    let subtotal = 0;
    let totalDiscount = 0;

    items.forEach((item) => {
      const qty = parseFloat(item.quantity) || 0;
      const price = parseFloat(item.unit_price) || 0;
      const discountVal = parseFloat(item.discount_value) || 0;

      const lineGross = qty * price;
      let lineDiscount = 0;

      if (item.discount_type === "percentagem") {
        lineDiscount = lineGross * (discountVal / 100);
      } else {
        lineDiscount = discountVal;
      }

      subtotal += lineGross;
      totalDiscount += lineDiscount;
    });

    const taxableBase = subtotal - totalDiscount;
    const totalIva = hasIva ? taxableBase * (ivaRate / 100) : 0;
    const totalIspc = hasIspc ? taxableBase * (ispcRate / 100) : 0;
    const total = taxableBase + totalIva + totalIspc;

    return { subtotal, totalDiscount, taxableBase, totalIva, totalIspc, total };
  }, [items, hasIva, ivaRate, hasIspc, ispcRate]);

  const rcState = useMemo(() => {
    const fallbackTotal =
      selectedInvoiceBalance?.netTotal ?? selectedRefOriginalTotal ?? fullCalculations.total;
    const netTotal =
      isLockedEmittedDoc && editingDoc?.doc?.referenced_invoice_total != null
        ? Number(editingDoc.doc.referenced_invoice_total)
        : fallbackTotal;
    const prevPaid =
      isLockedEmittedDoc && editingDoc?.doc?.previous_paid_amount != null
        ? Number(editingDoc.doc.previous_paid_amount)
        : selectedInvoiceBalance?.paidAmount ?? 0;
    const paymentInput =
      isLockedEmittedDoc && editingDoc?.doc
        ? Number(editingDoc.doc.amount_paid ?? editingDoc.doc.total ?? 0)
        : rcAmountPaidInput;

    const computed = computeLinkedReceiptState({
      netInvoiceTotal: netTotal,
      previousPaid: prevPaid,
      paymentInput,
    });

    if (isLockedEmittedDoc && editingDoc?.doc?.remaining_balance != null) {
      return {
        ...computed,
        remainingAfter: Number(editingDoc.doc.remaining_balance),
        isPartialPayment: Number(editingDoc.doc.remaining_balance) > 0.01,
        isFullSettlement: Number(editingDoc.doc.remaining_balance) <= 0.01,
      };
    }
    return computed;
  }, [
    selectedInvoiceBalance,
    selectedRefOriginalTotal,
    fullCalculations.total,
    isLockedEmittedDoc,
    editingDoc,
    rcAmountPaidInput,
  ]);

  const calculations = useMemo(() => {
    if (!isLinkedReceipt) return fullCalculations;
    if (isLockedEmittedDoc && editingDoc?.doc) {
      const savedTotal = Number(editingDoc.doc.amount_paid ?? editingDoc.doc.total ?? 0);
      return scaleTotalsForPartialReceipt({
        fullTotals: fullCalculations,
        paidNow: savedTotal,
      });
    }
    return scaleTotalsForPartialReceipt({
      fullTotals: fullCalculations,
      paidNow: rcState.paidNow,
    });
  }, [isLinkedReceipt, isLockedEmittedDoc, editingDoc, fullCalculations, rcState.paidNow]);

  const previewStatus: DocumentStatus | undefined =
    lastSavedStatus || (isEditing ? editingDoc?.doc?.status : undefined);

  const documentData = {
    type: docType,
    status: previewStatus,
    date,
    reference_invoice: referenceInvoice,
    reference_date: referenceDate,
    reason,
    origin,
    destination,
    driver,
    vehicle_plate: vehiclePlate,
    observations,
    number: nextDocNumber || "A carregar...",
    amount_paid: isLinkedReceipt ? rcState.paidNow : docType === "RC" ? calculations.total : undefined,
    referenced_invoice_total: isLinkedReceipt ? rcState.netInvoiceTotal : undefined,
    previous_paid_amount: isLinkedReceipt ? rcState.previousPaid : undefined,
    remaining_balance: isLinkedReceipt ? rcState.remainingAfter : undefined,
  };

  const handleExportCurrentPdf = async (fileTitle?: string) => {
    setIsExportingNow(true);
    const toastId = toast.loading("A preparar PDF...");
    try {
      const targetName = (
        fileTitle ||
        lastGeneratedNumber ||
        documentData.number ||
        "documento"
      ).replace(/\//g, "-");
      const activeClient = clientId === "ocasional" ? ocasionalClient : selectedClient;
      const vectorOk = await exportDocumentDataToVectorPdf({
        language: documentLanguage,
        template: selectedTemplate,
        company: company || null,
        client: activeClient || null,
        documentData: {
          ...documentData,
          number: lastGeneratedNumber || documentData.number,
        },
        items,
        calculations,
        hasIva,
        ivaRate,
        hasIspc,
        ispcRate,
        filename: `${targetName}.pdf`,
      });

      if (!vectorOk) {
        const exportElement =
          document.getElementById("pdf-export-content") || document.getElementById("pdf-content");
        if (!exportElement) {
          throw new Error("Erro ao localizar elemento do documento.");
        }
        await exportElementToPdf(exportElement as HTMLElement, `${targetName}.pdf`);
      }

      toast.dismiss(toastId);
      toast.success("Download do PDF concluído com sucesso!");
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      toast.dismiss(toastId);
      const message = error instanceof Error ? error.message : "Erro ao gerar PDF.";
      toast.error(message);
    } finally {
      setIsExportingNow(false);
    }
  };

  const getCurrentRecipientInfo = () => {
    const activeClient = clientId === "ocasional" ? ocasionalClient : selectedClient;
    return {
      email: (activeClient?.email || "").trim(),
      name: activeClient?.name || "Prezado(a) Cliente",
    };
  };

  const executeEmailSend = async (targetEmail: string, customMessage?: string) => {
    const exportElement =
      document.getElementById("pdf-export-content") || document.getElementById("pdf-content");

    setIsSendingEmail(true);
    const toastId = toast.loading(`A enviar PDF para ${targetEmail}...`);
    try {
      const docNum = lastGeneratedNumber || documentData.number || "documento";
      const fileName = docNum.replace(/\//g, "-");
      const docTypeLabels: Record<string, string> = {
        FT: "Factura",
        VD: "Venda a Dinheiro",
        RC: "Recibo",
        NC: "Nota de Crédito",
        ND: "Nota de Débito",
        CT: "Cotação",
        GR: "Guia de Remessa",
      };
      const recipient = getCurrentRecipientInfo();
      const activeClient = clientId === "ocasional" ? ocasionalClient : selectedClient;

      const result = await sendDocumentByEmail({
        element: exportElement as HTMLElement | null,
        vectorInvoiceOptions: {
          language: documentLanguage,
          template: selectedTemplate,
          company: company || null,
          client: activeClient || null,
          documentData: {
            ...documentData,
            number: docNum,
          },
          items,
          calculations,
          hasIva,
          ivaRate,
          hasIspc,
          ispcRate,
          filename: `${fileName}.pdf`,
        },
        toEmail: targetEmail,
        toName: recipient.name,
        documentNumber: docNum,
        documentType: docTypeLabels[docType] || docType,
        message: customMessage,
        companyName: company?.name || undefined,
        companyEmail: company?.email || undefined,
        companyPhone: company?.phone || undefined,
        companyLogoUrl: company?.logo_url || undefined,
        totalAmount: MT(calculations.total),
        filename: `${fileName}.pdf`,
      });

      toast.dismiss(toastId);
      if (!result.success) {
        toast.error(result.error || "Erro ao enviar email.");
        return;
      }

      toast.success(`Documento enviado por email para ${result.sentTo || targetEmail}!`);
      setIsEmailPromptOpen(false);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleSendEmailClick = () => {
    const recipient = getCurrentRecipientInfo();
    if (recipient.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email)) {
      void executeEmailSend(recipient.email);
    } else {
      setIsEmailPromptOpen(true);
    }
  };

  const saveDocument = useMutation({
    mutationFn: async (targetStatus: "rascunho" | "emitido") => {
      if (!company) throw new Error("Empresa não encontrada");

      if (isEditing && editingDoc?.doc && editingDoc.doc.status !== "rascunho") {
        throw new Error(
          "Conformidade: Documentos emitidos ou cancelados são finais. Emita uma Nota de Crédito, Nota de Débito ou Duplicado.",
        );
      }

      let finalClient;
      if (clientId === "ocasional") {
        if (!ocasionalClient.name) throw new Error("O Nome do cliente é obrigatório");
        finalClient = ocasionalClient;
      } else {
        if (!clientId) throw new Error("Selecione um cliente");
        if (!selectedClient) throw new Error("Cliente inválido");
        finalClient = selectedClient;
      }

      if (items.some((i) => !i.description.trim())) {
        throw new Error("Preencha a descrição de todos os itens");
      }

      if (items.some((i) => i.description.trim().length > DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH)) {
        throw new Error(
          `A descrição de cada item deve ter no máximo ${DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH} caracteres para não desformatar o documento final.`,
        );
      }

      if (isLinkedReceipt && !rcState.isValid) {
        throw new Error(rcState.errorReason || "Valor de pagamento inválido para este recibo.");
      }

      // Enterprise Stock Validation (applies strictly to Products, never Services)
      if (targetStatus === "emitido" && isStockEligibleDoc && selectedWarehouseId) {
        const insufficientList: string[] = [];
        for (const it of items) {
          if (it.type !== "produto" || !it.variant_id || it.variant_id === "custom") continue;
          const reqQty = parseFloat(it.quantity) || 0;
          if (reqQty <= 0) continue;
          const avail = warehouseStockByVariant.get(it.variant_id) ?? 0;
          if (reqQty > avail) {
            insufficientList.push(`${it.description} (pedido: ${reqQty}, disp.: ${avail})`);
          }
        }
        if (insufficientList.length > 0) {
          const mustBlock = Boolean(
            (company as { block_sale_without_stock?: boolean } | null)?.block_sale_without_stock,
          );
          if (mustBlock) {
            throw new Error(
              `Stock insuficiente no armazém selecionado: ${insufficientList.join("; ")}. Ajuste o stock ou desative o bloqueio em Stock & Armazéns.`,
            );
          }
          const proceed = window.confirm(
            `Aviso de Stock Insuficiente:\n${insufficientList.join("\n")}\n\nDeseja emitir o documento mesmo assim? O stock ficará negativo para ajuste posterior.`,
          );
          if (!proceed) {
            throw new Error("Emissão cancelada pelo utilizador devido a stock insuficiente.");
          }
        }
      }

      // Check Billing Limits only when creating a new document
      if (!isEditing) {
        const { data: settings } = await supabase
          .from("system_settings")
          .select("*")
          .limit(1)
          .maybeSingle();
        const { data: subscription } = await supabase
          .from("subscriptions")
          .select("*")
          .eq("user_id", user?.id)
          .maybeSingle();
        const access = computePlanAccess(company, subscription, settings);

        if (!access.isSubActive) {
          if (!access.isTrialActive) {
            throw new Error(
              `O seu período de teste gratuito de ${access.trialDays} dias expirou. Ative o Plano Pro ou Business para continuar a emitir.`,
            );
          }

          const docLimit = access.freeDocsLimit;
          const now = new Date();
          const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
            .toISOString()
            .split("T")[0];
          const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0)
            .toISOString()
            .split("T")[0];

          const { count } = await supabase
            .from("documents")
            .select("*", { count: "exact", head: true })
            .eq("company_id", company.id)
            .gte("date", startOfMonth)
            .lte("date", endOfMonth);

          if (docLimit > 0 && (count || 0) >= docLimit) {
            throw new Error(`Limite de ${docLimit} documentos gratuitos atingido. Faça Upgrade!`);
          }
        }
      }

      const year = parseIsoDateParts(date)?.year || new Date().getFullYear();

      let doc: Document;
      if (isEditing && editId && editingDoc?.doc) {
        let sequence = editingDoc.doc.sequence;
        let number = editingDoc.doc.number;

        if (editingDoc.doc.type !== docType || editingDoc.doc.year !== year) {
          const { data: lastDoc } = await supabase
            .from("documents")
            .select("sequence")
            .eq("company_id", company.id)
            .eq("type", docType)
            .eq("year", year)
            .order("sequence", { ascending: false })
            .limit(1)
            .maybeSingle();

          sequence = lastDoc?.sequence ? lastDoc.sequence + 1 : 1;
          number = `${docType} ${year}/${sequence}`;
        }

        const { data: updatedDoc, error: updateError } = await supabase
          .from("documents")
          .update({
            type: docType,
            warehouse_id: isStockEligibleDoc ? selectedWarehouseId || null : null,
            number,
            sequence,
            year,
            status: targetStatus,
            date,
            time: new Date().toTimeString().split(" ")[0],
            client_name: finalClient.name,
            client_company: finalClient.company_name || null,
            client_nuit: finalClient.nuit,
            client_phone: finalClient.phone,
            client_email: finalClient.email,
            client_address: finalClient.address,
            subtotal: calculations.subtotal,
            total_discount: calculations.totalDiscount,
            total_iva: calculations.totalIva,
            total_ispc: calculations.totalIspc,
            total: calculations.total,
            amount_paid: isLinkedReceipt
              ? rcState.paidNow
              : docType === "RC"
                ? calculations.total
                : null,
            invoice_number: isLinkedReceipt ? referenceInvoice : null,
            invoice_date: isLinkedReceipt ? referenceDate || null : null,
            payment_date: docType === "RC" ? date : null,
            referenced_invoice_total: isLinkedReceipt ? rcState.netInvoiceTotal : null,
            previous_paid_amount: isLinkedReceipt ? rcState.previousPaid : null,
            remaining_balance: isLinkedReceipt ? rcState.remainingAfter : null,
            observations: observations || null,
            reference_invoice: referenceInvoice || null,
            reference_date: referenceDate || null,
            reason: reason || null,
            origin: origin || null,
            destination: destination || null,
            driver: driver || null,
            vehicle_plate: vehiclePlate || null,
            has_iva: hasIva,
            has_ispc: hasIspc,
            iva_rate: hasIva ? ivaRate : 0,
            ispc_rate: hasIspc ? ispcRate : 0,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editId)
          .select()
          .single();

        if (updateError) throw updateError;
        doc = updatedDoc as Document;

        // Delete existing items to replace with updated set
        const { error: delErr } = await supabase
          .from("document_items")
          .delete()
          .eq("document_id", editId);
        if (delErr) throw delErr;
      } else {
        const { data: lastDoc } = await supabase
          .from("documents")
          .select("sequence")
          .eq("company_id", company.id)
          .eq("type", docType)
          .eq("year", year)
          .order("sequence", { ascending: false })
          .limit(1)
          .maybeSingle();

        const sequence = lastDoc?.sequence ? lastDoc.sequence + 1 : 1;
        const number = `${docType} ${year}/${sequence}`;

        const { data: newDoc, error: docError } = await supabase
          .from("documents")
          .insert({
            company_id: company.id,
            warehouse_id: isStockEligibleDoc ? selectedWarehouseId || null : null,
            type: docType,
            number,
            sequence,
            year,
            status: targetStatus,
            date,
            time: new Date().toTimeString().split(" ")[0],
            client_name: finalClient.name,
            client_company: finalClient.company_name || null,
            client_nuit: finalClient.nuit,
            client_phone: finalClient.phone,
            client_email: finalClient.email,
            client_address: finalClient.address,
            subtotal: calculations.subtotal,
            total_discount: calculations.totalDiscount,
            total_iva: calculations.totalIva,
            total_ispc: calculations.totalIspc,
            total: calculations.total,
            amount_paid: isLinkedReceipt
              ? rcState.paidNow
              : docType === "RC"
                ? calculations.total
                : null,
            invoice_number: isLinkedReceipt ? referenceInvoice : null,
            invoice_date: isLinkedReceipt ? referenceDate || null : null,
            payment_date: docType === "RC" ? date : null,
            referenced_invoice_total: isLinkedReceipt ? rcState.netInvoiceTotal : null,
            previous_paid_amount: isLinkedReceipt ? rcState.previousPaid : null,
            remaining_balance: isLinkedReceipt ? rcState.remainingAfter : null,
            observations: observations || null,
            reference_invoice: referenceInvoice || null,
            reference_date: referenceDate || null,
            reason: reason || null,
            origin: origin || null,
            destination: destination || null,
            driver: driver || null,
            vehicle_plate: vehiclePlate || null,
            has_iva: hasIva,
            has_ispc: hasIspc,
            iva_rate: hasIva ? ivaRate : 0,
            ispc_rate: hasIspc ? ispcRate : 0,
          })
          .select()
          .single();

        if (docError) throw docError;
        doc = newDoc as Document;
      }

      // Insert items
      const docItems = items.map((item, index) => {
        const qty = parseFloat(item.quantity) || 0;
        const price = parseFloat(item.unit_price) || 0;
        const lineGross = qty * price;
        const discountVal = parseFloat(item.discount_value) || 0;
        const lineDiscount =
          item.discount_type === "percentagem" ? lineGross * (discountVal / 100) : discountVal;

        return {
          document_id: doc.id,
          type: item.type,
          variant_id: item.variant_id === "custom" ? null : item.variant_id || null,
          description: item.description,
          unit: item.unit || "un",
          quantity: qty,
          unit_price: price,
          iva_rate: hasIva ? ivaRate : 0,
          discount_type: item.discount_type,
          discount_value: discountVal,
          line_total: lineGross - lineDiscount,
          order_index: index,
        };
      });

      const { error: itemsError } = await supabase.from("document_items").insert(docItems);
      if (itemsError) throw itemsError;

      // Enterprise Auto Stock Deduction (atomic & idempotent via SQL RPC, Products only)
      if (targetStatus === "emitido" && isStockEligibleDoc && selectedWarehouseId) {
        try {
          await supabase.rpc("process_invoice_stock", { p_document_id: doc.id });
        } catch (stockErr) {
          console.error("Erro ao abater stock automático:", stockErr);
        }
      }

      // Sync any open receivable payment schedules linked to the referenced FT
      if (isLinkedReceipt && targetStatus === "emitido" && referenceInvoice.trim()) {
        const { data: ftDoc } = await supabase
          .from("documents")
          .select("id")
          .eq("company_id", company.id)
          .eq("number", referenceInvoice.trim())
          .maybeSingle();

        if (ftDoc?.id) {
          // Client-side fallback sync (idempotent with SQL trigger in migration 0048)
          const { data: allLinkedDocs } = await supabase
            .from("documents")
            .select("id, type, total, amount_paid, status, date")
            .eq("company_id", company.id)
            .eq("reference_invoice", referenceInvoice.trim())
            .in("type", ["RC", "NC", "ND"])
            .not("status", "in", "(rascunho,cancelado)");

          const { data: ftFull } = await supabase
            .from("documents")
            .select("id, total")
            .eq("id", ftDoc.id)
            .maybeSingle();

          let totalRcPaid = 0;
          let totalNc = 0;
          let totalNd = 0;
          for (const ld of allLinkedDocs || []) {
            if (ld.type === "RC") {
              totalRcPaid += Number((ld as { amount_paid?: number | null }).amount_paid ?? ld.total) || 0;
            } else if (ld.type === "NC") {
              totalNc += Number(ld.total) || 0;
            } else if (ld.type === "ND") {
              totalNd += Number(ld.total) || 0;
            }
          }

          const netInvoiceTotal = Math.max(0, (Number(ftFull?.total) || 0) + totalNd - totalNc);
          const isInvoiceFullyPaid =
            totalRcPaid >= netInvoiceTotal - 0.01 &&
            (totalRcPaid > 0 || totalNc >= (Number(ftFull?.total) || 0));

          const { data: linkedSchedules } = await supabase
            .from("payment_schedules")
            .select("id, amount, paid_amount, status, due_date")
            .eq("company_id", company.id)
            .eq("document_id", ftDoc.id)
            .eq("direction", "receivable")
            .neq("status", "cancelled")
            .order("due_date", { ascending: true })
            .order("installment_number", { ascending: true })
            .order("created_at", { ascending: true });

          const todayIso = toLocalIsoDate();
          let remainingPaidBudget = Math.round((totalRcPaid + Number.EPSILON) * 100) / 100;
          for (const sched of linkedSchedules || []) {
            const schedTotal = Number(sched.amount) || 0;
            if (schedTotal <= 0) continue;

            const applied = isInvoiceFullyPaid
              ? schedTotal
              : Math.min(remainingPaidBudget, schedTotal);
            const nextPaidAmount = Math.round((applied + Number.EPSILON) * 100) / 100;
            const isSchedPaid = isInvoiceFullyPaid || nextPaidAmount + 0.01 >= schedTotal;
            const nextStatus = isSchedPaid
              ? "paid"
              : sched.due_date < todayIso
                ? "overdue"
                : "pending";

            await supabase
              .from("payment_schedules")
              .update({
                paid_amount: isSchedPaid ? schedTotal : nextPaidAmount,
                status: nextStatus,
                paid_date: nextPaidAmount > 0 ? date : null,
                paid_at: isSchedPaid ? new Date().toISOString() : null,
                receipt_document_id: nextPaidAmount > 0 ? doc.id : null,
              })
              .eq("id", sched.id);

            remainingPaidBudget = Math.max(
              0,
              Math.round((remainingPaidBudget - applied + Number.EPSILON) * 100) / 100,
            );
          }
        }
      }

      return { doc, targetStatus };
    },
    onSuccess: ({ doc, targetStatus }) => {
      setNextDocNumber(doc.number);
      setLastGeneratedNumber(doc.number);
      setLastSavedDocId(doc.id);
      setLastSavedStatus(targetStatus);
      setLastSaveMode(
        targetStatus === "emitido" ? "issued" : isEditing ? "draft_updated" : "draft_saved",
      );
      setIsSuccessModalOpen(true);

      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["reference_doc_search"] });
      queryClient.invalidateQueries({ queryKey: ["payment_schedules"] });
      queryClient.invalidateQueries({ queryKey: ["stock_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["stock_movements"] });
      queryClient.invalidateQueries({ queryKey: ["source_document"] });
      if (editId) {
        queryClient.invalidateQueries({ queryKey: ["editing_document", editId] });
        queryClient.invalidateQueries({ queryKey: ["document_detail", editId] });
      }
    },
    onError: (error: Error) => {
      toast.error(
        error.message || (isEditing ? "Erro ao atualizar documento" : "Erro ao criar documento"),
      );
    },
  });

  const handleProductCreated = (variant: {
    id: string;
    price?: number | null;
    products?: {
      type?: string | null;
      name?: string | null;
      description?: string | null;
      unit_of_measure?: string | null;
      default_quantity?: number | null;
    } | null;
  }) => {
    if (!activeItemRowId) return;
    const prod = variant.products;
    setItems((prevItems) =>
      prevItems.map((it) => {
        if (it.id === activeItemRowId) {
          return {
            ...it,
            variant_id: variant.id,
            type: prod?.type === "servico" ? "servico" : "produto",
            description: buildDocumentItemDescription(prod?.name, prod?.description),
            unit: prod?.unit_of_measure || "un",
            unit_price: variant.price?.toString() || "0",
            quantity: prod?.default_quantity?.toString() || "1",
          };
        }
        return it;
      }),
    );
    setActiveItemRowId(null);
  };

  const resetForm = () => {
    setIsSuccessModalOpen(false);
    setLastGeneratedNumber("");
    setLastSavedDocId(null);
    setLastSavedStatus(undefined);
    setClientId("");
    setOcasionalClient({ name: "", nuit: "", email: "", phone: "", address: "" });
    setItems([
      {
        id: Math.random().toString(36).substring(7),
        type: "servico",
        variant_id: "custom",
        description: "",
        unit: "un",
        quantity: "1",
        unit_price: "0",
        discount_type: "percentagem",
        discount_value: "0",
      },
    ]);
    setReferenceInvoice("");
    setReferenceDate("");
    setImportedDocNumber("");
    setSelectedInvoiceBalance(null);
    setSelectedRefOriginalTotal(null);
    setRcAmountPaidInput("");
    setReason("");
    setOrigin("");
    setDestination("");
    setDriver("");
    setVehiclePlate("");
    setObservations("");
    populatedEditRef.current = null;
    populatedSourceRef.current = null;
    if (editId || search?.refId || search?.copyId) {
      navigate({ to: "/painel/facturacao/nova", search: {} });
    }
  };

  const isRefDoc = ["RC", "NC", "ND"].includes(docType);
  const isTransportDoc = docType === "GR";
  const canImportSource = ["FT", "VD", "CT", "GR"].includes(docType) && !isLockedEmittedDoc;

  return (
    <div className="pb-20">
      <Topbar
        title={
          isEditing
            ? isLockedEmittedDoc
              ? "Consultar / Retificar Documento"
              : "Editar Rascunho"
            : t("invoice_new.title")
        }
        subtitle={isEditing ? `Documento ${nextDocNumber}` : t("invoice_new.subtitle")}
      />

      <div className="mx-auto w-full max-w-[1600px] p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          {/* LEFT SIDE: FORM */}
          <div className="space-y-6">
            {/* Compliance Banner when opening an already-emitted/canceled doc via editId */}
            {isLockedEmittedDoc && editingDoc?.doc && (
              <div className="rounded-2xl border border-amber/40 bg-amber/10 p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="rounded-full bg-amber/20 p-2 text-amber-foreground shrink-0">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-foreground">
                      Conformidade Fiscal (AT): Documento {editingDoc.doc.number} está{" "}
                      {editingDoc.doc.status}
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Documentos já emitidos ou cancelados são finais e não podem ser alterados
                      diretamente. Escolha uma das ações legais abaixo para retificar, receber
                      pagamento, gerar uma nova versão ou baixar o PDF:
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {(editingDoc.doc.type === "FT" || editingDoc.doc.type === "VD") &&
                    editingDoc.doc.status !== "cancelado" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: "/painel/facturacao/nova",
                              search: { type: "NC", refId: editingDoc.doc.id },
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 border border-destructive/20 px-3.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Emitir Nota de Crédito (NC)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: "/painel/facturacao/nova",
                              search: { type: "ND", refId: editingDoc.doc.id },
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-warning/15 border border-warning/30 px-3.5 py-1.5 text-xs font-semibold text-warning-foreground hover:bg-warning/25 transition"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Emitir Nota de Débito (ND)
                        </button>
                      </>
                    )}
                  {editingDoc.doc.type === "FT" &&
                    editingDoc.doc.status !== "cancelado" &&
                    editingDoc.doc.status !== "pago" && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            to: "/painel/facturacao/nova",
                            search: { type: "RC", refId: editingDoc.doc.id },
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        Emitir Recibo (RC)
                      </button>
                    )}
                  {editingDoc.doc.type === "CT" && editingDoc.doc.status !== "cancelado" && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          to: "/painel/facturacao/nova",
                          search: { type: "FT", copyId: editingDoc.doc.id },
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Converter para Fatura (FT)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        to: "/painel/facturacao/nova",
                        search: { type: editingDoc.doc.type, copyId: editingDoc.doc.id },
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Nova Versão (Duplicar)
                  </button>
                  <button
                    type="button"
                    disabled={isExportingNow}
                    onClick={() => handleExportCurrentPdf(editingDoc.doc.number)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-primary-soft hover:text-primary transition"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar PDF Atual
                  </button>
                </div>
              </div>
            )}
            {/* Header Options */}
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-soft space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:gap-6 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("invoice_new.type_label")}
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => {
                      const nextType = e.target.value as DocumentType;
                      setDocType(nextType);
                      if (!["RC", "NC", "ND", "GR"].includes(nextType)) {
                        setReferenceInvoice("");
                        setReferenceDate("");
                        setSelectedInvoiceBalance(null);
                        setSelectedRefOriginalTotal(null);
                        setRcAmountPaidInput("");
                      }
                    }}
                    disabled={isLockedEmittedDoc}
                    className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                  >
                    <option value="FT">{t("invoice_new.type_ft")}</option>
                    <option value="VD">{t("invoice_new.type_vd")}</option>
                    <option value="RC">{t("invoice_new.type_rc")}</option>
                    <option value="NC">{t("invoice_new.type_nc")}</option>
                    <option value="ND">{t("invoice_new.type_nd")}</option>
                    <option value="CT">{t("invoice_new.type_ct")}</option>
                    <option value="GR">{t("invoice_new.type_gr")}</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("invoice_new.date_label")}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("invoice_new.client_label")}
                  </label>
                  {isLinkedReceipt && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      <Lock className="h-3 w-3" />
                      Protegido pela fatura {referenceInvoice}
                    </span>
                  )}
                </div>
                <div className="flex gap-2 items-center w-full min-w-0">
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    disabled={isLockedLinkedInvoiceData}
                    className="h-11 flex-1 min-w-0 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 truncate disabled:opacity-65 disabled:cursor-not-allowed"
                  >
                    <option value="">{t("invoice_new.select_client")}</option>
                    <option value="ocasional">{t("invoice_new.manual_client")}</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.nuit ? `(NUIT: ${c.nuit})` : ""}
                      </option>
                    ))}
                  </select>
                  {!isLockedLinkedInvoiceData && (
                    <button
                      type="button"
                      onClick={() => setIsClientModalOpen(true)}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary hover:bg-primary-soft/80 transition"
                      title="Novo Cliente"
                    >
                      <UserPlus className="h-5 w-5" />
                    </button>
                  )}
                </div>
                {clientId === "ocasional" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 bg-muted/20 p-4 rounded-xl border border-border/50">
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.client_name")}
                      </label>
                      <input
                        type="text"
                        value={ocasionalClient.name}
                        disabled={isLockedLinkedInvoiceData}
                        onChange={(e) =>
                          setOcasionalClient({ ...ocasionalClient, name: e.target.value })
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.nuit")}
                      </label>
                      <input
                        type="text"
                        value={ocasionalClient.nuit}
                        disabled={isLockedLinkedInvoiceData}
                        onChange={(e) =>
                          setOcasionalClient({ ...ocasionalClient, nuit: e.target.value })
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Telefone</label>
                      <input
                        type="text"
                        value={ocasionalClient.phone}
                        disabled={isLockedLinkedInvoiceData}
                        onChange={(e) =>
                          setOcasionalClient({ ...ocasionalClient, phone: e.target.value })
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.email")}
                      </label>
                      <input
                        type="email"
                        value={ocasionalClient.email}
                        disabled={isLockedLinkedInvoiceData}
                        onChange={(e) =>
                          setOcasionalClient({ ...ocasionalClient, email: e.target.value })
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:opacity-65"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.address")}
                      </label>
                      <input
                        type="text"
                        value={ocasionalClient.address}
                        disabled={isLockedLinkedInvoiceData}
                        onChange={(e) =>
                          setOcasionalClient({ ...ocasionalClient, address: e.target.value })
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:opacity-65"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Conditional Fields: Enterprise Output Warehouse Selector */}
              {isStockEligibleDoc && activeWarehouses.length > 0 && (
                <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      Armazém de Saída (Abate Automático de Produtos)
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Ao emitir, os produtos físicos abatem automaticamente deste armazém. Serviços não alteram o stock.
                    </p>
                  </div>
                  <select
                    disabled={isLockedEmittedDoc}
                    value={selectedWarehouseId}
                    onChange={(e) => setSelectedWarehouseId(e.target.value)}
                    className="h-10 min-w-[200px] rounded-xl border border-indigo-500/30 bg-background px-3 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} {w.is_default ? "(Principal)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Conditional Fields: References (RC, NC, ND) */}
              {isRefDoc && (
                <div className="rounded-xl bg-muted/30 p-4 border border-border/50 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase text-foreground">
                      {t("invoice_new.ref_doc")}
                    </h4>
                    <div className="flex items-center gap-2">
                      {isApplyingReference && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-primary font-medium">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />A carregar dados da
                          fatura...
                        </span>
                      )}
                      {isLinkedReceipt && !isLockedEmittedDoc && (
                        <button
                          type="button"
                          onClick={unlinkReferenceInvoice}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/30 transition"
                        >
                          <Unlink className="h-3 w-3" />
                          Desvincular (Recibo Normal)
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.orig_inv")}
                      </label>
                      <DocumentReferenceCombobox
                        companyId={company?.id}
                        allowedTypes={docType === "RC" ? ["FT", "VD"] : ["FT", "VD"]}
                        selectedNumber={referenceInvoice}
                        prioritizeUnpaid={docType === "RC"}
                        showBalance={true}
                        disabled={isLockedEmittedDoc}
                        placeholder={
                          docType === "RC"
                            ? "Opcional: pesquisar fatura (ou deixe vazio para recibo normal)..."
                            : "Pesquisar por nº da fatura, nome do cliente ou NUIT..."
                        }
                        onSelect={(doc, balance) =>
                          handleReferenceSelect(doc, balance, { asReference: true })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.inv_date")}
                      </label>
                      <input
                        type="date"
                        value={referenceDate}
                        onChange={(e) => setReferenceDate(e.target.value)}
                        readOnly
                        className="mt-1 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none opacity-75"
                      />
                    </div>
                    {docType !== "RC" && (
                      <div className="sm:col-span-3">
                        <label className="text-xs text-muted-foreground">
                          {t("invoice_new.reason")}
                        </label>
                        <input
                          type="text"
                          placeholder={t("invoice_new.reason_placeholder")}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {/* Partial Payment & Origin Lock Box when issuing a linked RC */}
                  {isLinkedReceipt && (
                    <div className="rounded-xl border border-primary/25 bg-card p-3.5 sm:p-4 text-xs space-y-3 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
                        <span className="font-bold text-foreground flex items-center gap-1.5">
                          <Receipt className="h-4 w-4 text-primary" />
                          Pagamento da Fatura {referenceInvoice}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          <Lock className="h-3 w-3" />
                          Artigos originais bloqueados
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="rounded-lg bg-muted/40 px-3 py-2">
                          <div className="text-[11px] text-muted-foreground">Total da Fatura</div>
                          <div className="text-sm font-bold text-foreground mt-0.5">
                            {MT(rcState.netInvoiceTotal)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2">
                          <div className="text-[11px] text-muted-foreground">Já Recebido Antes</div>
                          <div className="text-sm font-bold text-primary mt-0.5">
                            {MT(rcState.previousPaid)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-3 py-2">
                          <div className="text-[11px] text-muted-foreground">Em Aberto Antes</div>
                          <div className="text-sm font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                            {MT(rcState.openBalanceBefore)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold uppercase tracking-wider text-foreground">
                            Valor Pago Neste Recibo (MT) *
                          </label>
                          {!isLockedEmittedDoc && rcState.openBalanceBefore > 0.01 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setRcAmountPaidInput((rcState.openBalanceBefore * 0.25).toFixed(2))
                                }
                                className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted transition"
                              >
                                25%
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setRcAmountPaidInput((rcState.openBalanceBefore * 0.5).toFixed(2))
                                }
                                className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted transition"
                              >
                                50%
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setRcAmountPaidInput(rcState.openBalanceBefore.toFixed(2))
                                }
                                className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition"
                              >
                                Liquidar total ({MT(rcState.openBalanceBefore)})
                              </button>
                            </div>
                          )}
                        </div>

                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          max={isLockedEmittedDoc ? undefined : rcState.openBalanceBefore || undefined}
                          disabled={isLockedEmittedDoc}
                          value={rcAmountPaidInput}
                          onChange={(e) => setRcAmountPaidInput(e.target.value)}
                          placeholder={
                            rcState.openBalanceBefore > 0
                              ? `Ex: ${(rcState.openBalanceBefore / 2).toFixed(2)} ou ${rcState.openBalanceBefore.toFixed(2)}`
                              : "0.00"
                          }
                          className="h-11 w-full rounded-xl border border-primary/40 bg-background px-3.5 text-base font-bold text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                        />
                      </div>

                      {!rcState.isValid && rcState.errorReason ? (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                          {rcState.errorReason}
                        </div>
                      ) : rcState.isFullSettlement ? (
                        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            Liquidação total — Remanescente após este recibo:{" "}
                            <strong>0,00 MT</strong> (Fatura passará a Paga).
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                          <span>
                            Pagamento parcial — Fica guardado em aberto para próximo(s) recibo(s):
                          </span>
                          <span className="text-sm font-black">{MT(rcState.remainingAfter)}</span>
                        </div>
                      )}

                      {!isLockedEmittedDoc && (
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Para evitar divergências fiscais, o cliente, artigos e impostos da fatura{" "}
                          <strong>{referenceInvoice}</strong> não podem ser alterados. Se pretende
                          fazer um recibo avulso livre, clique em{" "}
                          <strong>Desvincular (Recibo Normal)</strong>.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Optional Import Source for FT, VD, CT, GR */}
              {canImportSource && (
                <div className="rounded-xl bg-muted/20 p-4 border border-dashed border-border space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase text-muted-foreground">
                      {isTransportDoc
                        ? "Associar Fatura / Documento para Guia (Opcional)"
                        : "Importar Dados de Cotação ou Fatura Anterior (Opcional)"}
                    </label>
                    {isApplyingReference && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-primary font-medium">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />A importar linhas...
                      </span>
                    )}
                  </div>
                  <DocumentReferenceCombobox
                    companyId={company?.id}
                    allowedTypes={
                      docType === "GR"
                        ? ["FT", "VD", "CT"]
                        : docType === "CT"
                          ? ["CT", "FT"]
                          : ["CT", "FT", "VD"]
                    }
                    selectedNumber={
                      isTransportDoc ? referenceInvoice || importedDocNumber : importedDocNumber
                    }
                    showBalance={false}
                    placeholder="Pesquisar por nº do documento, cliente ou NUIT para preencher tudo..."
                    onSelect={(doc, balance) =>
                      handleReferenceSelect(doc, balance, { asReference: isTransportDoc })
                    }
                  />
                </div>
              )}

              {/* Conditional Fields: Transport */}
              {isTransportDoc && (
                <div className="rounded-xl bg-muted/30 p-4 border border-border/50 space-y-4">
                  <h4 className="text-xs font-bold uppercase text-foreground">
                    {t("invoice_new.transport_details")}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.origin")}
                      </label>
                      <input
                        type="text"
                        value={origin}
                        onChange={(e) => setOrigin(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.dest")}
                      </label>
                      <input
                        type="text"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.driver")}
                      </label>
                      <input
                        type="text"
                        value={driver}
                        onChange={(e) => setDriver(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        {t("invoice_new.plate")}
                      </label>
                      <input
                        type="text"
                        value={vehiclePlate}
                        onChange={(e) => setVehiclePlate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
            {/* Line Items */}
            <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
              <div className="bg-muted/30 px-4 sm:px-5 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-sm">{t("invoice_new.doc_lines")}</h3>
                  {isLinkedReceipt && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      <Lock className="h-3 w-3" />
                      Bloqueado pela Fatura {referenceInvoice}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {isLinkedReceipt && !isLockedEmittedDoc && (
                    <button
                      type="button"
                      onClick={unlinkReferenceInvoice}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-destructive/10 hover:text-destructive transition"
                    >
                      <Unlink className="h-3 w-3" />
                      Desvincular
                    </button>
                  )}
                  <span className="text-xs text-muted-foreground font-medium sm:hidden">
                    {items.length} {items.length === 1 ? "linha" : "linhas"}
                  </span>
                </div>
              </div>

              {/* Mobile View (< 640px) */}
              <div className="block sm:hidden p-3.5 space-y-3.5">
                {items.map((item, idx) => {
                  const qty = parseFloat(item.quantity) || 0;
                  const price = parseFloat(item.unit_price) || 0;
                  const discVal = parseFloat(item.discount_value) || 0;
                  const gross = qty * price;
                  const disc =
                    item.discount_type === "percentagem" ? gross * (discVal / 100) : discVal;
                  const lineTotal = Math.max(0, gross - disc);

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border/80 bg-muted/15 p-3.5 space-y-3 shadow-xs"
                    >
                      {/* Top bar of item */}
                      <div className="flex items-center justify-between pb-2 border-b border-border/50">
                        <span className="text-xs font-bold text-foreground flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold">
                            {idx + 1}
                          </span>
                          Artigo / Linha {idx + 1}
                        </span>
                        {items.length > 1 && !isLockedLinkedInvoiceData && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="text-xs text-destructive hover:bg-destructive/10 px-2 py-1 rounded-lg flex items-center gap-1 transition"
                            title="Remover linha"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remover</span>
                          </button>
                        )}
                      </div>

                      {/* Catálogo */}
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                          Produto ou Serviço do Catálogo
                        </label>
                        <div className="flex gap-1.5 items-center w-full min-w-0">
                          <select
                            disabled={isLockedLinkedInvoiceData}
                            value={
                              item.variant_id && item.variant_id !== "custom" ? item.variant_id : ""
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) {
                                updateItem(item.id, "variant_id", "custom");
                                return;
                              }
                              const matched = catalogItems.find((v) => v.id === val);
                              if (matched) {
                                setItems(
                                  items.map((it) =>
                                    it.id === item.id
                                      ? {
                                          ...it,
                                          variant_id: matched.id,
                                          type:
                                            matched.products?.type === "servico"
                                              ? "servico"
                                              : "produto",
                                          description: buildDocumentItemDescription(
                                            matched.products?.name,
                                            matched.products?.description,
                                          ),
                                          unit: matched.products?.unit_of_measure || "un",
                                          unit_price: matched.price?.toString() || "0",
                                          quantity:
                                            matched.products?.default_quantity?.toString() || "1",
                                        }
                                      : it,
                                  ),
                                );
                              }
                            }}
                            className="h-10 flex-1 min-w-0 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none truncate disabled:opacity-65 disabled:cursor-not-allowed"
                          >
                            <option value="">{t("invoice_new.select_product")}</option>
                            {catalogItems.map((v) => (
                              <option key={v.id} value={v.id}>
                                [{v.products?.type === "servico" ? "Serviço" : "Produto"}]{" "}
                                {v.products?.name} - {MT(v.price)} (
                                {v.products?.unit_of_measure || "un"})
                              </option>
                            ))}
                          </select>
                          {!isLockedLinkedInvoiceData && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveItemRowId(item.id);
                                setIsProductModalOpen(true);
                              }}
                              className="h-10 px-2.5 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-semibold flex items-center gap-1 shrink-0 transition"
                              title="Cadastrar novo artigo no catálogo"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Novo</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Descrição */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                            Descrição Detalhada no Documento
                          </label>
                          <span
                            className={`text-[10px] font-semibold tabular ${
                              item.description.length >= DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH
                                ? "text-amber-600"
                                : "text-muted-foreground"
                            }`}
                          >
                            {item.description.length}/{DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH}
                          </span>
                        </div>
                        <input
                          type="text"
                          disabled={isLockedLinkedInvoiceData}
                          maxLength={DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH}
                          placeholder={t("invoice_new.service_desc")}
                          value={item.description}
                          onChange={(e) =>
                            updateItem(
                              item.id,
                              "description",
                              e.target.value.slice(0, DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH),
                            )
                          }
                          className="h-10 w-full rounded-lg border border-border bg-background px-3 text-xs font-medium focus:border-primary focus:outline-none disabled:opacity-65"
                        />
                      </div>

                      {/* Unidade e Quantidade */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                            Unidade (un, h, mês)
                          </label>
                          <input
                            type="text"
                            disabled={isLockedLinkedInvoiceData}
                            placeholder="un"
                            value={item.unit || "un"}
                            onChange={(e) => updateItem(item.id, "unit", e.target.value)}
                            className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-xs uppercase focus:border-primary focus:outline-none disabled:opacity-65"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                            Quantidade
                          </label>
                          <input
                            type="number"
                            disabled={isLockedLinkedInvoiceData}
                            min="0.01"
                            step="0.01"
                            placeholder={t("invoice_new.qty")}
                            value={item.quantity}
                            onChange={(e) => updateItem(item.id, "quantity", e.target.value)}
                            className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-xs font-medium focus:border-primary focus:outline-none disabled:opacity-65"
                          />
                        </div>
                      </div>

                      {/* Preço Unitário e Desconto */}
                      {!isTransportDoc && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                              Preço Unitário (MT)
                            </label>
                            <input
                              type="number"
                              disabled={isLockedLinkedInvoiceData}
                              min="0"
                              step="0.01"
                              placeholder={t("invoice_new.price_mt")}
                              value={item.unit_price}
                              onChange={(e) => updateItem(item.id, "unit_price", e.target.value)}
                              className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-xs font-medium focus:border-primary focus:outline-none disabled:opacity-65"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                              Desconto
                            </label>
                            <div className="flex gap-1">
                              <input
                                type="number"
                                disabled={isLockedLinkedInvoiceData}
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={item.discount_value}
                                onChange={(e) =>
                                  updateItem(item.id, "discount_value", e.target.value)
                                }
                                className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-xs focus:border-primary focus:outline-none disabled:opacity-65"
                              />
                              <select
                                disabled={isLockedLinkedInvoiceData}
                                value={item.discount_type}
                                onChange={(e) =>
                                  updateItem(
                                    item.id,
                                    "discount_type",
                                    e.target.value as "percentagem" | "valor",
                                  )
                                }
                                className="h-10 w-12 shrink-0 rounded-lg border border-border bg-muted/50 px-1 text-center text-xs focus:border-primary focus:outline-none disabled:opacity-65"
                              >
                                <option value="percentagem">%</option>
                                <option value="valor">MT</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Subtotal da Linha */}
                      {!isTransportDoc && (
                        <div className="pt-2 flex justify-between items-center text-xs border-t border-border/40">
                          <span className="text-muted-foreground font-medium">
                            Subtotal da linha:
                          </span>
                          <span className="font-bold text-foreground text-sm">{MT(lineTotal)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}

                {!isLockedLinkedInvoiceData && (
                  <button
                    type="button"
                    onClick={addItem}
                    className="w-full py-2.5 rounded-xl border border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t("invoice_new.add_item")}</span>
                  </button>
                )}
              </div>

              {/* Desktop View (>= 640px) */}
              <div className="hidden sm:block p-5 overflow-x-auto w-full">
                <div className="min-w-[660px] space-y-4 pb-2">
                  <div
                    className={cn(
                      "grid gap-2 px-1 pb-2 border-b border-border/50",
                      isTransportDoc
                        ? "grid-cols-[1fr_65px_80px_40px]"
                        : "grid-cols-[1fr_65px_70px_100px_130px_40px]",
                    )}
                  >
                    <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      {t("invoice_new.item")}
                    </div>
                    <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider text-center">
                      {t("invoice_new.unit")}
                    </div>
                    <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider text-center">
                      {t("invoice_new.qty")}
                    </div>
                    {!isTransportDoc && (
                      <>
                        <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider text-center">
                          {t("invoice_new.unit_price")}
                        </div>
                        <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider text-center">
                          {t("invoice_new.discount")}
                        </div>
                      </>
                    )}
                    <div></div>
                  </div>

                  {items.map((item) => (
                    <div
                      key={item.id}
                      className={cn(
                        "grid gap-2 items-center",
                        isTransportDoc
                          ? "grid-cols-[1fr_65px_80px_40px]"
                          : "grid-cols-[1fr_65px_70px_100px_130px_40px]",
                      )}
                    >
                      {/* Artigo / Serviço description & catalog selector */}
                      <div className="space-y-1.5 w-full min-w-0">
                        <div className="flex gap-1.5 items-center w-full min-w-0">
                          <select
                            disabled={isLockedLinkedInvoiceData}
                            value={
                              item.variant_id && item.variant_id !== "custom" ? item.variant_id : ""
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) {
                                updateItem(item.id, "variant_id", "custom");
                                return;
                              }
                              const matched = catalogItems.find((v) => v.id === val);
                              if (matched) {
                                setItems(
                                  items.map((it) =>
                                    it.id === item.id
                                      ? {
                                          ...it,
                                          variant_id: matched.id,
                                          type:
                                            matched.products?.type === "servico"
                                              ? "servico"
                                              : "produto",
                                          description: buildDocumentItemDescription(
                                            matched.products?.name,
                                            matched.products?.description,
                                          ),
                                          unit: matched.products?.unit_of_measure || "un",
                                          unit_price: matched.price?.toString() || "0",
                                          quantity:
                                            matched.products?.default_quantity?.toString() || "1",
                                        }
                                      : it,
                                  ),
                                );
                              }
                            }}
                            className="h-9 flex-1 min-w-0 rounded-lg border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:border-primary focus:outline-none truncate disabled:opacity-65 disabled:cursor-not-allowed"
                          >
                            <option value="">{t("invoice_new.select_product")}</option>
                            {catalogItems.map((v) => (
                              <option key={v.id} value={v.id}>
                                [{v.products?.type === "servico" ? "Serviço" : "Produto"}]{" "}
                                {v.products?.name} - {MT(v.price)} (
                                {v.products?.unit_of_measure || "un"})
                              </option>
                            ))}
                          </select>

                          {!isLockedLinkedInvoiceData && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveItemRowId(item.id);
                                setIsProductModalOpen(true);
                              }}
                              className="h-9 px-2.5 rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 text-xs font-semibold flex items-center gap-1 shrink-0 transition"
                              title="Cadastrar novo artigo ou serviço no catálogo"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Novo</span>
                            </button>
                          )}
                        </div>

                        <div className="relative">
                          <input
                            type="text"
                            disabled={isLockedLinkedInvoiceData}
                            maxLength={DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH}
                            placeholder={t("invoice_new.service_desc")}
                            value={item.description}
                            onChange={(e) =>
                              updateItem(
                                item.id,
                                "description",
                                e.target.value.slice(0, DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH),
                              )
                            }
                            className="h-9 w-full rounded-lg border border-border bg-background pl-2.5 pr-14 text-sm font-medium focus:border-primary focus:outline-none disabled:opacity-65"
                          />
                          <span
                            className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold tabular ${
                              item.description.length >= DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH
                                ? "text-amber-600"
                                : "text-muted-foreground/75"
                            }`}
                          >
                            {item.description.length}/{DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH}
                          </span>
                        </div>
                      </div>

                      {/* Unidade */}
                      <input
                        type="text"
                        disabled={isLockedLinkedInvoiceData}
                        placeholder="un"
                        value={item.unit || "un"}
                        onChange={(e) => updateItem(item.id, "unit", e.target.value)}
                        className="h-10 w-full rounded-lg border border-border bg-background px-1 text-center text-xs uppercase focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                        title="Unidade de medida (ex: un, hora, mês, projeto, kg)"
                      />

                      {/* Quantidade */}
                      <input
                        type="number"
                        disabled={isLockedLinkedInvoiceData}
                        min="0.01"
                        step="0.01"
                        placeholder={t("invoice_new.qty")}
                        value={item.quantity}
                        onChange={(e) => updateItem(item.id, "quantity", e.target.value)}
                        className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                      />

                      {!isTransportDoc && (
                        <>
                          {/* Preço Unitário */}
                          <input
                            type="number"
                            disabled={isLockedLinkedInvoiceData}
                            min="0"
                            step="0.01"
                            placeholder={t("invoice_new.price_mt")}
                            value={item.unit_price}
                            onChange={(e) => updateItem(item.id, "unit_price", e.target.value)}
                            className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                          />

                          {/* Desconto */}
                          <div className="flex gap-1">
                            <input
                              type="number"
                              disabled={isLockedLinkedInvoiceData}
                              min="0"
                              step="0.01"
                              placeholder={t("invoice_new.discount")}
                              value={item.discount_value}
                              onChange={(e) =>
                                updateItem(item.id, "discount_value", e.target.value)
                              }
                              className="h-10 w-full rounded-lg border border-border bg-background px-2 text-center text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                            />
                            <select
                              disabled={isLockedLinkedInvoiceData}
                              value={item.discount_type}
                              onChange={(e) =>
                                updateItem(
                                  item.id,
                                  "discount_type",
                                  e.target.value as "percentagem" | "valor",
                                )
                              }
                              className="h-10 w-12 shrink-0 rounded-lg border border-border bg-muted/50 px-1 text-center text-xs focus:border-primary focus:outline-none disabled:opacity-65"
                            >
                              <option value="percentagem">%</option>
                              <option value="valor">MT</option>
                            </select>
                          </div>
                        </>
                      )}

                      {/* Remover Linha */}
                      {items.length > 1 && !isLockedLinkedInvoiceData ? (
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="h-10 w-10 shrink-0 rounded-lg border border-border bg-muted/50 text-muted-foreground hover:bg-destructive hover:text-destructive-foreground flex items-center justify-center transition-colors"
                          title="Remover linha"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : (
                        <div className="h-10 w-10 shrink-0" />
                      )}
                    </div>
                  ))}

                  {!isLockedLinkedInvoiceData && (
                    <button
                      type="button"
                      onClick={addItem}
                      className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary/80 transition-colors mt-2"
                    >
                      <Plus className="h-4 w-4" />
                      {t("invoice_new.add_item")}
                    </button>
                  )}
                </div>
              </div>
            </div>
            {/* Totals */} {/* Footer Totals & Actions */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  {/* IVA Selection */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasIva}
                        onChange={(e) => setHasIva(e.target.checked)}
                        disabled={isTransportDoc || isLockedLinkedInvoiceData}
                        className="rounded border-gray-300 text-primary focus:ring-primary w-4 h-4 disabled:opacity-50"
                      />
                      IVA
                    </label>
                    <select
                      value={ivaRate}
                      onChange={(e) => setIvaRate(Number(e.target.value))}
                      disabled={!hasIva || isTransportDoc || isLockedLinkedInvoiceData}
                      className="h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                    >
                      <option value={16}>16% (Normal)</option>
                      <option value={0}>0% (Isento)</option>
                    </select>
                  </div>

                  {/* ISPC Selection */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasIspc}
                        onChange={(e) => setHasIspc(e.target.checked)}
                        disabled={
                          isTransportDoc ||
                          isLockedLinkedInvoiceData ||
                          (docType !== "VD" && docType !== "CT")
                        }
                        className="rounded border-gray-300 text-primary focus:ring-primary w-4 h-4 disabled:opacity-50"
                      />
                      ISPC
                    </label>
                    <select
                      value={ispcRate}
                      onChange={(e) => setIspcRate(Number(e.target.value))}
                      disabled={
                        !hasIspc ||
                        isTransportDoc ||
                        isLockedLinkedInvoiceData ||
                        (docType !== "VD" && docType !== "CT")
                      }
                      className="h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                    >
                      <option value={3}>3%</option>
                      <option value={12}>12%</option>
                      <option value={15}>15%</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("invoice_new.obs")}
                  </label>
                  <textarea
                    value={observations}
                    disabled={isLockedEmittedDoc}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder={t("invoice_new.obs_placeholder")}
                    className="min-h-[100px] w-full rounded-xl border border-border bg-card p-3.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-65"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4 flex flex-col justify-between">
                {!isTransportDoc ? (
                  <div className="space-y-2">
                    {isLinkedReceipt && (
                      <div className="rounded-xl bg-muted/40 border border-border/60 px-3 py-2 text-xs space-y-1 mb-2">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Total Fatura ({referenceInvoice})
                          </span>
                          <span className="font-semibold text-foreground">
                            {MT(rcState.netInvoiceTotal)}
                          </span>
                        </div>
                        {rcState.previousPaid > 0 && (
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Pago anteriormente</span>
                            <span className="font-semibold text-primary">
                              {MT(rcState.previousPaid)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Remanescente após recibo</span>
                          <span
                            className={cn(
                              "font-bold",
                              rcState.remainingAfter <= 0.01
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-amber-700 dark:text-amber-300",
                            )}
                          >
                            {MT(rcState.remainingAfter)}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t("invoice_new.subtotal")}</span>
                      <span className="font-semibold">{MT(calculations.subtotal)}</span>
                    </div>
                    {calculations.totalDiscount > 0 && (
                      <div className="flex justify-between text-sm text-destructive">
                        <span>{t("invoice_new.total_discount")}</span>
                        <span className="font-semibold">-{MT(calculations.totalDiscount)}</span>
                      </div>
                    )}
                    {hasIva && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">IVA ({ivaRate}%)</span>
                        <span className="font-semibold">{MT(calculations.totalIva)}</span>
                      </div>
                    )}
                    {hasIspc && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">ISPC ({ispcRate}%)</span>
                        <span className="font-semibold">{MT(calculations.totalIspc)}</span>
                      </div>
                    )}
                    <div className="border-t border-border pt-4 mt-2 flex justify-between">
                      <span className="font-bold text-foreground">
                        {isLinkedReceipt
                          ? "TOTAL PAGO NESTE RECIBO"
                          : t("invoice_new.total_to_pay")}
                      </span>
                      <span className="text-xl font-black text-primary">
                        {MT(calculations.total)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-center text-sm text-muted-foreground border-2 border-dashed border-border rounded-xl p-4">
                    {t("invoice_new.gr_msg")}
                  </div>
                )}

                <div className="pt-4 border-t border-border space-y-2.5">
                  {isLockedEmittedDoc ? (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => navigate({ to: "/painel/facturacao" })}
                        className="w-full rounded-full border border-border bg-background py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
                      >
                        Voltar
                      </button>
                      <button
                        type="button"
                        disabled={isExportingNow}
                        onClick={() => handleExportCurrentPdf()}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-70"
                      >
                        {isExportingNow ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        Baixar PDF
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => saveDocument.mutate("rascunho")}
                          disabled={saveDocument.isPending}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-border bg-background py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-70"
                        >
                          {saveDocument.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileEdit className="h-4 w-4" />
                          )}
                          {isEditing ? "Guardar Rascunho" : "Rascunho"}
                        </button>
                        <button
                          type="button"
                          onClick={() => saveDocument.mutate("emitido")}
                          disabled={saveDocument.isPending}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-70"
                        >
                          {saveDocument.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )}
                          {isEditing ? "Emitir Documento" : t("invoice_new.issue")}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate({ to: "/painel/facturacao" })}
                        className="w-full rounded-full py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition"
                      >
                        {t("invoice_new.cancel")} e voltar
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT SIDE: LIVE PREVIEW */}
          <div
            ref={previewContainerRef}
            className="flex flex-col items-center lg:sticky lg:top-20 bg-muted/20 rounded-3xl border border-border min-h-[500px] lg:max-h-[calc(100vh-6rem)] overflow-y-auto overflow-x-hidden relative w-full"
          >
            <div className="w-full sticky top-0 bg-card/95 backdrop-blur-md z-10 p-4 sm:p-5 pb-3 border-b border-border/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-foreground text-sm sm:text-base">
                    {t("invoice_new.preview")}
                  </h3>
                  <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-semibold">
                    {t("invoice_new.live")}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground font-medium hidden sm:inline">
                  Alternar Modelo
                </span>
              </div>

              {/* Template Selector Pills */}
              <InvoiceTemplateSelector
                selectedTemplate={selectedTemplate}
                onSelectTemplate={setSelectedTemplate}
                isPro={isPro}
                primaryColor={company?.primary_color}
              />

              {/* Document Language Selector */}
              <div className="flex items-center justify-between pt-1 border-t border-border/40">
                <InvoiceLanguageSelector
                  language={documentLanguage}
                  onLanguageChange={setDocumentLanguage}
                  primaryColor={company?.primary_color}
                />
              </div>
            </div>

            {/* The Auto-Scaled Preview */}
            <div className="flex w-full justify-center pb-8">
              <div
                style={{
                  width: `${794 * previewScale}px`,
                  height: `${1123 * previewScale}px`,
                  position: "relative",
                }}
              >
                <div
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: "top left",
                    width: "794px",
                    height: "1123px",
                    position: "absolute",
                    top: 0,
                    left: 0,
                  }}
                >
                  <DocumentPreview
                    language={documentLanguage}
                    template={selectedTemplate}
                    company={company}
                    client={clientId === "ocasional" ? ocasionalClient : selectedClient}
                    documentData={documentData}
                    items={items}
                    calculations={calculations}
                    hasIva={hasIva}
                    ivaRate={ivaRate}
                    hasIspc={hasIspc}
                    ispcRate={ispcRate}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* NÓ DEDICADO DE EXPORTAÇÃO E IMPRESSÃO (NUNCA DISPLAY:NONE, ESCALA 1:1, SEM TRANSFORMS) */}
      <div
        id="pdf-export-container"
        style={{
          position: "fixed",
          left: "-9999px",
          top: 0,
          width: "794px",
          minHeight: "1123px",
          background: "#ffffff",
          zIndex: -999,
          pointerEvents: "none",
        }}
        aria-hidden="true"
      >
        <DocumentPreview
          id="pdf-export-content"
          language={documentLanguage}
          template={selectedTemplate}
          company={company}
          client={clientId === "ocasional" ? ocasionalClient : selectedClient}
          documentData={{
            ...documentData,
            number: lastGeneratedNumber || documentData.number,
          }}
          items={items}
          calculations={calculations}
          hasIva={hasIva}
          ivaRate={ivaRate}
          hasIspc={hasIspc}
          ispcRate={ispcRate}
        />
      </div>

      {/* Modals */}
      <ClientModal
        isOpen={isClientModalOpen}
        onClose={() => setIsClientModalOpen(false)}
        companyId={company?.id || ""}
        onClientCreated={(id) => setClientId(id)}
      />

      <ProductModal
        isOpen={isProductModalOpen}
        onClose={() => {
          setIsProductModalOpen(false);
          setActiveItemRowId(null);
        }}
        companyId={company?.id || ""}
        onProductCreated={handleProductCreated}
      />

      <SuccessModal
        isOpen={isSuccessModalOpen}
        onClose={() => {
          setIsSuccessModalOpen(false);
          navigate({ to: "/painel/facturacao" });
        }}
        documentNumber={lastGeneratedNumber}
        mode={lastSaveMode}
        onDownload={() => handleExportCurrentPdf()}
        onPrint={() => {
          const exportElement =
            document.getElementById("pdf-export-content") || document.getElementById("pdf-content");
          if (exportElement) {
            printInvoiceElement(exportElement as HTMLElement, lastGeneratedNumber || "Documento");
          }
        }}
        onEmail={handleSendEmailClick}
        isSendingEmail={isSendingEmail}
        onSchedulePayment={
          (docType === "FT" || docType === "CT") && lastSavedDocId
            ? () => {
                setIsSuccessModalOpen(false);
                setIsScheduleModalOpen(true);
              }
            : undefined
        }
        onContinueEditing={
          lastSaveMode !== "issued" && lastSavedDocId
            ? () => {
                setIsSuccessModalOpen(false);
                if (!editId) {
                  navigate({
                    to: "/painel/facturacao/nova",
                    search: { editId: lastSavedDocId },
                  });
                }
              }
            : undefined
        }
        onNew={resetForm}
      />

      <EmailPromptModal
        isOpen={isEmailPromptOpen}
        onClose={() => setIsEmailPromptOpen(false)}
        onConfirm={executeEmailSend}
        initialEmail={getCurrentRecipientInfo().email}
        recipientName={getCurrentRecipientInfo().name}
        documentLabel={lastGeneratedNumber || documentData.number}
        isSending={isSendingEmail}
      />

      <PaymentScheduleModal
        isOpen={isScheduleModalOpen}
        onClose={() => {
          setIsScheduleModalOpen(false);
          navigate({ to: "/painel/pagamentos" });
        }}
        company={company || null}
        prefill={{
          direction: "receivable",
          documentId: lastSavedDocId,
          clientId: clientId && clientId !== "ocasional" ? clientId : null,
          counterpartyName:
            (clientId === "ocasional" ? ocasionalClient?.name : selectedClient?.name) || "",
          counterpartyPhone:
            (clientId === "ocasional" ? ocasionalClient?.phone : selectedClient?.phone) || "",
          counterpartyEmail:
            (clientId === "ocasional" ? ocasionalClient?.email : selectedClient?.email) || "",
          title: `Cobrança ${lastGeneratedNumber || documentData.number}`,
          category: "fatura",
          totalAmount: Number(calculations.total.toFixed(2)),
          firstDueDate: date,
        }}
      />
    </div>
  );
}

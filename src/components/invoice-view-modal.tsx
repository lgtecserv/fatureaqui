import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { DocumentPreview } from "@/components/document-preview";
import { InvoiceTemplateSelector } from "@/components/invoice-template-selector";
import { exportElementToPdf, printInvoiceElement } from "@/lib/pdf-export";
import { exportDocumentDataToVectorPdf } from "@/lib/invoice-vector-pdf";
import { Download, Printer, Mail, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Company, InvoiceTemplateId } from "@/types";
import { useProPlan } from "@/hooks/use-pro-plan";
import { InvoiceLanguageSelector } from "@/components/invoice-language-selector";
import type { InvoiceLanguage } from "@/lib/invoice-translations";
import { EmailPromptModal } from "@/components/email-prompt-modal";
import { sendDocumentByEmail } from "@/lib/document-email";
import { MT } from "@/lib/format";

interface InvoiceViewModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string | null;
  company: Company | null;
}

export function InvoiceViewModal({ isOpen, onClose, documentId, company }: InvoiceViewModalProps) {
  const { isPro } = useProPlan();
  const [isExporting, setIsExporting] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isEmailPromptOpen, setIsEmailPromptOpen] = useState(false);
  const [documentLanguage, setDocumentLanguage] = useState<InvoiceLanguage>("pt");
  const [selectedTemplate, setSelectedTemplate] = useState<InvoiceTemplateId>(
    (company?.invoice_template as InvoiceTemplateId) || "classic"
  );
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (company?.invoice_template) {
      setSelectedTemplate(company.invoice_template as InvoiceTemplateId);
    }
  }, [company?.invoice_template, isOpen]);

  const { data, isLoading } = useQuery({
    queryKey: ["document_detail", documentId],
    queryFn: async () => {
      if (!documentId) return null;
      
      const { data: doc, error: docError } = await supabase
        .from("documents")
        .select("*")
        .eq("id", documentId)
        .single();

      if (docError) throw docError;

      const { data: items, error: itemsError } = await supabase
        .from("document_items")
        .select("*")
        .eq("document_id", documentId)
        .order("order_index", { ascending: true });

      if (itemsError) throw itemsError;

      return { doc, items: items || [] };
    },
    enabled: !!documentId && isOpen,
  });

  if (!isOpen || !documentId) return null;

  const doc = data?.doc;
  const items = data?.items || [];

  const documentData = {
    type: doc?.type || "FT",
    status: doc?.status,
    date: doc?.date || "",
    number: doc?.number || "",
    reference_invoice: doc?.reference_invoice || undefined,
    reference_date: doc?.reference_date || undefined,
    reason: doc?.reason || undefined,
    origin: doc?.origin || undefined,
    destination: doc?.destination || undefined,
    driver: doc?.driver || undefined,
    vehicle_plate: doc?.vehicle_plate || undefined,
    observations: doc?.observations || undefined,
    amount_paid: doc?.amount_paid ?? undefined,
    referenced_invoice_total: doc?.referenced_invoice_total ?? undefined,
    previous_paid_amount: doc?.previous_paid_amount ?? undefined,
    remaining_balance: doc?.remaining_balance ?? undefined,
  };

  const clientData = {
    name: doc?.client_name || "Consumidor Final",
    company_name: doc?.client_company || undefined,
    nuit: doc?.client_nuit || "",
    phone: doc?.client_phone || "",
    email: doc?.client_email || "",
    address: doc?.client_address || "",
  };

  const formattedItems = items.map(
    (
      item: {
        id?: string;
        type?: "produto" | "servico";
        description: string;
        unit?: string;
        quantity?: number;
        unit_price?: number;
        discount_type?: "percentagem" | "valor";
        discount_value?: number;
      },
      index: number,
    ) => ({
      id: item.id || `item-${index}`,
      type: item.type || "produto",
      description: item.description,
      unit: item.unit || "un",
      quantity: item.quantity?.toString() || "1",
      unit_price: item.unit_price?.toString() || "0",
      discount_type: item.discount_type || "percentagem",
      discount_value: item.discount_value?.toString() || "0",
    }),
  );

  const calculations = {
    subtotal: doc?.subtotal || 0,
    totalDiscount: doc?.total_discount || 0,
    totalIva: doc?.total_iva || 0,
    totalIspc: doc?.total_ispc || 0,
    total: doc?.total || 0,
  };

  const handleDownload = async () => {
    setIsExporting(true);
    const toastId = toast.loading("A preparar PDF...");
    try {
      const fileName = (doc?.number || "fatura").replace(/\//g, "-");
      const vectorOk = await exportDocumentDataToVectorPdf({
        language: documentLanguage,
        template: selectedTemplate,
        company: company || null,
        client: clientData,
        documentData,
        items: formattedItems,
        calculations,
        hasIva: doc?.has_iva ?? true,
        ivaRate: doc?.iva_rate ?? 16,
        hasIspc: doc?.has_ispc ?? false,
        ispcRate: doc?.ispc_rate ?? 3,
        filename: `${fileName}.pdf`,
      });
      if (!vectorOk) {
        const el = document.getElementById("modal-pdf-content");
        if (!el) throw new Error("Elemento para PDF não encontrado");
        await exportElementToPdf(el, `${fileName}.pdf`);
      }
      toast.dismiss(toastId);
      toast.success("Download do PDF concluído com sucesso!");
    } catch (err: unknown) {
      console.error(err);
      toast.dismiss(toastId);
      toast.error(err instanceof Error ? err.message : "Erro ao gerar PDF.");
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    const el = document.getElementById("modal-pdf-content");
    if (el) {
      printInvoiceElement(el, doc?.number || "Fatura");
    }
  };

  const executeEmailSend = async (targetEmail: string, customMessage?: string) => {
    const el = document.getElementById("modal-pdf-content");

    setIsSendingEmail(true);
    const toastId = toast.loading(`A enviar PDF para ${targetEmail}...`);
    try {
      const fileName = (doc?.number || "documento").replace(/\//g, "-");
      const docTypeLabels: Record<string, string> = {
        FT: "Factura",
        VD: "Venda a Dinheiro",
        RC: "Recibo",
        NC: "Nota de Crédito",
        ND: "Nota de Débito",
        CT: "Cotação",
        GR: "Guia de Remessa",
      };
      const result = await sendDocumentByEmail({
        element: el,
        vectorInvoiceOptions: {
          language: documentLanguage,
          template: selectedTemplate,
          company: company || null,
          client: clientData,
          documentData,
          items: formattedItems,
          calculations,
          hasIva: doc?.has_iva ?? true,
          ivaRate: doc?.iva_rate ?? 16,
          hasIspc: doc?.has_ispc ?? false,
          ispcRate: doc?.ispc_rate ?? 3,
          filename: `${fileName}.pdf`,
        },
        toEmail: targetEmail,
        toName: doc?.client_name || undefined,
        documentNumber: doc?.number || undefined,
        documentType: docTypeLabels[doc?.type || ""] || doc?.type || "Documento",
        message: customMessage,
        companyName: company?.name || undefined,
        companyEmail: company?.email || undefined,
        companyPhone: company?.phone || undefined,
        companyLogoUrl: company?.logo_url || undefined,
        totalAmount: typeof doc?.total === "number" ? MT(doc.total) : undefined,
        filename: `${fileName}.pdf`,
      });

      toast.dismiss(toastId);
      if (!result.success) {
        toast.error(result.error || "Erro ao enviar email.");
        return;
      }

      toast.success(`Documento enviado para ${result.sentTo || targetEmail}!`);
      setIsEmailPromptOpen(false);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleSendEmailClick = () => {
    const registeredEmail = doc?.client_email?.trim();
    if (registeredEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registeredEmail)) {
      void executeEmailSend(registeredEmail);
    } else {
      setIsEmailPromptOpen(true);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border p-4 sm:px-6">
          <div>
            <h3 className="font-bold text-lg text-foreground flex items-center gap-2">
              <span>{doc?.number || "A carregar documento..."}</span>
              {doc?.type && (
                <span className="text-xs uppercase px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
                  {doc.type}
                </span>
              )}
            </h3>
            <p className="text-xs text-muted-foreground">
              {doc?.date ? `Emitido em ${doc.date} para ${doc.client_name}` : "A carregar dados..."}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleSendEmailClick}
              disabled={isLoading || isSendingEmail}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
              title="Enviar Documento por Email"
            >
              {isSendingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              <span className="hidden sm:inline">{isSendingEmail ? "Enviando..." : "Email"}</span>
            </button>
            <button
              onClick={handlePrint}
              disabled={isLoading}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
              title="Imprimir Documento"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Imprimir</span>
            </button>
            <button
              onClick={handleDownload}
              disabled={isLoading || isExporting}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 transition disabled:opacity-50"
              title="Baixar em PDF"
            >
              {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>Baixar PDF</span>
            </button>
            <button
              onClick={onClose}
              className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition ml-2"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Template & Language Selector Bar */}
        <div className="bg-muted/40 border-b border-border px-4 py-2 sm:px-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-muted-foreground shrink-0 hidden sm:inline">
              Modelo:
            </span>
            <InvoiceTemplateSelector
              selectedTemplate={selectedTemplate}
              onSelectTemplate={setSelectedTemplate}
              isPro={isPro}
              primaryColor={company?.primary_color}
            />
          </div>

          <InvoiceLanguageSelector
            language={documentLanguage}
            onLanguageChange={setDocumentLanguage}
            primaryColor={company?.primary_color}
          />
        </div>

        {/* Content Body */}
        <div ref={containerRef} className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/20 flex justify-center items-start">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm">A carregar detalhes da fatura...</p>
            </div>
          ) : (
            <div className="scale-90 sm:scale-100 origin-top shadow-xl rounded-lg overflow-hidden bg-white">
              <DocumentPreview
                id="modal-pdf-content"
                language={documentLanguage}
                template={selectedTemplate}
                company={company}
                client={clientData}
                documentData={documentData}
                items={formattedItems}
                calculations={calculations}
                hasIva={doc?.has_iva ?? true}
                ivaRate={doc?.iva_rate ?? 16}
                hasIspc={doc?.has_ispc ?? false}
                ispcRate={doc?.ispc_rate ?? 3}
              />
            </div>
          )}
        </div>

      </div>

      <EmailPromptModal
        isOpen={isEmailPromptOpen}
        onClose={() => setIsEmailPromptOpen(false)}
        onConfirm={executeEmailSend}
        initialEmail={doc?.client_email || ""}
        recipientName={doc?.client_name || undefined}
        documentLabel={doc?.number || undefined}
        isSending={isSendingEmail}
      />
    </div>
  );
}

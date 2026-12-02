import { supabase } from "@/lib/supabase";
import {
  generatePdfBase64FromElement,
  generatePdfBase64FromPages,
} from "@/lib/pdf-export";
import {
  generateContractPdfBase64,
  type ContractExportOptions,
} from "@/lib/contract-export";
import {
  generateDocumentDataPdfBase64,
  type VectorInvoicePdfOptions,
} from "@/lib/invoice-vector-pdf";

export interface SendDocumentByEmailParams {
  element?: HTMLElement | null;
  pageElements?: HTMLElement[];
  vectorInvoiceOptions?: VectorInvoicePdfOptions;
  vectorContractOptions?: ContractExportOptions;
  toEmail: string;
  toName?: string;
  documentNumber?: string;
  documentType?: string;
  subject?: string;
  message?: string;
  companyName?: string;
  companyEmail?: string;
  companyPhone?: string;
  companyLogoUrl?: string;
  totalAmount?: string;
  filename: string;
}

export interface SendDocumentByEmailResult {
  success: boolean;
  sentTo?: string;
  error?: string;
}

/**
 * Generates an instantaneous Vector PDF (with DOM raster fallback for non-Latin scripts)
 * and sends it as an attachment via the `send-document-email` Edge Function.
 */
export async function sendDocumentByEmail(
  params: SendDocumentByEmailParams
): Promise<SendDocumentByEmailResult> {
  try {
    const cleanEmail = params.toEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: "Endereço de email inválido." };
    }

    let pdfPayload: { base64: string; sizeBytes: number } | null = null;

    if (params.vectorContractOptions) {
      pdfPayload = await generateContractPdfBase64(params.vectorContractOptions);
    } else if (params.vectorInvoiceOptions) {
      pdfPayload = await generateDocumentDataPdfBase64(params.vectorInvoiceOptions);
    }

    if (!pdfPayload?.base64) {
      pdfPayload =
        params.pageElements && params.pageElements.length > 0
          ? await generatePdfBase64FromPages(params.pageElements)
          : params.element
            ? await generatePdfBase64FromElement(params.element)
            : null;
    }

    if (!pdfPayload?.base64) {
      return { success: false, error: "Não foi possível gerar o PDF do documento para envio." };
    }

    const safeFilename = (params.filename || "documento").replace(/[^\w.\-() ]+/g, "_");
    const attachmentFilename = safeFilename.toLowerCase().endsWith(".pdf")
      ? safeFilename
      : `${safeFilename}.pdf`;

    const { data, error } = await supabase.functions.invoke("send-document-email", {
      body: {
        toEmail: cleanEmail,
        toName: params.toName,
        subject: params.subject,
        message: params.message,
        documentNumber: params.documentNumber,
        documentType: params.documentType,
        companyName: params.companyName,
        companyEmail: params.companyEmail,
        companyPhone: params.companyPhone,
        companyLogoUrl: params.companyLogoUrl,
        totalAmount: params.totalAmount,
        attachmentBase64: pdfPayload.base64,
        attachmentFilename,
      },
    });

    if (error) {
      let msg = error.message || "Falha ao enviar email.";
      const context = (error as { context?: Response }).context;
      if (context && typeof context.json === "function") {
        try {
          const parsed = await context.json();
          if (parsed?.error) msg = String(parsed.error);
        } catch {
          // ignore non-json error body
        }
      }
      return { success: false, error: msg };
    }

    if (data?.error) {
      return { success: false, error: String(data.error) };
    }

    return { success: true, sentTo: data?.sentTo || cleanEmail };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erro inesperado ao enviar o email.",
    };
  }
}

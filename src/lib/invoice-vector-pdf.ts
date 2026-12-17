import type jsPDF from "jspdf";
import { saveJsPdfDownload } from "@/lib/native-download";
import type {
  Company,
  DocumentItemFormState,
  DocumentStatus,
  DocumentType,
  InvoiceTemplateId,
} from "@/types";
import { MT } from "@/lib/format";
import {
  getInvoiceTranslations,
  type InvoiceLanguage,
} from "@/lib/invoice-translations";
import {
  containsNonLatinScript,
  fitMmDimensions,
  hexToRgb,
  loadCachedImageForPdf,
  normalizePdfLatinText,
} from "@/lib/vector-pdf-utils";

export interface VectorInvoicePdfOptions {
  language?: InvoiceLanguage;
  template?: InvoiceTemplateId;
  company: Company | null;
  client: {
    name?: string | null;
    company_name?: string | null;
    address?: string | null;
    nuit?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null;
  documentData: {
    type: DocumentType;
    status?: DocumentStatus;
    date: string;
    reference_invoice?: string;
    reference_date?: string;
    reason?: string;
    origin?: string;
    destination?: string;
    driver?: string;
    vehicle_plate?: string;
    observations?: string;
    number?: string;
    amount_paid?: number;
    referenced_invoice_total?: number;
    previous_paid_amount?: number;
    remaining_balance?: number;
  };
  items: DocumentItemFormState[];
  calculations: {
    subtotal: number;
    totalDiscount: number;
    totalIva: number;
    totalIspc: number;
    total: number;
  };
  hasIva?: boolean;
  ivaRate: number;
  hasIspc?: boolean;
  ispcRate?: number;
  filename?: string;
}

const DEFAULT_PRIMARY_BY_TEMPLATE: Record<InvoiceTemplateId, [number, number, number]> = {
  classic: [2, 102, 77],
  corporate: [234, 179, 8],
  modern: [42, 46, 53],
  geometric: [245, 158, 11],
  boutique: [30, 58, 138],
};

function fmtMt(value: number): string {
  return normalizePdfLatinText(MT(value));
}

function shouldFallbackToDomCapture(opts: VectorInvoicePdfOptions): boolean {
  if (opts.language === "zh") return true;
  const probeStrings = [
    opts.company?.name,
    opts.company?.address,
    opts.client?.name,
    opts.client?.address,
    opts.documentData.reason,
    opts.documentData.observations,
    ...opts.items.map((i) => i.description),
  ];
  return probeStrings.some((s) => Boolean(s && containsNonLatinScript(s)));
}

function drawStatusWatermarkVector(pdf: jsPDF, status?: DocumentStatus) {
  if (status !== "rascunho" && status !== "cancelado") return;
  const label = status === "rascunho" ? "RASCUNHO" : "ANULADO";
  const color: [number, number, number] =
    status === "rascunho" ? [217, 119, 6] : [220, 38, 38];

  try {
    // @ts-expect-error jsPDF GState is available on runtime instance
    const gState = pdf.GState ? new pdf.GState({ opacity: 0.13 }) : null;
    if (gState) {
      pdf.setGState(gState);
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(58);
    pdf.setTextColor(color[0], color[1], color[2]);
    pdf.text(label, 105, 165, { align: "center", angle: 36 });
    if (gState) {
      // @ts-expect-error restore normal opacity
      pdf.setGState(new pdf.GState({ opacity: 1 }));
    }
  } catch {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(48);
    pdf.setTextColor(235, 210, 210);
    pdf.text(label, 105, 165, { align: "center", angle: 36 });
  }
}

function drawDigitalStampVector(
  pdf: jsPDF,
  company: Company | null,
  xMm: number,
  yMm: number,
  accentRgb: [number, number, number]
) {
  const name = normalizePdfLatinText(company?.name || "EMPRESA").toUpperCase();
  const shortName = name.length > 22 ? `${name.slice(0, 19)}...` : name;
  const nuit = normalizePdfLatinText(company?.nuit || "---");
  const city = normalizePdfLatinText(company?.city || "MAPUTO").toUpperCase().slice(0, 15);
  const style = company?.stamp_style || "style1";

  pdf.setDrawColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  pdf.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);

  if (style === "style4" || style === "style5") {
    pdf.setLineWidth(0.45);
    pdf.rect(xMm, yMm + 2, 34, 17, "S");
    pdf.setLineWidth(0.2);
    pdf.rect(xMm + 0.8, yMm + 2.8, 32.4, 15.4, "S");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6);
    pdf.text(shortName, xMm + 17, yMm + 7.2, { align: "center", maxWidth: 31 });
    pdf.setFontSize(5.5);
    pdf.text(`NUIT: ${nuit}`, xMm + 17, yMm + 11.2, { align: "center" });
    pdf.text(city, xMm + 17, yMm + 15.2, { align: "center" });
    return;
  }

  const cx = xMm + 12;
  const cy = yMm + 11;
  pdf.setLineWidth(0.5);
  pdf.circle(cx, cy, 10.5, "S");
  pdf.setLineWidth(0.2);
  pdf.circle(cx, cy, 9.2, "S");
  pdf.circle(cx, cy, 5.2, "S");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(4.6);
  pdf.text(shortName.slice(0, 14), cx, cy - 6.4, { align: "center" });
  pdf.text(city, cx, cy + 7.6, { align: "center" });
  pdf.setFontSize(4.4);
  pdf.text(`NUIT ${nuit}`, cx, cy + 1.2, { align: "center", maxWidth: 9.5 });
}

/**
 * Generates an instantaneous (<400ms) infinite-resolution Vector PDF faithfully
 * matching the selected FatureAqui invoice/receipt/note template.
 * Returns null only when non-Latin scripts (e.g. Chinese CJK) require DOM fallback.
 */
export async function buildInvoiceVectorPdf(
  options: VectorInvoicePdfOptions
): Promise<jsPDF | null> {
  if (shouldFallbackToDomCapture(options)) {
    return null;
  }

  const { jsPDF: JsPDF } = await import("jspdf");

  const language: InvoiceLanguage = options.language || "pt";
  const template: InvoiceTemplateId =
    options.template || options.company?.invoice_template || "classic";
  const tr = getInvoiceTranslations(language);
  const {
    company,
    client,
    documentData,
    items,
    calculations,
    hasIva = true,
    ivaRate,
    hasIspc = false,
    ispcRate = 3,
  } = options;

  const pdf = new JsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182 mm
  const darkNavy: [number, number, number] = [30, 34, 56];
  const primaryRgb = hexToRgb(
    company?.primary_color,
    DEFAULT_PRIMARY_BY_TEMPLATE[template] || [2, 102, 77]
  );
  const baseFont = template === "classic" ? "times" : "helvetica";

  const [logoImg, sigImg, stampImg] = await Promise.all([
    loadCachedImageForPdf(company?.logo_url),
    loadCachedImageForPdf(company?.signature_url),
    loadCachedImageForPdf(company?.stamp_url),
  ]);

  const docTypeName = normalizePdfLatinText(
    tr.documentTypes[documentData.type] || documentData.type
  ).toUpperCase();
  const companyName = normalizePdfLatinText(company?.name || "Sua Empresa, Lda");
  const companyAddress = normalizePdfLatinText(company?.address || "Endereço da Empresa");
  const companyNuit = normalizePdfLatinText(company?.nuit || "000000000");
  const companyPhone = normalizePdfLatinText(company?.phone || "+258 00 000 0000");
  const companyEmail = normalizePdfLatinText(company?.email || "contacto@empresa.com");
  const showFinancials = documentData.type !== "GR";
  const shouldShowPaymentInfo = ["FT", "CT", "ND"].includes(documentData.type);

  drawStatusWatermarkVector(pdf, documentData.status);

  let cursorY = 14;

  // --- TEMPLATE-SPECIFIC HEADER ---
  if (template === "geometric") {
    // Top-right diagonal banner
    pdf.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
    pdf.rect(86, 0, 16, 26, "F");
    pdf.triangle(78, 26, 86, 0, 86, 26, "F");
    pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.rect(98, 0, 112, 26, "F");
    pdf.triangle(90, 26, 98, 0, 98, 26, "F");

    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(17, 24, 39);
    pdf.text(companyAddress, pageW - marginX, 6.5, { align: "right", maxWidth: 96 });
    pdf.text(companyEmail, pageW - marginX, 11, { align: "right", maxWidth: 96 });
    pdf.text(companyPhone, pageW - marginX, 15.5, { align: "right", maxWidth: 96 });
    pdf.text(
      normalizePdfLatinText(company?.website || `${tr.labels.clientNuit} ${companyNuit}`),
      pageW - marginX,
      20,
      { align: "right", maxWidth: 96 }
    );

    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 56, 17);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, 7, dims.widthMm, dims.heightMm);
    } else {
      pdf.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
      pdf.roundedRect(marginX, 7, 10, 10, 1.5, 1.5, "F");
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(13);
      pdf.setTextColor(255, 255, 255);
      pdf.text(companyName.charAt(0) || "F", marginX + 5, 14, { align: "center" });
      pdf.setTextColor(17, 24, 39);
      pdf.setFontSize(12);
      pdf.text(companyName.toUpperCase(), marginX + 13, 12.5);
    }

    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(19);
    pdf.setTextColor(17, 24, 39);
    pdf.text(docTypeName, pageW - marginX, 37, { align: "right" });
    cursorY = 44;
  } else if (template === "corporate") {
    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 60, 17);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, 12, dims.widthMm, dims.heightMm);
    } else {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.roundedRect(marginX, 12, 13, 13, 1.5, 1.5, "F");
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(16);
      pdf.setTextColor(255, 255, 255);
      pdf.text(companyName.charAt(0) || "B", marginX + 6.5, 21, { align: "center" });
      pdf.setTextColor(17, 24, 39);
      pdf.setFontSize(15);
      pdf.text(companyName.toUpperCase(), marginX + 16, 18.5);
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(107, 114, 128);
      pdf.text(
        normalizePdfLatinText(company?.website || `NUIT: ${companyNuit}`),
        marginX + 16,
        23.5
      );
    }

    pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.roundedRect(pageW - marginX - 50, 12, 50, 8, 1, 1, "F");
    cursorY = 34;
  } else if (template === "modern") {
    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 60, 17);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, 13, dims.widthMm, dims.heightMm);
    } else {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.roundedRect(marginX, 13, 14, 14, 1.5, 1.5, "F");
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(15);
      pdf.setTextColor(255, 255, 255);
      pdf.text(companyName.charAt(0) || "F", marginX + 7, 22, { align: "center" });
      pdf.setTextColor(17, 24, 39);
      pdf.setFontSize(12);
      pdf.text(companyName, marginX + 17, 19);
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(107, 114, 128);
      pdf.text(`NUIT: ${companyNuit}`, marginX + 17, 24);
    }
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(20);
    pdf.setTextColor(17, 24, 39);
    pdf.text(docTypeName, pageW - marginX, 22, { align: "right" });
    cursorY = 35;
  } else if (template === "boutique") {
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(23);
    pdf.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.text(docTypeName, marginX, 21);

    pdf.setFont(baseFont, "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(55, 65, 81);
    let infoY = 27;
    if (!logoImg) {
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(17, 24, 39);
      pdf.text(companyName, marginX, infoY);
      infoY += 4.5;
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(55, 65, 81);
    }
    pdf.text(companyAddress, marginX, infoY, { maxWidth: 115 });
    pdf.text(`NUIT: ${companyNuit} | Tel: ${companyPhone}`, marginX, infoY + 4.2);
    pdf.text(companyEmail, marginX, infoY + 8.4);

    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 34, 20);
      pdf.addImage(
        logoImg.dataUrl,
        logoImg.format,
        pageW - marginX - dims.widthMm,
        12,
        dims.widthMm,
        dims.heightMm
      );
    }
    cursorY = Math.max(41, infoY + 13);
  } else {
    // Classic (Onda Geométrica)
    pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.rect(0, 0, pageW, 5.5, "F");
    pdf.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.setLineWidth(0.4);
    pdf.line(0, 7.2, pageW, 7.2);

    let compBottom = 14;
    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 60, 18);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, 13, dims.widthMm, dims.heightMm);
      compBottom = 13 + dims.heightMm + 3.5;
    } else {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.roundedRect(marginX, 13, 13, 13, 2, 2, "F");
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(15);
      pdf.setTextColor(255, 255, 255);
      pdf.text(companyName.charAt(0) || "F", marginX + 6.5, 21.5, { align: "center" });
      pdf.setFontSize(13);
      pdf.setTextColor(17, 24, 39);
      pdf.text(companyName, marginX, 30.5);
      compBottom = 35;
    }

    pdf.setFont(baseFont, "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(107, 114, 128);
    const addrLines = pdf.splitTextToSize(companyAddress, 98) as string[];
    pdf.text(addrLines, marginX, compBottom);
    const afterAddr = compBottom + addrLines.length * 3.9;
    pdf.text(`NUIT: ${companyNuit}  |  ${companyPhone}`, marginX, afterAddr);
    pdf.text(companyEmail, marginX, afterAddr + 4);

    // Right Doc Header
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(17.5);
    pdf.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.text(docTypeName, pageW - marginX, 19, { align: "right" });

    cursorY = Math.max(afterAddr + 9, 44);
  }

  // --- ENTITIES & METADATA ROW ---
  const clientName = normalizePdfLatinText(client?.name || tr.labels.clientName);
  const clientCompany = normalizePdfLatinText(client?.company_name || "");
  const clientAddress = normalizePdfLatinText(client?.address || tr.labels.clientAddress);
  const clientNuit = normalizePdfLatinText(client?.nuit || "-");
  const clientPhone = normalizePdfLatinText(client?.phone || "-");
  const docNumber = normalizePdfLatinText(documentData.number || "0000");
  const docDate = normalizePdfLatinText(documentData.date || "");
  const refInv = normalizePdfLatinText(documentData.reference_invoice || "");

  const halfW = (contentW - 10) / 2;

  if (template === "classic") {
    // Left accent Client card + Right Metadata card
    const cardStartY = cursorY;
    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(marginX, cardStartY, halfW + 10, 29, 2, 2, "F");
    pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    pdf.rect(marginX, cardStartY, 1.4, 29, "F");

    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(normalizePdfLatinText(tr.labels.invoiceTo).toUpperCase(), marginX + 5, cardStartY + 5.5);
    pdf.setFontSize(11);
    pdf.setTextColor(17, 24, 39);
    pdf.text(clientName, marginX + 5, cardStartY + 11, { maxWidth: halfW + 2 });
    let cy = cardStartY + 15.5;
    if (clientCompany) {
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(55, 65, 81);
      pdf.text(clientCompany, marginX + 5, cy, { maxWidth: halfW + 2 });
      cy += 4.2;
    }
    pdf.setFont(baseFont, "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    const cAddrWrapped = pdf.splitTextToSize(clientAddress, halfW + 2) as string[];
    pdf.text(cAddrWrapped.slice(0, 2), marginX + 5, cy);
    pdf.setTextColor(55, 65, 81);
    pdf.text(`${normalizePdfLatinText(tr.labels.clientNuit)} ${clientNuit}`, marginX + 5, cardStartY + 26);

    // Right Metadata Box
    const rightBoxX = pageW - marginX - 72;
    pdf.setFillColor(249, 250, 251);
    pdf.setDrawColor(229, 231, 235);
    pdf.setLineWidth(0.25);
    const metaBoxH = refInv ? 23 : 17;
    pdf.roundedRect(rightBoxX, cardStartY, 72, metaBoxH, 1.8, 1.8, "FD");
    pdf.setFontSize(8.5);
    pdf.setFont(baseFont, "normal");
    pdf.setTextColor(107, 114, 128);
    pdf.text(normalizePdfLatinText(tr.labels.invoiceNumber), rightBoxX + 4, cardStartY + 6);
    pdf.setFont(baseFont, "bold");
    pdf.setTextColor(17, 24, 39);
    pdf.text(docNumber, rightBoxX + 68, cardStartY + 6, { align: "right" });

    pdf.setFont(baseFont, "normal");
    pdf.setTextColor(107, 114, 128);
    pdf.text(normalizePdfLatinText(tr.labels.date), rightBoxX + 4, cardStartY + 12);
    pdf.setFont(baseFont, "bold");
    pdf.setTextColor(17, 24, 39);
    pdf.text(docDate, rightBoxX + 68, cardStartY + 12, { align: "right" });

    if (refInv) {
      pdf.setDrawColor(229, 231, 235);
      pdf.line(rightBoxX + 4, cardStartY + 15, rightBoxX + 68, cardStartY + 15);
      pdf.setFont(baseFont, "normal");
      pdf.setTextColor(107, 114, 128);
      pdf.text(normalizePdfLatinText(tr.labels.referenceDoc), rightBoxX + 4, cardStartY + 19.8);
      pdf.setFont(baseFont, "bold");
      pdf.setTextColor(17, 24, 39);
      pdf.text(refInv, rightBoxX + 68, cardStartY + 19.8, { align: "right" });
    }

    cursorY = cardStartY + 35;
  } else {
    // Two-column metadata + client grid (Corporate, Modern, Geometric, Boutique)
    const metaStartY = cursorY;

    if (template === "corporate") {
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(17);
      pdf.setTextColor(17, 24, 39);
      pdf.text(docTypeName, pageW - marginX, metaStartY + 1, { align: "right" });
    }

    // Left Column: Client or Doc Info depending on template
    const leftIsDoc = template === "geometric";
    const clientX = leftIsDoc ? marginX + halfW + 10 : marginX;
    const metaX = leftIsDoc ? marginX : marginX + halfW + 10;

    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(107, 114, 128);
    pdf.text(normalizePdfLatinText(tr.labels.invoiceTo).toUpperCase(), clientX, metaStartY);

    pdf.setFontSize(10);
    pdf.setTextColor(17, 24, 39);
    pdf.text(clientName, clientX, metaStartY + 5, { maxWidth: halfW });
    let cY = metaStartY + 9.5;
    if (clientCompany) {
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(75, 85, 99);
      pdf.text(clientCompany, clientX, cY, { maxWidth: halfW });
      cY += 4;
    }
    pdf.setFont(baseFont, "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(107, 114, 128);
    const addrSplit = pdf.splitTextToSize(clientAddress, halfW) as string[];
    pdf.text(addrSplit.slice(0, 2), clientX, cY);
    cY += Math.min(addrSplit.length, 2) * 4;
    pdf.setTextColor(55, 65, 81);
    pdf.text(
      `${normalizePdfLatinText(tr.labels.clientNuit)} ${clientNuit}   |   ${normalizePdfLatinText(tr.labels.clientPhone)} ${clientPhone}`,
      clientX,
      cY + 0.5,
      { maxWidth: halfW }
    );

    // Metadata Column
    let mY = template === "corporate" ? metaStartY + 7 : metaStartY;
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(107, 114, 128);
    pdf.text(
      normalizePdfLatinText(tr.labels.invoiceNumber).replace(":", "").toUpperCase(),
      metaX,
      mY
    );
    mY += 5;

    const metaRows: Array<[string, string]> = [
      [normalizePdfLatinText(tr.labels.invoiceNumber), docNumber],
      [normalizePdfLatinText(tr.labels.date), docDate],
    ];
    if (refInv) {
      metaRows.push([normalizePdfLatinText(tr.labels.referenceDoc), refInv]);
    }
    for (const [k, v] of metaRows) {
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(107, 114, 128);
      pdf.text(k, metaX, mY);
      pdf.setFont(baseFont, "bold");
      pdf.setTextColor(17, 24, 39);
      pdf.text(v, metaX + halfW, mY, { align: "right" });
      pdf.setDrawColor(229, 231, 235);
      pdf.setLineWidth(0.2);
      pdf.line(metaX, mY + 1.5, metaX + halfW, mY + 1.5);
      mY += 5.2;
    }

    const rowEnd = Math.max(cY + 5, mY + 2);
    if (template === "boutique" || template === "modern") {
      pdf.setDrawColor(template === "boutique" ? 17 : 229, template === "boutique" ? 24 : 231, template === "boutique" ? 39 : 235);
      pdf.setLineWidth(template === "boutique" ? 0.5 : 0.3);
      pdf.line(marginX, rowEnd, pageW - marginX, rowEnd);
      cursorY = rowEnd + 6;
    } else {
      cursorY = rowEnd + 4;
    }
  }

  // Transport block for GR
  if (documentData.type === "GR") {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, cursorY, contentW, 18, 1.5, 1.5, "FD");
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text("GUIA DE TRANSPORTE", marginX + 4, cursorY + 5);
    pdf.setFont(baseFont, "normal");
    pdf.setTextColor(31, 41, 55);
    pdf.text(
      `${normalizePdfLatinText(tr.labels.transportOrigin)} ${normalizePdfLatinText(documentData.origin || "-")}   |   ${normalizePdfLatinText(tr.labels.transportDestination)} ${normalizePdfLatinText(documentData.destination || "-")}`,
      marginX + 4,
      cursorY + 10.2,
      { maxWidth: contentW - 8 }
    );
    pdf.text(
      `${normalizePdfLatinText(tr.labels.driver)} ${normalizePdfLatinText(documentData.driver || "-")}   |   ${normalizePdfLatinText(tr.labels.vehiclePlate)} ${normalizePdfLatinText(documentData.vehicle_plate || "-")}`,
      marginX + 4,
      cursorY + 15,
      { maxWidth: contentW - 8 }
    );
    cursorY += 23;
  }

  // --- ITEMS TABLE (MULTI-PAGE SUPPORTED) ---
  const isBorderedTable = template === "geometric" || template === "corporate";
  const cols = showFinancials
    ? {
        no: { x: marginX, w: 10 },
        desc: { x: marginX + 10, w: 74 },
        unit: { x: marginX + 84, w: 15 },
        qty: { x: marginX + 99, w: 15 },
        price: { x: marginX + 114, w: 25 },
        disc: { x: marginX + 139, w: 16 },
        total: { x: marginX + 155, w: 27 },
      }
    : {
        no: { x: marginX, w: 12 },
        desc: { x: marginX + 12, w: 122 },
        unit: { x: marginX + 134, w: 24 },
        qty: { x: marginX + 158, w: 24 },
        price: undefined,
        disc: undefined,
        total: undefined,
      };

  const drawTableHeader = () => {
    const headerH = 8.5;
    if (isBorderedTable) {
      const hdrRgb = template === "geometric" ? darkNavy : [17, 24, 39];
      pdf.setFillColor(hdrRgb[0], hdrRgb[1], hdrRgb[2]);
      pdf.rect(marginX, cursorY, contentW, headerH, "F");
      pdf.setTextColor(255, 255, 255);
    } else {
      pdf.setDrawColor(
        template === "classic" ? primaryRgb[0] : 17,
        template === "classic" ? primaryRgb[1] : 24,
        template === "classic" ? primaryRgb[2] : 39
      );
      pdf.setLineWidth(0.5);
      pdf.line(marginX, cursorY + headerH, pageW - marginX, cursorY + headerH);
      pdf.setTextColor(75, 85, 99);
    }

    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(7.5);
    const textY = cursorY + 5.5;
    pdf.text(normalizePdfLatinText(tr.labels.itemNumber).toUpperCase(), cols.no.x + cols.no.w / 2, textY, {
      align: "center",
    });
    pdf.text(normalizePdfLatinText(tr.labels.description).toUpperCase(), cols.desc.x + 2, textY);
    pdf.text(normalizePdfLatinText(tr.labels.unit).toUpperCase(), cols.unit.x + cols.unit.w / 2, textY, {
      align: "center",
    });
    pdf.text(normalizePdfLatinText(tr.labels.quantity).toUpperCase(), cols.qty.x + cols.qty.w / 2, textY, {
      align: "center",
    });
    if (showFinancials && cols.price && cols.disc && cols.total) {
      pdf.text(
        normalizePdfLatinText(tr.labels.unitPrice).toUpperCase(),
        cols.price.x + cols.price.w - 2,
        textY,
        { align: "right" }
      );
      pdf.text(
        normalizePdfLatinText(tr.labels.discount).toUpperCase(),
        cols.disc.x + cols.disc.w / 2,
        textY,
        { align: "center" }
      );
      pdf.text(
        normalizePdfLatinText(tr.labels.total).toUpperCase(),
        cols.total.x + cols.total.w - 2,
        textY,
        { align: "right" }
      );
    }

    cursorY += headerH;
  };

  drawTableHeader();

  const tableBottomLimitY = pageH - 28;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const desc = normalizePdfLatinText(it.description || tr.labels.noItems || "-");
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8.5);
    const descLines = pdf.splitTextToSize(desc, cols.desc.w - 4) as string[];
    const rowH = Math.max(8, descLines.length * 4 + 3.5);

    if (cursorY + rowH > tableBottomLimitY) {
      pdf.addPage();
      drawStatusWatermarkVector(pdf, documentData.status);
      cursorY = 16;
      drawTableHeader();
    }

    if (!isBorderedTable && i % 2 === 1) {
      pdf.setFillColor(249, 250, 251);
      pdf.rect(marginX, cursorY, contentW, rowH, "F");
    }

    if (isBorderedTable) {
      pdf.setDrawColor(156, 163, 175);
      pdf.setLineWidth(0.2);
      pdf.rect(marginX, cursorY, contentW, rowH, "S");
    } else {
      pdf.setDrawColor(243, 244, 246);
      pdf.setLineWidth(0.2);
      pdf.line(marginX, cursorY + rowH, pageW - marginX, cursorY + rowH);
    }

    const rowTextY = cursorY + 5;
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(75, 85, 99);
    pdf.text(String(i + 1), cols.no.x + cols.no.w / 2, rowTextY, { align: "center" });

    pdf.setTextColor(17, 24, 39);
    pdf.text(descLines, cols.desc.x + 2, rowTextY);

    pdf.setFont(baseFont, "normal");
    pdf.setTextColor(107, 114, 128);
    pdf.text(normalizePdfLatinText(it.unit || "UN").toUpperCase(), cols.unit.x + cols.unit.w / 2, rowTextY, {
      align: "center",
    });

    pdf.setFont(baseFont, "bold");
    pdf.setTextColor(17, 24, 39);
    pdf.text(String(it.quantity || "1"), cols.qty.x + cols.qty.w / 2, rowTextY, { align: "center" });

    if (showFinancials && cols.price && cols.disc && cols.total) {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.unit_price) || 0;
      const discVal = Number(it.discount_value) || 0;
      let sub = qty * price;
      sub -= it.discount_type === "percentagem" ? sub * (discVal / 100) : discVal;

      pdf.setFont(baseFont, "normal");
      pdf.setTextColor(55, 65, 81);
      pdf.text(fmtMt(price), cols.price.x + cols.price.w - 2, rowTextY, { align: "right" });

      pdf.setTextColor(107, 114, 128);
      const discTxt =
        discVal > 0 ? (it.discount_type === "percentagem" ? `${discVal}%` : fmtMt(discVal)) : "-";
      pdf.text(discTxt, cols.disc.x + cols.disc.w / 2, rowTextY, { align: "center" });

      pdf.setFont(baseFont, "bold");
      pdf.setTextColor(17, 24, 39);
      pdf.text(fmtMt(sub), cols.total.x + cols.total.w - 2, rowTextY, { align: "right" });
    }

    cursorY += rowH;
  }

  cursorY += 7;

  // Ensure lower summary + totals + signature fit together on current page (~78mm)
  if (cursorY + 75 > pageH - 12) {
    pdf.addPage();
    drawStatusWatermarkVector(pdf, documentData.status);
    cursorY = 18;
  }

  // --- LOWER SUMMARY: LEFT (PAYMENT + NOTES + STAMP) & RIGHT (TOTALS + SIGNATURE) ---
  const lowerStartY = cursorY;
  let leftY = lowerStartY;
  const leftW = showFinancials ? 102 : contentW;

  if (
    shouldShowPaymentInfo &&
    (company?.bank_name || company?.bank_account || company?.mpesa_number || company?.emola_number)
  ) {
    const pLines: string[] = [];
    if (company?.bank_name) pLines.push(`${normalizePdfLatinText(tr.labels.bank)} ${normalizePdfLatinText(company.bank_name)}`);
    if (company?.bank_holder) pLines.push(`${normalizePdfLatinText(tr.labels.accountHolder)} ${normalizePdfLatinText(company.bank_holder)}`);
    if (company?.bank_account) pLines.push(`${normalizePdfLatinText(tr.labels.accountNumber)} ${normalizePdfLatinText(company.bank_account)}`);
    if (company?.bank_iban) pLines.push(`${normalizePdfLatinText(tr.labels.nibIban)} ${normalizePdfLatinText(company.bank_iban)}`);
    if (company?.mpesa_number) pLines.push(`${normalizePdfLatinText(tr.labels.mpesa)} ${normalizePdfLatinText(company.mpesa_number)}`);
    if (company?.emola_number) pLines.push(`${normalizePdfLatinText(tr.labels.emola)} ${normalizePdfLatinText(company.emola_number)}`);

    const boxH = 8 + pLines.length * 4;
    pdf.setFillColor(249, 250, 251);
    pdf.setDrawColor(229, 231, 235);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, leftY, leftW, boxH, 1.5, 1.5, "FD");
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(17, 24, 39);
    pdf.text(normalizePdfLatinText(tr.labels.paymentInfo).toUpperCase(), marginX + 3, leftY + 5);
    pdf.setFont(baseFont, "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(55, 65, 81);
    pLines.forEach((line, idx) => {
      pdf.text(line, marginX + 3, leftY + 9.2 + idx * 4, { maxWidth: leftW - 6 });
    });
    leftY += boxH + 4;
  }

  if (documentData.reason) {
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(31, 41, 55);
    const reasonLines = pdf.splitTextToSize(
      `Motivo: ${normalizePdfLatinText(documentData.reason)}`,
      leftW
    ) as string[];
    pdf.text(reasonLines, marginX, leftY);
    leftY += reasonLines.length * 4 + 2;
  }

  pdf.setFont(baseFont, "bold");
  pdf.setFontSize(8);
  pdf.setTextColor(31, 41, 55);
  pdf.text(normalizePdfLatinText(tr.labels.termsAndConditions), marginX, leftY);
  leftY += 4;
  pdf.setFont(baseFont, "normal");
  pdf.setFontSize(7.5);
  pdf.setTextColor(107, 114, 128);
  const obsLines = pdf.splitTextToSize(
    normalizePdfLatinText(documentData.observations || tr.labels.defaultTerms),
    leftW
  ) as string[];
  pdf.text(obsLines.slice(0, 5), marginX, leftY);
  leftY += Math.min(obsLines.length, 5) * 3.8 + 4;

  // Stamp on Left
  if (stampImg) {
    const sDims = fitMmDimensions(stampImg.pixelWidth, stampImg.pixelHeight, 24, 24);
    pdf.addImage(stampImg.dataUrl, stampImg.format, marginX, leftY, sDims.widthMm, sDims.heightMm);
    leftY += sDims.heightMm + 3;
  } else if (company?.use_digital_stamp !== false) {
    drawDigitalStampVector(pdf, company, marginX, leftY, primaryRgb);
    leftY += 24;
  }

  // Right: Totals & Authorised Signature
  if (showFinancials) {
    const totW = 68;
    const totX = pageW - marginX - totW;
    let totY = lowerStartY;

    const summaryRows: Array<{ label: string; value: string; isDiscount?: boolean }> = [
      { label: normalizePdfLatinText(tr.labels.subtotal), value: fmtMt(calculations.subtotal) },
    ];
    if (calculations.totalDiscount > 0) {
      summaryRows.push({
        label: normalizePdfLatinText(tr.labels.totalDiscount),
        value: `-${fmtMt(calculations.totalDiscount)}`,
        isDiscount: true,
      });
    }
    if (hasIva) {
      summaryRows.push({
        label: `${normalizePdfLatinText(tr.labels.vat)} (${ivaRate}%)`,
        value: fmtMt(calculations.totalIva),
      });
    }
    if (hasIspc) {
      summaryRows.push({
        label: `${normalizePdfLatinText(tr.labels.ispc)} (${ispcRate}%)`,
        value: fmtMt(calculations.totalIspc),
      });
    }

    for (const r of summaryRows) {
      if (isBorderedTable) {
        pdf.setDrawColor(17, 24, 39);
        pdf.setLineWidth(0.2);
        pdf.rect(totX, totY, totW, 7, "S");
      } else {
        pdf.setDrawColor(229, 231, 235);
        pdf.setLineWidth(0.2);
        pdf.line(totX, totY + 7, totX + totW, totY + 7);
      }
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(r.isDiscount ? 220 : 75, r.isDiscount ? 38 : 85, r.isDiscount ? 38 : 99);
      pdf.text(r.label, totX + 3, totY + 4.8);
      pdf.setFont(baseFont, "bold");
      pdf.setTextColor(r.isDiscount ? 220 : 17, r.isDiscount ? 38 : 24, r.isDiscount ? 38 : 39);
      pdf.text(r.value, totX + totW - 3, totY + 4.8, { align: "right" });
      totY += 7;
    }

    // Highlighted Total Row
    if (isBorderedTable) {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.rect(totX, totY, totW, 9, "F");
      const textDark = template === "corporate";
      pdf.setTextColor(textDark ? 17 : 255, textDark ? 24 : 255, textDark ? 39 : 255);
    } else {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(totX, totY, totW, 9, "F");
      pdf.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    }
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(10);
    pdf.text(
      normalizePdfLatinText(template === "classic" ? tr.labels.totalToPay : tr.labels.total).toUpperCase(),
      totX + 3,
      totY + 6
    );
    pdf.text(fmtMt(calculations.total), totX + totW - 3, totY + 6, { align: "right" });
    totY += 12;

    if (
      documentData.type === "RC" &&
      documentData.reference_invoice &&
      documentData.referenced_invoice_total !== undefined &&
      documentData.referenced_invoice_total !== null
    ) {
      const invTotal = Number(documentData.referenced_invoice_total) || 0;
      const prevPaid = Number(documentData.previous_paid_amount) || 0;
      const paidNow = Number(documentData.amount_paid ?? calculations.total) || 0;
      const remaining = Math.max(0, Number(documentData.remaining_balance ?? 0) || 0);
      const receiptRows: Array<{ label: string; value: string; bold?: boolean }> = [
        {
          label: normalizePdfLatinText(language === "en" ? "Invoice Total" : "Total Fatura"),
          value: fmtMt(invTotal),
        },
      ];
      if (prevPaid > 0.01) {
        receiptRows.push({
          label: normalizePdfLatinText(language === "en" ? "Prev. Paid" : "Pago Anterior"),
          value: fmtMt(prevPaid),
        });
      }
      receiptRows.push({
        label: normalizePdfLatinText(language === "en" ? "Paid Here" : "Pago Neste Recibo"),
        value: fmtMt(paidNow),
      });
      receiptRows.push({
        label: normalizePdfLatinText(language === "en" ? "Remaining" : "Remanescente"),
        value: `${fmtMt(remaining)}${remaining <= 0.01 ? (language === "en" ? " (Settled)" : " (Pago)") : ""}`,
        bold: true,
      });

      const boxH = 5 + receiptRows.length * 4.6 + 2;
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.25);
      pdf.rect(totX, totY, totW, boxH, "FD");

      let rowY = totY + 4;
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(7.2);
      pdf.setTextColor(55, 65, 81);
      pdf.text(
        normalizePdfLatinText(
          `${language === "en" ? "Settlement" : "Liquidacao"} (${documentData.reference_invoice})`
        ),
        totX + 2.5,
        rowY
      );
      rowY += 4.5;

      for (const rr of receiptRows) {
        pdf.setFont(baseFont, rr.bold ? "bold" : "normal");
        pdf.setFontSize(7.5);
        pdf.setTextColor(rr.bold ? 17 : 75, rr.bold ? 24 : 85, rr.bold ? 39 : 99);
        pdf.text(rr.label, totX + 2.5, rowY);
        pdf.setFont(baseFont, "bold");
        pdf.text(rr.value, totX + totW - 2.5, rowY, { align: "right" });
        rowY += 4.6;
      }
      totY += boxH + 4;
    } else {
      totY += 3;
    }

    // Signature block
    if (sigImg) {
      const sigDims = fitMmDimensions(sigImg.pixelWidth, sigImg.pixelHeight, 34, 11);
      pdf.addImage(
        sigImg.dataUrl,
        sigImg.format,
        totX + totW / 2 - sigDims.widthMm / 2,
        totY,
        sigDims.widthMm,
        sigDims.heightMm
      );
    }
    pdf.setDrawColor(55, 65, 81);
    pdf.setLineWidth(0.3);
    pdf.line(totX + 6, totY + 12, totX + totW - 6, totY + 12);
    pdf.setFont(baseFont, "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(75, 85, 99);
    pdf.text(normalizePdfLatinText(tr.labels.authorisedSignature).toUpperCase(), totX + totW / 2, totY + 16, {
      align: "center",
    });
  }

  // --- TEMPLATE FOOTER STRIP ON LAST PAGE + CERTIFICATION ---
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    if (p === totalPages && template === "geometric") {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.rect(0, pageH - 4, pageW - 28, 4, "F");
      pdf.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
      pdf.rect(pageW - 28, pageH - 4, 28, 4, "F");
    } else if (p === totalPages && template === "corporate") {
      pdf.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      pdf.rect(0, pageH - 8, pageW, 8, "F");
      pdf.setFont(baseFont, "bold");
      pdf.setFontSize(7.5);
      pdf.setTextColor(17, 24, 39);
      pdf.text(`${companyPhone}   |   ${companyAddress}   |   ${companyEmail}`, pageW / 2, pageH - 3, {
        align: "center",
        maxWidth: contentW,
      });
    } else {
      pdf.setFont(baseFont, "normal");
      pdf.setFontSize(7.5);
      pdf.setTextColor(148, 163, 184);
      pdf.text(normalizePdfLatinText(tr.labels.softwareCertification), marginX, pageH - 7);
      if (totalPages > 1) {
        pdf.text(`Pág. ${p}/${totalPages}`, pageW - marginX, pageH - 7, { align: "right" });
      }
    }
  }

  return pdf;
}

export async function exportDocumentDataToVectorPdf(
  options: VectorInvoicePdfOptions
): Promise<boolean> {
  const pdf = await buildInvoiceVectorPdf(options);
  if (!pdf) return false;
  const rawName = (options.filename || options.documentData.number || "documento").replace(
    /\//g,
    "-"
  );
  return saveJsPdfDownload(pdf, rawName);
}

export async function generateDocumentDataPdfBase64(
  options: VectorInvoicePdfOptions
): Promise<{ base64: string; sizeBytes: number } | null> {
  const pdf = await buildInvoiceVectorPdf(options);
  if (!pdf) return null;
  const dataUri = pdf.output("datauristring");
  const base64 = dataUri.split(",")[1] || "";
  const sizeBytes = Math.ceil((base64.length * 3) / 4);
  return { base64, sizeBytes };
}

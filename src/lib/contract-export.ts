import type { Document as DocxDocument, Paragraph as DocxParagraph, Table as DocxTable, TextRun as DocxTextRun } from "docx";
import type jsPDF from "jspdf";
import type { Company } from "@/types";
import {
  fitMmDimensions,
  hexToRgb,
  loadCachedImageForPdf,
  normalizePdfLatinText,
} from "@/lib/vector-pdf-utils";

export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type ContractBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "subheading"; text: string }
  | { type: "paragraph"; runs: InlineRun[] }
  | { type: "bullet"; runs: InlineRun[] }
  | { type: "numbered"; label: string; runs: InlineRun[] }
  | { type: "hr" }
  | { type: "signatures"; rawLines: string[] };

export interface PaginatedContractPage {
  pageNumber: number;
  blocks: ContractBlock[];
}

export interface ContractExportOptions {
  title: string;
  markdown: string;
  company: Partial<Company> | null;
  counterpartyName?: string;
  counterpartyNuit?: string;
  counterpartyAddress?: string;
  city?: string;
  documentDate?: string;
  filename?: string;
  includeSignatureStamp?: boolean;
}

/**
 * Parses simple inline **bold** and *italic* markdown spans into typed runs.
 */
export function parseInlineRuns(input: string): InlineRun[] {
  const runs: InlineRun[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: input.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      runs.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      runs.push({ text: token.slice(1, -1), italic: true });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < input.length) {
    runs.push({ text: input.slice(lastIndex) });
  }

  return runs.length > 0 ? runs : [{ text: input }];
}

function isSignatureSectionHeading(line: string): boolean {
  const normalized = line
    .replace(/^#+\s*/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
  return (
    normalized.startsWith("ASSINATURAS") ||
    normalized.startsWith("ASSINATURA DAS PARTES") ||
    normalized.startsWith("SIGNATURES")
  );
}

/**
 * Parses contract Markdown into structured document blocks suitable for both
 * multi-page A4 HTML rendering and native Word (.docx) export.
 */
export function parseContractMarkdown(markdown: string, fallbackTitle?: string): ContractBlock[] {
  const lines = (markdown || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: ContractBlock[] = [];
  let inSignatureSection = false;
  const signatureLines: string[] = [];
  let paragraphBuffer: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length === 0) return;
    const joined = paragraphBuffer.join(" ").replace(/\s+/g, " ").trim();
    paragraphBuffer = [];
    if (joined) {
      blocks.push({ type: "paragraph", runs: parseInlineRuns(joined) });
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (inSignatureSection) {
      if (trimmed) signatureLines.push(trimmed);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushParagraph();
      blocks.push({ type: "hr" });
      continue;
    }

    if (isSignatureSectionHeading(trimmed)) {
      flushParagraph();
      inSignatureSection = true;
      continue;
    }

    if (trimmed.startsWith("# ") && !trimmed.startsWith("## ")) {
      flushParagraph();
      blocks.push({ type: "title", text: trimmed.slice(2).trim() });
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushParagraph();
      blocks.push({ type: "heading", text: trimmed.slice(3).trim() });
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushParagraph();
      blocks.push({ type: "subheading", text: trimmed.slice(4).trim() });
      continue;
    }

    if (/^[-•*]\s+/.test(trimmed)) {
      flushParagraph();
      blocks.push({
        type: "bullet",
        runs: parseInlineRuns(trimmed.replace(/^[-•*]\s+/, "")),
      });
      continue;
    }

    const numberedMatch = trimmed.match(/^(\d+[.)]|[a-zA-Z]\))\s+(.+)$/);
    if (numberedMatch) {
      flushParagraph();
      blocks.push({
        type: "numbered",
        label: numberedMatch[1],
        runs: parseInlineRuns(numberedMatch[2]),
      });
      continue;
    }

    paragraphBuffer.push(trimmed);
  }

  flushParagraph();

  // Ensure a top-level title exists if markdown started directly with clauses
  if (fallbackTitle && !blocks.some((b) => b.type === "title")) {
    blocks.unshift({ type: "title", text: fallbackTitle });
  }

  // Always append a formal signature block at the end of the contract
  blocks.push({
    type: "signatures",
    rawLines: signatureLines,
  });

  return blocks;
}

function estimatePlainTextLength(runs: InlineRun[]): number {
  return runs.reduce((acc, r) => acc + r.text.length, 0);
}

/**
 * Estimates rendered height in px on a standard A4 page with Times New Roman 11.5pt
 * and 794px page width (~638px printable text width). Slightly conservative so lines
 * never clip near page footers.
 */
export function estimateContractBlockHeightPx(block: ContractBlock): number {
  const charsPerLine = 78;
  const bodyLineHeight = 23;

  switch (block.type) {
    case "title": {
      const lines = Math.max(1, Math.ceil(block.text.length / 44));
      return lines * 26 + 22;
    }
    case "heading": {
      const lines = Math.max(1, Math.ceil(block.text.length / 60));
      return lines * 23 + 22;
    }
    case "subheading": {
      const lines = Math.max(1, Math.ceil(block.text.length / 68));
      return lines * 22 + 14;
    }
    case "paragraph": {
      const len = estimatePlainTextLength(block.runs);
      const lines = Math.max(1, Math.ceil(len / charsPerLine));
      return lines * bodyLineHeight + 12;
    }
    case "bullet":
    case "numbered": {
      const len = estimatePlainTextLength(block.runs);
      const lines = Math.max(1, Math.ceil(len / (charsPerLine - 5)));
      return lines * bodyLineHeight + 8;
    }
    case "hr":
      return 18;
    case "signatures":
      return 190;
  }
}

/**
 * Splits structured contract blocks cleanly across A4 pages without orphan clause
 * headings or mid-paragraph clipping.
 */
export function paginateContractBlocks(blocks: ContractBlock[]): PaginatedContractPage[] {
  const firstPageBudget = 760; // Leaves room for full company logo/header + bottom footer
  const nextPageBudget = 875;  // Leaves room for compact running header + bottom footer

  const pages: PaginatedContractPage[] = [];
  let currentBlocks: ContractBlock[] = [];
  let usedHeight = 0;

  const getCurrentBudget = () => (pages.length === 0 ? firstPageBudget : nextPageBudget);

  const pushPage = () => {
    pages.push({
      pageNumber: pages.length + 1,
      blocks: currentBlocks,
    });
    currentBlocks = [];
    usedHeight = 0;
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const blockHeight = estimateContractBlockHeightPx(block);
    const budget = getCurrentBudget();

    // Keep clause headings attached to the next content block so no orphan headings appear
    const isHeadingLike = block.type === "heading" || block.type === "subheading";
    const nextBlock = blocks[i + 1];
    const lookaheadHeight =
      isHeadingLike && nextBlock ? estimateContractBlockHeightPx(nextBlock) : 0;

    const neededHeight = blockHeight + Math.min(lookaheadHeight, 120);

    if (currentBlocks.length > 0 && usedHeight + neededHeight > budget) {
      pushPage();
    }

    currentBlocks.push(block);
    usedHeight += blockHeight;
  }

  if (currentBlocks.length > 0 || pages.length === 0) {
    pushPage();
  }

  return pages;
}

function getImageDimensionsFromBytes(bytes: Uint8Array, mimeType: string): { width: number; height: number } {
  try {
    // PNG IHDR signature: bytes 16..23 hold big-endian width and height
    if (
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
    }

    // JPEG SOF0/SOF2 marker scan
    if (mimeType.includes("jpeg") || mimeType.includes("jpg") || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
      let offset = 2;
      while (offset + 8 < bytes.length) {
        if (bytes[offset] !== 0xff) break;
        const marker = bytes[offset + 1];
        if (marker === 0xc0 || marker === 0xc2) {
          const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
          const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
          if (width > 0 && height > 0) return { width, height };
        }
        const segmentLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (segmentLen < 2) break;
        offset += 2 + segmentLen;
      }
    }
  } catch {
    // ignore parser failure
  }
  return { width: 140, height: 48 };
}

function fitDimensions(
  origWidth: number,
  origHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (!origWidth || !origHeight) return { width: maxWidth, height: maxHeight };
  const ratio = Math.min(maxWidth / origWidth, maxHeight / origHeight, 1);
  return {
    width: Math.max(24, Math.round(origWidth * ratio)),
    height: Math.max(16, Math.round(origHeight * ratio)),
  };
}

async function fetchImageForDocx(
  url?: string | null,
  maxWidth = 155,
  maxHeight = 52
): Promise<{ data: Uint8Array; type: "png" | "jpg" | "gif" | "bmp"; width: number; height: number } | null> {
  if (!url) return null;

  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    let docImgType: "png" | "jpg" | "gif" | "bmp" | null = null;
    if (contentType.includes("png") || url.toLowerCase().includes(".png")) docImgType = "png";
    else if (contentType.includes("jpeg") || contentType.includes("jpg") || /\.jpe?g(\?|$)/i.test(url)) docImgType = "jpg";
    else if (contentType.includes("gif") || url.toLowerCase().includes(".gif")) docImgType = "gif";
    else if (contentType.includes("bmp") || url.toLowerCase().includes(".bmp")) docImgType = "bmp";

    if (docImgType) {
      const dims = getImageDimensionsFromBytes(bytes, contentType);
      const fitted = fitDimensions(dims.width, dims.height, maxWidth, maxHeight);
      return { data: bytes, type: docImgType, ...fitted };
    }

    // In browser environments, transcode WEBP/SVG logos cleanly to PNG via offscreen canvas
    if (typeof document !== "undefined") {
      const blob = new Blob([bytes], { type: contentType || "image/png" });
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = (e) => reject(e);
          el.src = objUrl;
        });
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || maxWidth;
        canvas.height = img.naturalHeight || maxHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0);
        const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!pngBlob) return null;
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const fitted = fitDimensions(canvas.width, canvas.height, maxWidth, maxHeight);
        return { data: pngBytes, type: "png", ...fitted };
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
  } catch (err) {
    console.warn("Could not embed image in DOCX:", err);
  }
  return null;
}

/**
 * Builds an editable, formatted Microsoft Word (.docx) Document using Times New Roman,
 * justified body paragraphs, company logo header, and formal Mozambique signature table.
 */
export async function buildContractDocxDocument(options: ContractExportOptions): Promise<DocxDocument> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Footer,
    ImageRun,
    PageNumber,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import("docx");

  const inlineRunsToTextRuns = (runs: InlineRun[], sizeHalfPts = 24): DocxTextRun[] =>
    runs.map(
      (r) =>
        new TextRun({
          text: r.text,
          bold: Boolean(r.bold),
          italics: Boolean(r.italic),
          font: "Times New Roman",
          size: sizeHalfPts,
          color: "111827",
        })
    );

  const {
    title,
    markdown,
    company,
    counterpartyName,
    counterpartyNuit,
    city,
    documentDate,
    includeSignatureStamp = true,
  } = options;

  const companyName = company?.name?.trim() || "Entidade Contratante";
  const counterparty = counterpartyName?.trim() || "Segunda Outorgante";
  const blocks = parseContractMarkdown(markdown, title);

  const logoAsset = await fetchImageForDocx(company?.logo_url, 155, 50);
  const signatureAsset = includeSignatureStamp
    ? await fetchImageForDocx(company?.signature_url, 120, 44)
    : null;

  const children: Array<DocxParagraph | DocxTable> = [];

  // 1. Company Letterhead with Logo
  if (logoAsset) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 80 },
        children: [
          new ImageRun({
            data: logoAsset.data,
            type: logoAsset.type,
            transformation: {
              width: logoAsset.width,
              height: logoAsset.height,
            },
          }),
        ],
      })
    );
  }

  const companyDetailsLine = [
    company?.nuit ? `NUIT: ${company.nuit}` : null,
    company?.address || null,
    company?.phone ? `Tel: ${company.phone}` : null,
    company?.email || null,
  ]
    .filter(Boolean)
    .join("  |  ");

  children.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: companyName.toUpperCase(),
          bold: true,
          font: "Times New Roman",
          size: 22, // 11pt
          color: "0F172A",
        }),
      ],
    })
  );

  if (companyDetailsLine) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 180 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 8, color: "1E293B", space: 6 },
        },
        children: [
          new TextRun({
            text: companyDetailsLine,
            font: "Times New Roman",
            size: 18, // 9pt
            color: "475569",
          }),
        ],
      })
    );
  }

  // 2. Contract Body Blocks
  for (const block of blocks) {
    if (block.type === "title") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 220, after: 220 },
          keepNext: true,
          children: [
            new TextRun({
              text: block.text.toUpperCase(),
              bold: true,
              font: "Times New Roman",
              size: 28, // 14pt
              color: "0F172A",
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === "heading") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 220, after: 90 },
          keepNext: true,
          children: [
            new TextRun({
              text: block.text,
              bold: true,
              font: "Times New Roman",
              size: 24, // 12pt
              color: "0F172A",
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === "subheading") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 140, after: 70 },
          keepNext: true,
          children: [
            new TextRun({
              text: block.text,
              bold: true,
              font: "Times New Roman",
              size: 23,
              color: "1E293B",
            }),
          ],
        })
      );
      continue;
    }

    if (block.type === "paragraph") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { after: 130, line: 320 },
          children: inlineRunsToTextRuns(block.runs, 24),
        })
      );
      continue;
    }

    if (block.type === "bullet") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          indent: { left: 420, hanging: 220 },
          spacing: { after: 90, line: 312 },
          children: [
            new TextRun({
              text: "•  ",
              bold: true,
              font: "Times New Roman",
              size: 24,
              color: "111827",
            }),
            ...inlineRunsToTextRuns(block.runs, 24),
          ],
        })
      );
      continue;
    }

    if (block.type === "numbered") {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          indent: { left: 420, hanging: 260 },
          spacing: { after: 90, line: 312 },
          children: [
            new TextRun({
              text: `${block.label} `,
              bold: true,
              font: "Times New Roman",
              size: 24,
              color: "111827",
            }),
            ...inlineRunsToTextRuns(block.runs, 24),
          ],
        })
      );
      continue;
    }

    if (block.type === "hr") {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          },
          children: [],
        })
      );
      continue;
    }

    if (block.type === "signatures") {
      const cityLabel = city?.trim() || "Maputo";
      const dateLabel =
        documentDate?.trim() ||
        new Date().toLocaleDateString("pt-PT", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        });

      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { before: 280, after: 240, line: 320 },
          keepNext: true,
          children: [
            new TextRun({
              text: `E por estarem justos e contratados, as partes assinam o presente instrumento em dois exemplares de igual teor e forma, em ${cityLabel}, aos ${dateLabel}.`,
              font: "Times New Roman",
              size: 24,
              color: "111827",
            }),
          ],
        })
      );

      const noBorder = {
        top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      };

      const firstPartyChildren: DocxParagraph[] = [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: "PELA PRIMEIRA OUTORGANTE",
              bold: true,
              font: "Times New Roman",
              size: 20,
              color: "0F172A",
            }),
          ],
        }),
      ];

      if (signatureAsset) {
        firstPartyChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new ImageRun({
                data: signatureAsset.data,
                type: signatureAsset.type,
                transformation: {
                  width: signatureAsset.width,
                  height: signatureAsset.height,
                },
              }),
            ],
          })
        );
      } else {
        firstPartyChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 320, after: 60 },
            children: [],
          })
        );
      }

      firstPartyChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: "_______________________________________",
              font: "Times New Roman",
              size: 20,
              color: "334155",
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: companyName,
              bold: true,
              font: "Times New Roman",
              size: 21,
              color: "111827",
            }),
          ],
        })
      );

      if (company?.nuit) {
        firstPartyChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `NUIT: ${company.nuit}`,
                font: "Times New Roman",
                size: 18,
                color: "475569",
              }),
            ],
          })
        );
      }

      const secondPartyChildren: DocxParagraph[] = [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: "PELA SEGUNDA OUTORGANTE",
              bold: true,
              font: "Times New Roman",
              size: 20,
              color: "0F172A",
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 320, after: 60 },
          children: [],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: "_______________________________________",
              font: "Times New Roman",
              size: 20,
              color: "334155",
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: counterparty,
              bold: true,
              font: "Times New Roman",
              size: 21,
              color: "111827",
            }),
          ],
        }),
      ];

      if (counterpartyNuit) {
        secondPartyChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `NUIT / Doc.: ${counterpartyNuit}`,
                font: "Times New Roman",
                size: 18,
                color: "475569",
              }),
            ],
          })
        );
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            ...noBorder,
            insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
            insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
          },
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: noBorder,
                  children: firstPartyChildren,
                }),
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: noBorder,
                  children: secondPartyChildren,
                }),
              ],
            }),
          ],
        })
      );
    }
  }

  return new Document({
    creator: companyName,
    title: title || "Contrato",
    styles: {
      default: {
        document: {
          run: {
            font: "Times New Roman",
            size: 24,
            color: "111827",
          },
          paragraph: {
            alignment: AlignmentType.JUSTIFIED,
            spacing: { line: 320 },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134,    // ~2.0 cm
              bottom: 1134, // ~2.0 cm
              left: 1247,   // ~2.2 cm
              right: 1247,  // ~2.2 cm
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${companyName}   |   Página `,
                    font: "Times New Roman",
                    size: 18,
                    color: "64748B",
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: "Times New Roman",
                    size: 18,
                    color: "64748B",
                  }),
                  new TextRun({
                    text: " de ",
                    font: "Times New Roman",
                    size: 18,
                    color: "64748B",
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: "Times New Roman",
                    size: 18,
                    color: "64748B",
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
}

/**
 * Exports a contract to a downloadable Microsoft Word (.docx) file in the browser.
 */
export async function exportContractToDocx(options: ContractExportOptions): Promise<boolean> {
  const [{ Packer }, doc] = await Promise.all([
    import("docx"),
    buildContractDocxDocument(options),
  ]);
  const blob = await Packer.toBlob(doc);
  const safeBaseName = (options.filename || options.title || "contrato")
    .trim()
    .replace(/[^\w.\-() áéíóúÁÉÍÓÚàèìòùÀÈÌÒÙãõÃÕâêîôûÂÊÎÔÛçÇ]+/g, "_")
    .replace(/\s+/g, "_");
  const finalName = safeBaseName.toLowerCase().endsWith(".docx")
    ? safeBaseName
    : `${safeBaseName}.docx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

interface WordToken {
  text: string;
  fontStyle: "normal" | "bold" | "italic" | "bolditalic";
  widthMm: number;
  spaceAfterMm: number;
}

function tokenizeInlineRunsForPdf(pdf: jsPDF, runs: InlineRun[], fontSizePt: number): WordToken[] {
  const tokens: WordToken[] = [];
  pdf.setFontSize(fontSizePt);

  for (const run of runs) {
    const clean = normalizePdfLatinText(run.text);
    const fontStyle: WordToken["fontStyle"] =
      run.bold && run.italic
        ? "bolditalic"
        : run.bold
          ? "bold"
          : run.italic
            ? "italic"
            : "normal";
    pdf.setFont("times", fontStyle);
    const spaceWidth = pdf.getTextWidth(" ");

    const parts = clean.split(/(\s+)/);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part || /^\s+$/.test(part)) continue;
      const hasTrailingSpace = i + 1 < parts.length && /^\s+$/.test(parts[i + 1]);
      tokens.push({
        text: part,
        fontStyle,
        widthMm: pdf.getTextWidth(part),
        spaceAfterMm: hasTrailingSpace ? spaceWidth : 0,
      });
    }
  }

  // Trim trailing space on very last token of paragraph
  if (tokens.length > 0) {
    tokens[tokens.length - 1].spaceAfterMm = 0;
  }

  return tokens;
}

function wrapWordTokens(tokens: WordToken[], maxWidthMm: number): WordToken[][] {
  const lines: WordToken[][] = [];
  let currentLine: WordToken[] = [];
  let currentWidth = 0;

  for (const tok of tokens) {
    const needed = currentLine.length === 0 ? tok.widthMm : tok.widthMm;
    const prevSpace =
      currentLine.length > 0 ? currentLine[currentLine.length - 1].spaceAfterMm : 0;

    if (currentLine.length > 0 && currentWidth + prevSpace + needed > maxWidthMm) {
      lines.push(currentLine);
      currentLine = [tok];
      currentWidth = tok.widthMm;
    } else {
      currentLine.push(tok);
      currentWidth += prevSpace + needed;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines;
}

/**
 * Generates an instantaneous (<300ms), infinitely crisp native Vector A4 PDF for
 * multi-page Mozambican contracts using Times New Roman, justified paragraphs,
 * automatic company logo header, and formal two-party signatures.
 */
export async function buildContractVectorPdf(options: ContractExportOptions): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");

  const {
    title,
    markdown,
    company,
    counterpartyName,
    counterpartyNuit,
    city,
    documentDate,
    includeSignatureStamp = true,
  } = options;

  const pdf = new JsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 20;
  const contentW = pageW - marginX * 2; // 170 mm
  const footerLimitY = pageH - 22; // Leave room for footer line + Página X de Y
  const accentRgb = hexToRgb(company?.primary_color, [30, 41, 59]);
  const companyName = normalizePdfLatinText(company?.name?.trim() || "Entidade Contratante");
  const counterparty = normalizePdfLatinText(counterpartyName?.trim() || "Segunda Outorgante");
  const safeTitle = normalizePdfLatinText(title || "Contrato");

  const [logoImg, sigImg] = await Promise.all([
    loadCachedImageForPdf(company?.logo_url),
    includeSignatureStamp ? loadCachedImageForPdf(company?.signature_url) : Promise.resolve(null),
  ]);

  const drawFirstPageHeader = (): number => {
    const cursorY = 15;
    let textStartX = marginX;
    let headerBottomY = cursorY;

    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 44, 15);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, cursorY, dims.widthMm, dims.heightMm);
      textStartX = marginX + dims.widthMm + 5;
      headerBottomY = Math.max(headerBottomY, cursorY + dims.heightMm);
    }

    pdf.setFont("times", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    pdf.text(companyName.toUpperCase(), textStartX, cursorY + 4.5, {
      maxWidth: pageW - marginX - textStartX,
    });

    const line1Parts = [
      company?.nuit ? `NUIT: ${normalizePdfLatinText(company.nuit)}` : null,
      company?.address ? normalizePdfLatinText(company.address) : null,
    ].filter(Boolean);
    const line2Parts = [
      company?.phone ? `Tel: ${normalizePdfLatinText(company.phone)}` : null,
      company?.email ? normalizePdfLatinText(company.email) : null,
    ].filter(Boolean);

    let metaY = cursorY + 9;
    pdf.setFont("times", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);

    if (line1Parts.length > 0) {
      const wrapped1 = pdf.splitTextToSize(line1Parts.join(" · "), pageW - marginX - textStartX) as string[];
      pdf.text(wrapped1, textStartX, metaY);
      metaY += wrapped1.length * 3.8;
    }
    if (line2Parts.length > 0) {
      const wrapped2 = pdf.splitTextToSize(line2Parts.join(" · "), pageW - marginX - textStartX) as string[];
      pdf.text(wrapped2, textStartX, metaY);
      metaY += wrapped2.length * 3.8;
    }

    const sepY = Math.max(headerBottomY, metaY - 1) + 3;
    pdf.setDrawColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    pdf.setLineWidth(0.6);
    pdf.line(marginX, sepY, pageW - marginX, sepY);

    return sepY + 7;
  };

  const drawContinuationHeader = (): number => {
    const topY = 13;
    let labelX = marginX;
    if (logoImg) {
      const dims = fitMmDimensions(logoImg.pixelWidth, logoImg.pixelHeight, 22, 6.5);
      pdf.addImage(logoImg.dataUrl, logoImg.format, marginX, topY - 1, dims.widthMm, dims.heightMm);
      labelX = marginX + dims.widthMm + 3;
    }
    pdf.setFont("times", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(companyName.toUpperCase(), labelX, topY + 3.5);

    pdf.setFont("times", "normal");
    pdf.text(safeTitle, pageW - marginX, topY + 3.5, {
      align: "right",
      maxWidth: 95,
    });

    const ruleY = topY + 7;
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, ruleY, pageW - marginX, ruleY);
    return ruleY + 6;
  };

  let cursorY = drawFirstPageHeader();

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > footerLimitY) {
      pdf.addPage();
      cursorY = drawContinuationHeader();
    }
  };

  const renderWrappedJustifiedLines = (
    tokens: WordToken[],
    startX: number,
    maxW: number,
    fontSizePt: number,
    lineHeightMm: number,
    justifyLines = true
  ) => {
    const lines = wrapWordTokens(tokens, maxW);
    pdf.setFontSize(fontSizePt);
    pdf.setTextColor(17, 24, 39);

    for (let li = 0; li < lines.length; li++) {
      ensureSpace(lineHeightMm + 0.5);
      const lineTokens = lines[li];
      const isLastLine = li === lines.length - 1;

      // Measure natural line width including token gaps
      let wordsWidth = 0;
      let gapsCount = 0;
      for (let ti = 0; ti < lineTokens.length; ti++) {
        wordsWidth += lineTokens[ti].widthMm;
        if (ti < lineTokens.length - 1 && lineTokens[ti].spaceAfterMm > 0) {
          gapsCount++;
        }
      }

      const rawSpacesWidth = lineTokens
        .slice(0, -1)
        .reduce((acc, t) => acc + t.spaceAfterMm, 0);
      const naturalWidth = wordsWidth + rawSpacesWidth;

      let extraPerGap = 0;
      if (justifyLines && !isLastLine && gapsCount > 0 && naturalWidth < maxW && naturalWidth > maxW * 0.52) {
        extraPerGap = (maxW - naturalWidth) / gapsCount;
      }

      let x = startX;
      for (let ti = 0; ti < lineTokens.length; ti++) {
        const tok = lineTokens[ti];
        pdf.setFont("times", tok.fontStyle);
        pdf.text(tok.text, x, cursorY);
        x += tok.widthMm;
        if (ti < lineTokens.length - 1) {
          x += tok.spaceAfterMm + (tok.spaceAfterMm > 0 ? extraPerGap : 0);
        }
      }
      cursorY += lineHeightMm;
    }
  };

  const blocks = parseContractMarkdown(markdown, title);
  const bodyFontPt = 11;
  const bodyLineMm = 5.4;

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx];

    if (block.type === "title") {
      pdf.setFont("times", "bold");
      pdf.setFontSize(13.5);
      pdf.setTextColor(15, 23, 42);
      const titleLines = pdf.splitTextToSize(
        normalizePdfLatinText(block.text).toUpperCase(),
        contentW
      ) as string[];
      ensureSpace(titleLines.length * 6 + 6);
      pdf.text(titleLines, pageW / 2, cursorY + 1, { align: "center" });
      cursorY += titleLines.length * 6 + 5;
      continue;
    }

    if (block.type === "heading") {
      pdf.setFont("times", "bold");
      pdf.setFontSize(11.5);
      pdf.setTextColor(15, 23, 42);
      const hLines = pdf.splitTextToSize(normalizePdfLatinText(block.text), contentW) as string[];
      // Keep heading glued to start of following content block (~14mm lookahead)
      ensureSpace(hLines.length * 5.6 + 15);
      cursorY += 2.2;
      pdf.text(hLines, marginX, cursorY);
      cursorY += hLines.length * 5.5 + 2.2;
      continue;
    }

    if (block.type === "subheading") {
      pdf.setFont("times", "bold");
      pdf.setFontSize(11);
      pdf.setTextColor(30, 41, 59);
      const sLines = pdf.splitTextToSize(normalizePdfLatinText(block.text), contentW) as string[];
      ensureSpace(sLines.length * 5.2 + 12);
      cursorY += 1.5;
      pdf.text(sLines, marginX, cursorY);
      cursorY += sLines.length * 5.2 + 1.8;
      continue;
    }

    if (block.type === "paragraph") {
      const tokens = tokenizeInlineRunsForPdf(pdf, block.runs, bodyFontPt);
      renderWrappedJustifiedLines(tokens, marginX, contentW, bodyFontPt, bodyLineMm, true);
      cursorY += 2.6;
      continue;
    }

    if (block.type === "bullet") {
      const tokens = tokenizeInlineRunsForPdf(pdf, block.runs, bodyFontPt);
      ensureSpace(bodyLineMm + 2);
      pdf.setFont("times", "bold");
      pdf.setFontSize(bodyFontPt);
      pdf.setTextColor(17, 24, 39);
      pdf.text("-", marginX + 4.5, cursorY);
      renderWrappedJustifiedLines(tokens, marginX + 9, contentW - 9, bodyFontPt, bodyLineMm, true);
      cursorY += 1.8;
      continue;
    }

    if (block.type === "numbered") {
      const cleanLabel = normalizePdfLatinText(block.label);
      const tokens = tokenizeInlineRunsForPdf(pdf, block.runs, bodyFontPt);
      ensureSpace(bodyLineMm + 2);
      pdf.setFont("times", "bold");
      pdf.setFontSize(bodyFontPt);
      pdf.setTextColor(17, 24, 39);
      const labelW = Math.max(7.5, pdf.getTextWidth(`${cleanLabel}  `));
      pdf.text(cleanLabel, marginX + 3.5, cursorY);
      renderWrappedJustifiedLines(
        tokens,
        marginX + 3.5 + labelW,
        contentW - 3.5 - labelW,
        bodyFontPt,
        bodyLineMm,
        true
      );
      cursorY += 1.8;
      continue;
    }

    if (block.type === "hr") {
      ensureSpace(6);
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.3);
      pdf.line(marginX, cursorY + 2, pageW - marginX, cursorY + 2);
      cursorY += 5;
      continue;
    }

    if (block.type === "signatures") {
      const cityLabel = normalizePdfLatinText(city?.trim() || "Maputo");
      const dateLabel = normalizePdfLatinText(
        documentDate?.trim() ||
          new Date().toLocaleDateString("pt-PT", {
            day: "2-digit",
            month: "long",
            year: "numeric",
          })
      );

      // Keep closing sentence + signature block intact together on same page
      ensureSpace(58);
      cursorY += 4;

      const closingText = `E por estarem de pleno acordo e devidamente esclarecidos, as partes assinam o presente contrato em dois exemplares de igual teor e valor jurídico, em ${cityLabel}, aos ${dateLabel}.`;
      const closingTokens = tokenizeInlineRunsForPdf(pdf, [{ text: closingText }], bodyFontPt);
      renderWrappedJustifiedLines(closingTokens, marginX, contentW, bodyFontPt, bodyLineMm, true);
      cursorY += 8;

      const colW = (contentW - 16) / 2;
      const leftCenter = marginX + colW / 2;
      const rightCenter = marginX + colW + 16 + colW / 2;
      const sigTopY = cursorY;

      pdf.setFont("times", "bold");
      pdf.setFontSize(9.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text("PELA PRIMEIRA OUTORGANTE", leftCenter, sigTopY, { align: "center" });
      pdf.text("PELA SEGUNDA OUTORGANTE", rightCenter, sigTopY, { align: "center" });

      if (sigImg) {
        const sDims = fitMmDimensions(sigImg.pixelWidth, sigImg.pixelHeight, 36, 13);
        pdf.addImage(
          sigImg.dataUrl,
          sigImg.format,
          leftCenter - sDims.widthMm / 2,
          sigTopY + 3,
          sDims.widthMm,
          sDims.heightMm
        );
      }

      const lineY = sigTopY + 18;
      pdf.setDrawColor(51, 65, 85);
      pdf.setLineWidth(0.35);
      pdf.line(marginX + 6, lineY, marginX + colW - 6, lineY);
      pdf.line(marginX + colW + 22, lineY, pageW - marginX - 6, lineY);

      pdf.setFont("times", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(companyName, leftCenter, lineY + 4.5, { align: "center", maxWidth: colW - 6 });
      pdf.text(counterparty, rightCenter, lineY + 4.5, { align: "center", maxWidth: colW - 6 });

      pdf.setFont("times", "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(71, 85, 105);
      if (company?.nuit) {
        pdf.text(`NUIT: ${normalizePdfLatinText(company.nuit)}`, leftCenter, lineY + 9, {
          align: "center",
        });
      }
      if (counterpartyNuit) {
        pdf.text(`NUIT / Doc.: ${normalizePdfLatinText(counterpartyNuit)}`, rightCenter, lineY + 9, {
          align: "center",
        });
      }

      cursorY = lineY + 14;
    }
  }

  // Stamp footer "Página X de Y" cleanly on every page
  const totalPages = pdf.getNumberOfPages();
  const leftFooter = `${companyName}${company?.nuit ? ` · NUIT ${normalizePdfLatinText(company.nuit)}` : ""}`;
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.25);
    pdf.line(marginX, pageH - 16, pageW - marginX, pageH - 16);
    pdf.setFont("times", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(leftFooter, marginX, pageH - 11);
    pdf.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 11, { align: "right" });
  }

  return pdf;
}

export async function exportContractToVectorPdf(options: ContractExportOptions): Promise<boolean> {
  const pdf = await buildContractVectorPdf(options);
  const rawName = (options.filename || options.title || "contrato").trim();
  const cleanName = rawName.toLowerCase().endsWith(".pdf") ? rawName : `${rawName}.pdf`;
  pdf.save(cleanName);
  return true;
}

export async function generateContractPdfBase64(
  options: ContractExportOptions
): Promise<{ base64: string; sizeBytes: number }> {
  const pdf = await buildContractVectorPdf(options);
  const dataUri = pdf.output("datauristring");
  const base64 = dataUri.split(",")[1] || "";
  const sizeBytes = Math.ceil((base64.length * 3) / 4);
  return { base64, sizeBytes };
}

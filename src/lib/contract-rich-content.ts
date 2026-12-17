import type {
  Company,
  ContractStructuredData,
  ContractStylingConfig,
} from "../types";

export const DEFAULT_CONTRACT_ZOOM = 0.61;
export const MIN_CONTRACT_ZOOM = 0.4;
export const MAX_CONTRACT_ZOOM = 1.3;

export const DEFAULT_CONTRACT_STYLING: ContractStylingConfig = {
  fontFamily: '"Times New Roman", Times, Georgia, serif',
  fontSizePt: 12,
  lineHeight: 1.55,
  marginCm: 2.5,
  accentColor: "#02664D",
  textColor: "#111827",
  bgColor: "#ffffff",
  showHeader: true,
  showFooter: true,
  showPageNumbers: true,
  customHeaderText: "",
  customFooterText: "",
};

export const CONTRACT_FONT_OPTIONS = [
  { label: "Times New Roman (Padrão)", value: '"Times New Roman", Times, Georgia, serif' },
  { label: "Georgia (Clássica)", value: 'Georgia, "Times New Roman", serif' },
  { label: "Garamond (Jurídica)", value: 'Garamond, "Times New Roman", serif' },
  { label: "Arial (Moderna)", value: 'Arial, Helvetica, sans-serif' },
  { label: "Calibri (Empresarial)", value: 'Calibri, "Segoe UI", Arial, sans-serif' },
];

export const DEFAULT_CONTRACT_STRUCTURED_DATA: ContractStructuredData = {
  firstPartyRepresentative: "",
  firstPartyRepresentativeRole: "Representante Legal",
  additionalParties: [],
  city: "Maputo",
  documentDate: "",
  objectSummary: "",
  deliverables: [],
  totalValue: "",
  currency: "MT",
  paymentFrequency: "Mensal",
  paymentTerms: "Pagamento contra emissão de Factura/Recibo no prazo de 15 dias.",
  taxNotes: "IVA (16%) ou retenção na fonte aplicável nos termos da legislação fiscal da AT.",
  startDate: "",
  endDate: "",
  durationText: "12 (doze) meses",
  renewalTerms: "Renovável por acordo escrito entre as partes.",
  noticePeriodDays: "30",
  firstPartyObligations: "",
  secondPartyObligations: "",
  confidentialityNotes: "Sigilo absoluto sobre dados comerciais, técnicos e financeiros.",
  penaltyNotes: "",
  jurisdictionCity: "Cidade de Maputo",
  extraClausesNotes: "",
  includeSignatureStamp: true,
  witnesses: [],
};

export interface ExtractedClause {
  id: string;
  index: number;
  level: 1 | 2 | 3;
  text: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function inlineMarkdownToHtml(input: string): string {
  const escaped = escapeHtml(input);
  return escaped
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<u>$1</u>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
}

/**
 * Converts legacy or AI-generated contract Markdown into clean Tiptap-compatible HTML,
 * preserving titles, clauses, justified paragraphs, bold/italic/underline, lists and rules.
 */
export function markdownToContractHtml(markdown: string, fallbackTitle?: string): string {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let paragraphLines: string[] = [];
  let openList: "ul" | "ol" | null = null;
  let hasTitle = false;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join(" ").replace(/\s+/g, " ").trim();
    paragraphLines = [];
    if (joined) {
      out.push(`<p style="text-align: justify">${inlineMarkdownToHtml(joined)}</p>`);
    }
  };

  const closeList = () => {
    if (openList) {
      out.push(`</${openList}>`);
      openList = null;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushParagraph();
      closeList();
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushParagraph();
      closeList();
      out.push("<hr>");
      continue;
    }

    if (trimmed.startsWith("# ") && !trimmed.startsWith("## ")) {
      flushParagraph();
      closeList();
      hasTitle = true;
      out.push(`<h1 style="text-align: center">${inlineMarkdownToHtml(trimmed.slice(2).trim())}</h1>`);
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushParagraph();
      closeList();
      out.push(`<h2 style="text-align: left">${inlineMarkdownToHtml(trimmed.slice(3).trim())}</h2>`);
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushParagraph();
      closeList();
      out.push(`<h3 style="text-align: left">${inlineMarkdownToHtml(trimmed.slice(4).trim())}</h3>`);
      continue;
    }

    if (/^[-•*]\s+/.test(trimmed)) {
      flushParagraph();
      if (openList !== "ul") {
        closeList();
        openList = "ul";
        out.push("<ul>");
      }
      const content = trimmed.replace(/^[-•*]\s+/, "");
      out.push(`<li><p style="text-align: justify">${inlineMarkdownToHtml(content)}</p></li>`);
      continue;
    }

    const numMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (numMatch) {
      flushParagraph();
      if (openList !== "ol") {
        closeList();
        openList = "ol";
        out.push("<ol>");
      }
      out.push(`<li><p style="text-align: justify">${inlineMarkdownToHtml(numMatch[1])}</p></li>`);
      continue;
    }

    closeList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  closeList();

  if (!hasTitle && fallbackTitle?.trim()) {
    out.unshift(`<h1 style="text-align: center">${escapeHtml(fallbackTitle.trim().toUpperCase())}</h1>`);
  }

  return out.join("") || `<h1 style="text-align: center">${escapeHtml((fallbackTitle || "CONTRATO").toUpperCase())}</h1><p style="text-align: justify"></p>`;
}

function inlineHtmlToMarkdown(htmlFragment: string): string {
  return unescapeHtml(
    htmlFragment
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
      .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*")
      .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, "$1")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .trim();
}

/**
 * Converts Tiptap HTML back into clean structured Markdown so `content_markdown`,
 * AI editing, PDF vector export, and Word (.docx) export stay 100% in sync.
 */
export function contractHtmlToMarkdown(html: string): string {
  const source = String(html || "").trim();
  if (!source) return "";

  // Process top-level blocks in order
  const tokens: string[] = [];
  const blockRegex =
    /<(h1|h2|h3|p|ul|ol|hr|table)\b[^>]*>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(source)) !== null) {
    const full = match[0];
    if (/^<hr/i.test(full)) {
      tokens.push("---");
      continue;
    }

    const tag = (match[1] || "").toLowerCase();
    const inner = match[2] || "";

    if (tag === "h1") {
      const text = inlineHtmlToMarkdown(inner);
      if (text) tokens.push(`# ${text}`);
    } else if (tag === "h2") {
      const text = inlineHtmlToMarkdown(inner);
      if (text) tokens.push(`## ${text}`);
    } else if (tag === "h3") {
      const text = inlineHtmlToMarkdown(inner);
      if (text) tokens.push(`### ${text}`);
    } else if (tag === "p") {
      const text = inlineHtmlToMarkdown(inner);
      if (text) tokens.push(text);
    } else if (tag === "ul") {
      const liMatches = Array.from(inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi));
      const lines = liMatches
        .map((m) => inlineHtmlToMarkdown(m[1]))
        .filter(Boolean)
        .map((t) => `- ${t}`);
      if (lines.length > 0) tokens.push(lines.join("\n"));
    } else if (tag === "ol") {
      const liMatches = Array.from(inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi));
      const lines = liMatches
        .map((m) => inlineHtmlToMarkdown(m[1]))
        .filter(Boolean)
        .map((t, idx) => `${idx + 1}. ${t}`);
      if (lines.length > 0) tokens.push(lines.join("\n"));
    } else if (tag === "table") {
      const rowMatches = Array.from(inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
      const rowLines: string[] = [];
      for (const r of rowMatches) {
        const cellMatches = Array.from(r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi));
        const cells = cellMatches.map((c) => inlineHtmlToMarkdown(c[1])).filter((c) => c.length > 0);
        if (cells.length > 0) {
          rowLines.push(`- ${cells.join(" | ")}`);
        }
      }
      if (rowLines.length > 0) tokens.push(rowLines.join("\n"));
    }
  }

  if (tokens.length === 0) {
    return inlineHtmlToMarkdown(source);
  }

  return tokens.join("\n\n");
}

/**
 * Extracts heading/clause structure from HTML for the left Section Navigator.
 */
export function extractClausesFromHtml(html: string): ExtractedClause[] {
  const clauses: ExtractedClause[] = [];
  const headingRegex = /<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = headingRegex.exec(String(html || ""))) !== null) {
    const tag = match[1].toLowerCase();
    const text = inlineHtmlToMarkdown(match[2]).replace(/\*\*/g, "").trim();
    if (!text) continue;
    const level = tag === "h1" ? 1 : tag === "h2" ? 2 : 3;
    clauses.push({
      id: `clause-${idx}`,
      index: idx,
      level,
      text,
    });
    idx += 1;
  }

  return clauses;
}

/**
 * Detects the highest existing clause number (`CLÁUSULA N.ª` / `N.`) and returns the next number.
 */
export function getNextClauseNumber(htmlOrMarkdown: string): number {
  const plain = inlineHtmlToMarkdown(htmlOrMarkdown);
  const matches = Array.from(plain.matchAll(/CL[ÁA]USULA\s+(\d+)/gi));
  let maxNum = 0;
  for (const m of matches) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxNum) {
      maxNum = n;
    }
  }
  return maxNum + 1;
}

/**
 * Computes word and character counts cleanly from HTML or Markdown.
 */
export function countWordsAndChars(htmlOrMarkdown: string): { words: number; chars: number } {
  const plain = unescapeHtml(String(htmlOrMarkdown || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return { words: 0, chars: 0 };
  return {
    words: plain.split(" ").filter(Boolean).length,
    chars: plain.length,
  };
}

/**
 * Generates a full formal Mozambican contract HTML draft from the 8 structured sections.
 */
export function buildStructuredContractMarkdown(params: {
  title: string;
  company: Partial<Company> | null;
  counterpartyName: string;
  counterpartyNuit: string;
  counterpartyAddress: string;
  data: ContractStructuredData;
}): string {
  const { title, company, counterpartyName, counterpartyNuit, counterpartyAddress, data } = params;
  const emp = company?.name?.trim() || "[Nome da Empresa]";
  const nuit1 = company?.nuit?.trim() || "[NUIT da Empresa]";
  const addr1 = company?.address?.trim() || "[Endereço da Empresa em Moçambique]";
  const rep1 = data.firstPartyRepresentative?.trim()
    ? `, neste acto representada por **${data.firstPartyRepresentative.trim()}** (${data.firstPartyRepresentativeRole?.trim() || "Representante Legal"})`
    : ", neste acto devidamente representada pelo seu representante legal com poderes para o efeito";

  const second = counterpartyName?.trim() || "[Nome Completo / Denominação da Segunda Outorgante]";
  const nuit2 = counterpartyNuit?.trim() || "[NUIT / BI]";
  const addr2 = counterpartyAddress?.trim() ? `, com endereço em ${counterpartyAddress.trim()}` : "";

  const extraPartiesLines = (data.additionalParties || [])
    .filter((p) => p.name.trim())
    .map((p, idx) => {
      const ordinal = idx === 0 ? "TERCEIRA" : `${idx + 3}.ª`;
      const rep = p.representativeName?.trim()
        ? `, representada por **${p.representativeName.trim()}** (${p.representativeRole?.trim() || "Representante"})`
        : "";
      return `**${ordinal} OUTORGANTE (${p.role || "PARTE"}):** **${p.name.trim()}**, portadora do NUIT / Documento n.º **${p.nuit?.trim() || "—"}**${p.address?.trim() ? `, com endereço em ${p.address.trim()}` : ""}${rep}.`;
    });

  const sections: string[] = [
    `# ${(title || "CONTRATO DE PRESTAÇÃO DE SERVIÇOS").toUpperCase()}`,
    `## I. IDENTIFICAÇÃO DAS PARTES OUTORGANTES`,
    `Pelo presente instrumento particular e na melhor forma de direito, as partes abaixo identificadas celebram o presente **${title || "Contrato"}**, regido pela legislação vigente na República de Moçambique:`,
    `**PRIMEIRA OUTORGANTE (CONTRATANTE):** **${emp}**, pessoa colectiva devidamente constituída ao abrigo das leis da República de Moçambique, titular do NUIT **${nuit1}**, com sede em ${addr1}${rep1}.`,
    `**SEGUNDA OUTORGANTE (CONTRATADA):** **${second}**, portadora do NUIT / Documento n.º **${nuit2}**${addr2}, doravante designada simplesmente por Segunda Outorgante.`,
    ...extraPartiesLines,
    `As partes ajustam entre si as cláusulas e condições seguintes, que reciprocamente aceitam e se obrigam a cumprir fielmente:`,
  ];

  let clauseNum = 1;

  // Cláusula 1 — Objecto
  sections.push(`## CLÁUSULA ${clauseNum}.ª — OBJECTO DO CONTRATO`);
  clauseNum += 1;
  sections.push(
    data.objectSummary?.trim()
      ? `1. ${data.objectSummary.trim()}`
      : `1. O presente contrato tem por objecto a prestação de serviços ou fornecimento acordado pela Segunda Outorgante a favor da Primeira Outorgante, conforme escopo técnico, prazos e especificações estabelecidos entre as partes.`,
  );
  if (data.deliverables && data.deliverables.filter((d) => d.trim()).length > 0) {
    sections.push(`2. Constituem entregáveis e especificações principais do presente contrato:`);
    for (const del of data.deliverables.filter((d) => d.trim())) {
      sections.push(`- ${del.trim()}`);
    }
  }

  // Cláusula 2 — Duração e Vigência
  sections.push(`## CLÁUSULA ${clauseNum}.ª — PRAZOS E VIGÊNCIA`);
  clauseNum += 1;
  const startStr = data.startDate?.trim()
    ? ` com início em **${data.startDate.trim()}**`
    : " na data da sua assinatura";
  const endStr = data.endDate?.trim() ? ` e termo previsto em **${data.endDate.trim()}**` : "";
  sections.push(
    `1. O presente contrato entra em vigor${startStr}${endStr}, vigorando pelo prazo de **${data.durationText?.trim() || "12 (doze) meses"}**.`,
  );
  if (data.renewalTerms?.trim()) {
    sections.push(`2. ${data.renewalTerms.trim()}`);
  }
  if (data.noticePeriodDays?.trim()) {
    sections.push(
      `3. Qualquer das partes poderá denunciar o presente contrato mediante comunicação escrita com antecedência mínima de **${data.noticePeriodDays.trim()} dias**.`,
    );
  }

  // Cláusula 3 — Valores e Pagamentos
  sections.push(`## CLÁUSULA ${clauseNum}.ª — VALORES E CONDIÇÕES DE PAGAMENTO`);
  clauseNum += 1;
  const valStr = data.totalValue?.trim()
    ? `o valor de **${data.totalValue.trim()} ${data.currency || "MT"}** (${data.paymentFrequency || "Mensal"})`
    : `o valor acordado em **Meticais (MT)**`;
  sections.push(
    `1. Pela execução integral do objecto deste contrato, a Primeira Outorgante pagará à Segunda Outorgante ${valStr}.`,
  );
  if (data.paymentTerms?.trim()) {
    sections.push(`2. ${data.paymentTerms.trim()}`);
  }
  if (data.taxNotes?.trim()) {
    sections.push(`3. ${data.taxNotes.trim()}`);
  }

  // Cláusula 4 — Obrigações das Partes
  if (data.firstPartyObligations?.trim() || data.secondPartyObligations?.trim()) {
    sections.push(`## CLÁUSULA ${clauseNum}.ª — OBRIGAÇÕES DAS PARTES`);
    clauseNum += 1;
    if (data.firstPartyObligations?.trim()) {
      sections.push(`1. **Obrigações da Primeira Outorgante:** ${data.firstPartyObligations.trim()}`);
    }
    if (data.secondPartyObligations?.trim()) {
      sections.push(`2. **Obrigações da Segunda Outorgante:** ${data.secondPartyObligations.trim()}`);
    }
  }

  // Cláusula 5 — Confidencialidade e Penalidades
  if (data.confidentialityNotes?.trim() || data.penaltyNotes?.trim()) {
    sections.push(`## CLÁUSULA ${clauseNum}.ª — CONFIDENCIALIDADE E INCUMPRIMENTO`);
    clauseNum += 1;
    if (data.confidentialityNotes?.trim()) {
      sections.push(`1. ${data.confidentialityNotes.trim()}`);
    }
    if (data.penaltyNotes?.trim()) {
      sections.push(`2. ${data.penaltyNotes.trim()}`);
    }
  }

  // Cláusula adicional livre
  if (data.extraClausesNotes?.trim()) {
    sections.push(`## CLÁUSULA ${clauseNum}.ª — DISPOSIÇÕES ADICIONAIS`);
    clauseNum += 1;
    sections.push(data.extraClausesNotes.trim());
  }

  // Cláusula final — Lei Aplicável e Foro
  sections.push(`## CLÁUSULA ${clauseNum}.ª — LEI APLICÁVEL E FORO COMPETENTE`);
  sections.push(
    `O presente contrato é regido pelas leis da República de Moçambique. Para resolução de quaisquer litígios emergentes da interpretação ou execução deste instrumento, as partes privilegiam a via negocial amigável e, na falta de acordo, elegem o Tribunal Judicial da **${data.jurisdictionCity?.trim() || "Cidade de Maputo"}** como foro competente.`,
  );

  return sections.join("\n\n");
}

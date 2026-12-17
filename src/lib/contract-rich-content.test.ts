import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CONTRACT_STYLING,
  DEFAULT_CONTRACT_ZOOM,
  buildStructuredContractMarkdown,
  contractHtmlToMarkdown,
  countWordsAndChars,
  extractClausesFromHtml,
  getNextClauseNumber,
  markdownToContractHtml,
} from "./contract-rich-content.ts";

test("defaults enforce 61% zoom, Times New Roman 12pt and 2.5cm margins", () => {
  assert.equal(DEFAULT_CONTRACT_ZOOM, 0.61);
  assert.match(DEFAULT_CONTRACT_STYLING.fontFamily, /Times New Roman/);
  assert.equal(DEFAULT_CONTRACT_STYLING.fontSizePt, 12);
  assert.equal(DEFAULT_CONTRACT_STYLING.marginCm, 2.5);
});

test("legacy Markdown contracts convert cleanly to justified Tiptap HTML and back to Markdown", () => {
  const legacyMd = `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS

## CLÁUSULA 1.ª — OBJECTO

1. O presente contrato regula a **prestação de serviços** em Moçambique.
2. Os trabalhos incluem *consultoria* técnica.

- Entregável A
- Entregável B

## CLÁUSULA 2.ª — VIGÊNCIA

O prazo é de **12 meses**.`;

  const html = markdownToContractHtml(legacyMd);
  assert.match(html, /<h1[^>]*>CONTRATO DE PRESTAÇÃO DE SERVIÇOS<\/h1>/);
  assert.match(html, /<h2[^>]*>CLÁUSULA 1\.ª — OBJECTO<\/h2>/);
  assert.match(html, /text-align:\s*justify/);
  assert.match(html, /<strong>prestação de serviços<\/strong>/);
  assert.match(html, /<em>consultoria<\/em>/);
  assert.match(html, /<ol>/);
  assert.match(html, /<ul>/);

  const roundtrip = contractHtmlToMarkdown(html);
  assert.match(roundtrip, /# CONTRATO DE PRESTAÇÃO DE SERVIÇOS/);
  assert.match(roundtrip, /## CLÁUSULA 1\.ª — OBJECTO/);
  assert.match(roundtrip, /\*\*prestação de serviços\*\*/);
  assert.match(roundtrip, /- Entregável A/);
  assert.match(roundtrip, /1\. O presente contrato/);
});

test("extractClausesFromHtml and getNextClauseNumber track clause numbering accurately", () => {
  const html = `<h1>CONTRATO</h1><h2>CLÁUSULA 1.ª — OBJECTO</h2><p>Texto</p><h2>CLÁUSULA 5.ª — FORO</h2><p>Maputo</p>`;
  const clauses = extractClausesFromHtml(html);
  assert.equal(clauses.length, 3);
  assert.equal(clauses[0].level, 1);
  assert.equal(clauses[1].text, "CLÁUSULA 1.ª — OBJECTO");
  assert.equal(getNextClauseNumber(html), 6);
});

test("buildStructuredContractMarkdown incorporates all 8 structured sections and multiple parties", () => {
  const md = buildStructuredContractMarkdown({
    title: "Contrato de Consultoria TI",
    company: { name: "LG TecServ", nuit: "402254874", address: "Maputo" },
    counterpartyName: "Cliente Exemplo Lda",
    counterpartyNuit: "400999888",
    counterpartyAddress: "Av. Julius Nyerere",
    data: {
      firstPartyRepresentative: "Inácio Sitoe",
      firstPartyRepresentativeRole: "Director Geral",
      additionalParties: [
        {
          id: "p3",
          role: "Fiador",
          name: "Carlos M.",
          nuit: "110220330",
          email: "",
          phone: "",
          address: "Matola",
          representativeName: "",
          representativeRole: "",
        },
      ],
      objectSummary: "Desenvolvimento de plataforma web empresarial.",
      deliverables: ["Portal Web", "Aplicação Mobile"],
      totalValue: "120.000,00",
      currency: "MT",
      paymentFrequency: "Por Fases / Marcos",
      paymentTerms: "50% na assinatura e 50% na entrega.",
      durationText: "6 meses",
      noticePeriodDays: "15",
      firstPartyObligations: "Fornecer acessos e conteúdos.",
      secondPartyObligations: "Entregar dentro do prazo acordado.",
      confidentialityNotes: "Sigilo por 5 anos.",
      jurisdictionCity: "Cidade de Maputo",
    },
  });

  assert.match(md, /Inácio Sitoe/);
  assert.match(md, /TERCEIRA OUTORGANTE \(Fiador\)/);
  assert.match(md, /Portal Web/);
  assert.match(md, /120\.000,00 MT/);
  assert.match(md, /15 dias/);
  assert.match(md, /Sigilo por 5 anos/);

  const stats = countWordsAndChars(markdownToContractHtml(md));
  assert.ok(stats.words > 100);
  assert.ok(stats.chars > 600);
});

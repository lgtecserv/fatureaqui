import React, { useMemo } from "react";
import type { Company } from "@/types";
import {
  parseContractMarkdown,
  paginateContractBlocks,
  type InlineRun,
  type ContractBlock,
} from "@/lib/contract-export";

interface ContractDocumentPreviewProps {
  idPrefix?: string;
  company: Partial<Company> | null;
  title: string;
  markdown: string;
  counterpartyName?: string;
  counterpartyNuit?: string;
  counterpartyAddress?: string;
  city?: string;
  documentDate?: string;
  includeSignatureStamp?: boolean;
  isExportMode?: boolean;
  scale?: number;
}

function renderInlineRuns(runs: InlineRun[]): React.ReactNode {
  return runs.map((run, idx) => {
    if (run.bold && run.italic) {
      return (
        <strong key={idx}>
          <em>{run.text}</em>
        </strong>
      );
    }
    if (run.bold) {
      return <strong key={idx}>{run.text}</strong>;
    }
    if (run.italic) {
      return <em key={idx}>{run.text}</em>;
    }
    return <React.Fragment key={idx}>{run.text}</React.Fragment>;
  });
}

export function ContractDocumentPreview({
  idPrefix = "contract-preview",
  company,
  title,
  markdown,
  counterpartyName,
  counterpartyNuit,
  city,
  documentDate,
  includeSignatureStamp = true,
  isExportMode = false,
  scale = 1,
}: ContractDocumentPreviewProps) {
  const pages = useMemo(() => {
    const blocks = parseContractMarkdown(markdown, title);
    return paginateContractBlocks(blocks);
  }, [markdown, title]);

  const companyName = company?.name?.trim() || "Empresa Contratante";
  const counterparty = counterpartyName?.trim() || "Segunda Outorgante";
  const accentColor = company?.primary_color || "#1e293b";
  const resolvedCity = city?.trim() || "Maputo";
  const resolvedDate =
    documentDate?.trim() ||
    new Date().toLocaleDateString("pt-PT", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const renderBlock = (block: ContractBlock, index: number) => {
    switch (block.type) {
      case "title":
        return (
          <h1
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "17px",
              fontWeight: 700,
              textAlign: "center",
              textTransform: "uppercase",
              letterSpacing: "0.03em",
              color: "#0f172a",
              marginTop: "6px",
              marginBottom: "18px",
              lineHeight: 1.35,
            }}
          >
            {block.text}
          </h1>
        );

      case "heading":
        return (
          <h2
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "14.5px",
              fontWeight: 700,
              textAlign: "left",
              color: "#0f172a",
              marginTop: "14px",
              marginBottom: "6px",
              lineHeight: 1.4,
            }}
          >
            {block.text}
          </h2>
        );

      case "subheading":
        return (
          <h3
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "14px",
              fontWeight: 700,
              textAlign: "left",
              color: "#1e293b",
              marginTop: "10px",
              marginBottom: "4px",
              lineHeight: 1.4,
            }}
          >
            {block.text}
          </h3>
        );

      case "paragraph":
        return (
          <p
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "14.5px",
              textAlign: "justify",
              textJustify: "inter-word",
              color: "#111827",
              marginTop: 0,
              marginBottom: "10px",
              lineHeight: 1.55,
            }}
          >
            {renderInlineRuns(block.runs)}
          </p>
        );

      case "bullet":
        return (
          <div
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "14.5px",
              textAlign: "justify",
              textJustify: "inter-word",
              color: "#111827",
              display: "flex",
              alignItems: "flex-start",
              gap: "8px",
              paddingLeft: "18px",
              marginBottom: "7px",
              lineHeight: 1.52,
            }}
          >
            <span style={{ fontWeight: 700, flexShrink: 0 }}>&bull;</span>
            <span style={{ flex: 1 }}>{renderInlineRuns(block.runs)}</span>
          </div>
        );

      case "numbered":
        return (
          <div
            key={index}
            style={{
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              fontSize: "14.5px",
              textAlign: "justify",
              textJustify: "inter-word",
              color: "#111827",
              display: "flex",
              alignItems: "flex-start",
              gap: "8px",
              paddingLeft: "14px",
              marginBottom: "7px",
              lineHeight: 1.52,
            }}
          >
            <span style={{ fontWeight: 700, flexShrink: 0, minWidth: "20px" }}>
              {block.label}
            </span>
            <span style={{ flex: 1 }}>{renderInlineRuns(block.runs)}</span>
          </div>
        );

      case "hr":
        return (
          <hr
            key={index}
            style={{
              border: "none",
              borderTop: "1px solid #cbd5e1",
              margin: "12px 0",
            }}
          />
        );

      case "signatures":
        return (
          <div key={index} style={{ marginTop: "18px" }}>
            <p
              style={{
                fontFamily: '"Times New Roman", Times, Georgia, serif',
                fontSize: "14.5px",
                textAlign: "justify",
                textJustify: "inter-word",
                color: "#111827",
                marginBottom: "22px",
                lineHeight: 1.55,
              }}
            >
              E por estarem de pleno acordo e devidamente esclarecidos, as partes
              assinam o presente contrato em dois exemplares de igual teor e valor
              jurídico, em {resolvedCity}, aos {resolvedDate}.
            </p>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "36px",
                alignItems: "end",
                marginTop: "12px",
              }}
            >
              <div style={{ textAlign: "center" }}>
                <div
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    color: "#0f172a",
                    marginBottom: "10px",
                  }}
                >
                  Pela Primeira Outorgante
                </div>
                <div
                  style={{
                    height: "52px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {includeSignatureStamp && company?.signature_url ? (
                    <img
                      src={company.signature_url}
                      alt="Assinatura e Carimbo"
                      crossOrigin="anonymous"
                      style={{
                        maxHeight: "48px",
                        maxWidth: "150px",
                        objectFit: "contain",
                      }}
                    />
                  ) : null}
                </div>
                <div
                  style={{
                    borderTop: "1px solid #334155",
                    paddingTop: "6px",
                    fontSize: "13px",
                    fontWeight: 700,
                    color: "#0f172a",
                  }}
                >
                  {companyName}
                </div>
                {company?.nuit && (
                  <div style={{ fontSize: "11.5px", color: "#475569", marginTop: "2px" }}>
                    NUIT: {company.nuit}
                  </div>
                )}
              </div>

              <div style={{ textAlign: "center" }}>
                <div
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    color: "#0f172a",
                    marginBottom: "10px",
                  }}
                >
                  Pela Segunda Outorgante
                </div>
                <div style={{ height: "52px" }} />
                <div
                  style={{
                    borderTop: "1px solid #334155",
                    paddingTop: "6px",
                    fontSize: "13px",
                    fontWeight: 700,
                    color: "#0f172a",
                  }}
                >
                  {counterparty}
                </div>
                {counterpartyNuit && (
                  <div style={{ fontSize: "11.5px", color: "#475569", marginTop: "2px" }}>
                    NUIT / Doc.: {counterpartyNuit}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div
      id={idPrefix}
      className={isExportMode ? "" : "flex flex-col items-center gap-6"}
      style={
        !isExportMode && scale !== 1
          ? {
              transform: `scale(${scale})`,
              transformOrigin: "top center",
              width: "794px",
              marginBottom: `${Math.round((scale - 1) * pages.length * 1123)}px`,
            }
          : undefined
      }
    >
      {pages.map((page, idx) => {
        const isFirst = idx === 0;
        const pageId = `${idPrefix}-page-${page.pageNumber}`;
        return (
          <div
            key={pageId}
            id={pageId}
            className={`pdf-page relative bg-white text-[#111827] ${
              isExportMode ? "" : "shadow-lg border border-border/40"
            }`}
            style={{
              width: "794px",
              minHeight: "1123px",
              height: "1123px",
              padding: isFirst ? "54px 76px 68px 76px" : "48px 76px 68px 76px",
              boxSizing: "border-box",
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              position: "relative",
              backgroundColor: "#ffffff",
              overflow: "hidden",
            }}
          >
            {/* Header */}
            {isFirst ? (
              <header
                style={{
                  borderBottom: `2px solid ${accentColor}`,
                  paddingBottom: "12px",
                  marginBottom: "18px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "16px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0 }}>
                  {company?.logo_url ? (
                    <img
                      src={company.logo_url}
                      alt={companyName}
                      crossOrigin="anonymous"
                      style={{
                        maxHeight: "58px",
                        maxWidth: "170px",
                        objectFit: "contain",
                        flexShrink: 0,
                      }}
                    />
                  ) : null}
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontFamily: '"Times New Roman", Times, Georgia, serif',
                        fontSize: "15px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        color: "#0f172a",
                        lineHeight: 1.25,
                      }}
                    >
                      {companyName}
                    </div>
                    <div
                      style={{
                        fontFamily: '"Times New Roman", Times, Georgia, serif',
                        fontSize: "11.5px",
                        color: "#475569",
                        marginTop: "3px",
                        lineHeight: 1.35,
                      }}
                    >
                      {[
                        company?.nuit ? `NUIT: ${company.nuit}` : null,
                        company?.address || null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {(company?.phone || company?.email) && (
                      <div
                        style={{
                          fontFamily: '"Times New Roman", Times, Georgia, serif',
                          fontSize: "11.5px",
                          color: "#475569",
                          lineHeight: 1.35,
                        }}
                      >
                        {[
                          company?.phone ? `Tel: ${company.phone}` : null,
                          company?.email || null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    )}
                  </div>
                </div>
              </header>
            ) : (
              <header
                style={{
                  borderBottom: "1px solid #e2e8f0",
                  paddingBottom: "8px",
                  marginBottom: "14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  {company?.logo_url ? (
                    <img
                      src={company.logo_url}
                      alt={companyName}
                      crossOrigin="anonymous"
                      style={{
                        maxHeight: "24px",
                        maxWidth: "90px",
                        objectFit: "contain",
                      }}
                    />
                  ) : null}
                  <span
                    style={{
                      fontFamily: '"Times New Roman", Times, Georgia, serif',
                      fontSize: "11px",
                      fontWeight: 700,
                      color: "#475569",
                      textTransform: "uppercase",
                    }}
                  >
                    {companyName}
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: '"Times New Roman", Times, Georgia, serif',
                    fontSize: "11px",
                    color: "#64748b",
                    maxWidth: "360px",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {title}
                </span>
              </header>
            )}

            {/* Main Contract Body */}
            <main>{page.blocks.map((block, bIdx) => renderBlock(block, bIdx))}</main>

            {/* Footer */}
            <footer
              style={{
                position: "absolute",
                bottom: "26px",
                left: "76px",
                right: "76px",
                borderTop: "1px solid #e2e8f0",
                paddingTop: "8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                fontFamily: '"Times New Roman", Times, Georgia, serif',
                fontSize: "11px",
                color: "#64748b",
              }}
            >
              <span>
                {companyName}
                {company?.nuit ? ` · NUIT ${company.nuit}` : ""}
              </span>
              <span>
                Página {page.pageNumber} de {pages.length}
              </span>
            </footer>
          </div>
        );
      })}
    </div>
  );
}

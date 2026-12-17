import { useState } from "react";
import {
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  FileText,
  Layers,
  ListTree,
  Palette,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  Company,
  ContractCustomTemplate,
  ContractStylingConfig,
  ContractType,
} from "@/types";
import {
  CONTRACT_FONT_OPTIONS,
  type ExtractedClause,
} from "@/lib/contract-rich-content";
import { cn } from "@/lib/utils";

interface ContractLeftNavigatorProps {
  company: Partial<Company> | null;
  contractType: ContractType;
  contractTypeOptions: Array<{ value: ContractType; label: string; description: string }>;
  onSelectContractType: (type: ContractType) => void;
  clauses: ExtractedClause[];
  onJumpToClause: (clauseIndex: number) => void;
  onAddNewClause: () => void;
  pageCount: number;
  activePage: number;
  onJumpToPage: (pageNumber: number) => void;
  styling: ContractStylingConfig;
  onChangeStyling: (next: ContractStylingConfig) => void;
  customTemplates: ContractCustomTemplate[];
  onApplyCustomTemplate: (tpl: ContractCustomTemplate) => void;
  onSaveAsCustomTemplate: () => void;
  onDeleteCustomTemplate: (id: string) => void;
}

export function ContractLeftNavigator({
  company,
  contractType,
  contractTypeOptions,
  onSelectContractType,
  clauses,
  onJumpToClause,
  onAddNewClause,
  pageCount,
  activePage,
  onJumpToPage,
  styling,
  onChangeStyling,
  customTemplates,
  onApplyCustomTemplate,
  onSaveAsCustomTemplate,
  onDeleteCustomTemplate,
}: ContractLeftNavigatorProps) {
  const [openSections, setOpenSections] = useState({
    structure: true,
    pages: true,
    templates: false,
    styling: true,
  });

  const toggle = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const currentTypeObj = contractTypeOptions.find((o) => o.value === contractType);

  return (
    <aside className="flex flex-col h-full bg-card border-r border-border/80 select-none overflow-y-auto">
      {/* 1. Template / Estrutura de Cláusulas */}
      <div className="border-b border-border/70 p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <button
            type="button"
            onClick={() => toggle("structure")}
            className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-foreground hover:text-primary transition"
          >
            {openSections.structure ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <ListTree className="h-3.5 w-3.5 text-primary" />
            <span>Estrutura</span>
          </button>
          <button
            type="button"
            onClick={onAddNewClause}
            className="inline-flex items-center gap-1 rounded-lg border border-primary/25 bg-primary/8 px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/15 transition"
            title="Inserir nova cláusula numerada"
          >
            <Plus className="h-3 w-3" />
            <span>Cláusula</span>
          </button>
        </div>

        {/* Active Template Card (DesignPaypa inspired) */}
        <div className="mb-3 rounded-xl border border-border bg-muted/30 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Modelo Jurídico (MZ)
              </div>
              <div className="truncate text-xs font-bold text-foreground">
                {currentTypeObj?.label || "Personalizado"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggle("templates")}
              className="shrink-0 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition"
            >
              Alterar
            </button>
          </div>

          {openSections.templates && (
            <div className="mt-2.5 pt-2.5 border-t border-border/70 space-y-2">
              <select
                value={contractType}
                onChange={(e) => onSelectContractType(e.target.value as ContractType)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
              >
                {contractTypeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={onSaveAsCustomTemplate}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 py-1.5 text-[11px] font-bold text-primary hover:bg-primary/10 transition"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Guardar como Modelo da Empresa</span>
              </button>

              {customTemplates.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Modelos da Empresa ({customTemplates.length})
                  </div>
                  {customTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-1 rounded-lg border border-border bg-background px-2 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => onApplyCustomTemplate(tpl)}
                        className="min-w-0 flex-1 text-left text-[11px] font-semibold text-foreground hover:text-primary truncate"
                        title={tpl.description || tpl.name}
                      >
                        <Sparkles className="inline h-3 w-3 mr-1 text-primary" />
                        {tpl.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomTemplate(tpl.id)}
                        className="p-1 text-muted-foreground hover:text-destructive transition"
                        title="Remover modelo"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clickable Clauses List */}
        {openSections.structure && (
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {clauses.length === 0 ? (
              <p className="py-2 text-[11px] text-muted-foreground text-center">
                Adicione títulos ou cláusulas para navegar rapidamente.
              </p>
            ) : (
              clauses.map((cl) => (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => onJumpToClause(cl.index)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-muted/70",
                    cl.level === 1
                      ? "font-bold text-foreground bg-muted/40"
                      : cl.level === 2
                        ? "font-semibold text-foreground/90"
                        : "pl-5 text-muted-foreground",
                  )}
                >
                  <FileText className="h-3 w-3 shrink-0 text-muted-foreground/80" />
                  <span className="truncate">{cl.text}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* 2. Navegador de Páginas (DesignPaypa inspired) */}
      <div className="border-b border-border/70 p-3.5">
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            onClick={() => toggle("pages")}
            className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-foreground hover:text-primary transition"
          >
            {openSections.pages ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <Layers className="h-3.5 w-3.5 text-primary" />
            <span>Navegador ({pageCount})</span>
          </button>
        </div>

        {openSections.pages && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
            {Array.from({ length: Math.max(1, pageCount) }, (_, idx) => {
              const pNum = idx + 1;
              const isCurrent = activePage === pNum;
              return (
                <button
                  key={pNum}
                  type="button"
                  onClick={() => onJumpToPage(pNum)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition",
                    isCurrent
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-border/70 bg-background text-foreground hover:bg-muted/50",
                  )}
                >
                  <div
                    className={cn(
                      "grid h-7 w-5 shrink-0 place-items-center rounded border text-[9px] font-bold",
                      isCurrent
                        ? "border-white/40 bg-white/15 text-white"
                        : "border-border bg-white text-slate-500",
                    )}
                  >
                    {pNum}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold leading-tight">Página {pNum}</div>
                    <div
                      className={cn(
                        "text-[10px] leading-tight",
                        isCurrent ? "text-primary-foreground/80" : "text-muted-foreground",
                      )}
                    >
                      A4 · 210 × 297 mm
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Estilo & Formatação A4 (DesignPaypa inspired) */}
      <div className="p-3.5 space-y-3">
        <button
          type="button"
          onClick={() => toggle("styling")}
          className="flex w-full items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-foreground hover:text-primary transition"
        >
          {openSections.styling ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <Palette className="h-3.5 w-3.5 text-primary" />
          <span>Estilo do Documento</span>
        </button>

        {openSections.styling && (
          <div className="space-y-3 text-xs">
            {/* Company Logo Preview */}
            {company?.logo_url && (
              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/25 px-2.5 py-2">
                <img
                  src={company.logo_url}
                  alt={company.name || "Logo"}
                  className="max-h-6 max-w-[110px] object-contain"
                />
                <span className="text-[10px] font-semibold text-muted-foreground">Logotipo</span>
              </div>
            )}

            {/* Colors */}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[10.5px] font-semibold text-muted-foreground">
                  Destaque
                </span>
                <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2 py-1">
                  <input
                    type="color"
                    value={styling.accentColor}
                    onChange={(e) =>
                      onChangeStyling({ ...styling, accentColor: e.target.value })
                    }
                    className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[10px] uppercase text-foreground">
                    {styling.accentColor}
                  </span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block text-[10.5px] font-semibold text-muted-foreground">
                  Texto
                </span>
                <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2 py-1">
                  <input
                    type="color"
                    value={styling.textColor}
                    onChange={(e) =>
                      onChangeStyling({ ...styling, textColor: e.target.value })
                    }
                    className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[10px] uppercase text-foreground">
                    {styling.textColor}
                  </span>
                </div>
              </label>
            </div>

            {/* Font Family */}
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-muted-foreground">
                Tipo de Letra
              </label>
              <select
                value={styling.fontFamily}
                onChange={(e) => onChangeStyling({ ...styling, fontFamily: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
              >
                {CONTRACT_FONT_OPTIONS.map((f) => (
                  <option key={f.label} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Font Size & Margins */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold text-muted-foreground">
                  Tamanho (pt)
                </label>
                <select
                  value={styling.fontSizePt}
                  onChange={(e) =>
                    onChangeStyling({ ...styling, fontSizePt: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs text-foreground"
                >
                  {[10, 11, 12, 13, 14, 16].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz} pt {sz === 12 ? "(Padrão)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold text-muted-foreground">
                  Margens (cm)
                </label>
                <select
                  value={styling.marginCm}
                  onChange={(e) =>
                    onChangeStyling({ ...styling, marginCm: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs text-foreground"
                >
                  {[1.5, 2.0, 2.5, 3.0].map((m) => (
                    <option key={m} value={m}>
                      {m.toFixed(1)} cm {m === 2.5 ? "(Padrão)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Line Spacing */}
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-muted-foreground">
                Espaçamento entre linhas
              </label>
              <div className="grid grid-cols-4 gap-1">
                {[1.15, 1.35, 1.55, 1.8].map((lh) => (
                  <button
                    key={lh}
                    type="button"
                    onClick={() => onChangeStyling({ ...styling, lineHeight: lh })}
                    className={cn(
                      "rounded-lg border py-1 text-[11px] font-semibold transition",
                      styling.lineHeight === lh
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {lh}
                  </button>
                ))}
              </div>
            </div>

            {/* Header / Footer Toggles */}
            <div className="space-y-1.5 pt-1 border-t border-border/70">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[11px] font-medium text-foreground">Cabeçalho Oficial</span>
                <input
                  type="checkbox"
                  checked={styling.showHeader}
                  onChange={(e) =>
                    onChangeStyling({ ...styling, showHeader: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded text-primary"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[11px] font-medium text-foreground">Rodapé & Paginação</span>
                <input
                  type="checkbox"
                  checked={styling.showFooter}
                  onChange={(e) =>
                    onChangeStyling({ ...styling, showFooter: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded text-primary"
                />
              </label>
              {styling.showFooter && (
                <input
                  type="text"
                  value={styling.customFooterText || ""}
                  onChange={(e) =>
                    onChangeStyling({ ...styling, customFooterText: e.target.value })
                  }
                  placeholder="Texto extra no rodapé (opcional)..."
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-[11px] text-foreground placeholder:text-muted-foreground"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

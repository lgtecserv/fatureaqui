import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import FontFamily from "@tiptap/extension-font-family";
import { Color } from "@tiptap/extension-color";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  FileSignature,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  Plus,
  Redo2,
  Replace,
  Search,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from "lucide-react";
import type { Company, ContractStructuredData, ContractStylingConfig } from "@/types";
import {
  CONTRACT_FONT_OPTIONS,
  countWordsAndChars,
  getNextClauseNumber,
} from "@/lib/contract-rich-content";
import { cn } from "@/lib/utils";

export interface ContractA4EditorHandle {
  getEditor: () => Editor | null;
  setHtmlContent: (html: string) => void;
  insertNewClause: () => void;
  insertSignatureBlock: () => void;
  jumpToClauseIndex: (index: number) => void;
  jumpToPageNumber: (pageNumber: number) => void;
  openFindBar: () => void;
  undo: () => void;
  redo: () => void;
}

interface ContractA4EditorProps {
  initialHtml: string;
  company: Partial<Company> | null;
  title: string;
  counterpartyName: string;
  counterpartyNuit: string;
  structuredData: ContractStructuredData;
  styling: ContractStylingConfig;
  zoom: number;
  onChangeHtml: (html: string) => void;
  onSelectionTextChange?: (selectedText: string) => void;
  onPageMetricsChange?: (pageCount: number, activePage: number) => void;
  onCanUndoRedoChange?: (canUndo: boolean, canRedo: boolean) => void;
}

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

export const ContractA4Editor = forwardRef<ContractA4EditorHandle, ContractA4EditorProps>(
  function ContractA4Editor(
    {
      initialHtml,
      company,
      title,
      counterpartyName,
      counterpartyNuit,
      structuredData,
      styling,
      zoom,
      onChangeHtml,
      onSelectionTextChange,
      onPageMetricsChange,
      onCanUndoRedoChange,
    },
    ref,
  ) {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const sheetRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [stats, setStats] = useState(() => countWordsAndChars(initialHtml));
    const [estimatedPages, setEstimatedPages] = useState(1);
    const [activePage, setActivePage] = useState(1);
    const [isFindOpen, setIsFindOpen] = useState(false);
    const [isToolbarCollapsed, setIsToolbarCollapsed] = useState(false);
    const [findQuery, setFindQuery] = useState("");
    const [replaceQuery, setReplaceQuery] = useState("");
    const [findMatches, setFindMatches] = useState(0);

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        Underline,
        TextStyle,
        FontFamily,
        Color,
        TextAlign.configure({
          types: ["heading", "paragraph"],
          defaultAlignment: "justify",
        }),
        Table.configure({
          resizable: true,
        }),
        TableRow,
        TableHeader,
        TableCell,
        Image.configure({
          inline: false,
          allowBase64: true,
        }),
        Placeholder.configure({
          placeholder:
            "Comece a redigir o contrato diretamente nesta folha A4, ou use o Assistente Jurídico IA à direita...",
        }),
      ],
      content: initialHtml,
      immediatelyRender: false,
      onUpdate: ({ editor: ed }) => {
        const html = ed.getHTML();
        setStats(countWordsAndChars(html));
        onChangeHtml(html);
        onCanUndoRedoChange?.(ed.can().undo(), ed.can().redo());
      },
      onSelectionUpdate: ({ editor: ed }) => {
        const { from, to } = ed.state.selection;
        const selected = from !== to ? ed.state.doc.textBetween(from, to, "\n") : "";
        onSelectionTextChange?.(selected);
        onCanUndoRedoChange?.(ed.can().undo(), ed.can().redo());
      },
    });

    // Measure sheet height to compute real A4 page count cleanly
    useEffect(() => {
      const el = sheetRef.current;
      if (!el) return;
      const updatePages = () => {
        const height = el.scrollHeight;
        const pages = Math.max(1, Math.ceil(height / A4_HEIGHT_PX));
        setEstimatedPages(pages);
        onPageMetricsChange?.(pages, Math.min(activePage, pages));
      };
      updatePages();
      const ro = new ResizeObserver(updatePages);
      ro.observe(el);
      return () => ro.disconnect();
    }, [activePage, onPageMetricsChange, styling.fontSizePt, styling.lineHeight, styling.marginCm]);

    // Track active page while scrolling
    const handleScroll = () => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return;
      const scaledPageHeight = A4_HEIGHT_PX * zoom;
      const nextActive = Math.max(
        1,
        Math.min(estimatedPages, Math.floor((scroller.scrollTop + 120) / scaledPageHeight) + 1),
      );
      if (nextActive !== activePage) {
        setActivePage(nextActive);
        onPageMetricsChange?.(estimatedPages, nextActive);
      }
    };

    // Update find matches counter
    useEffect(() => {
      if (!isFindOpen || !findQuery.trim() || !editor) {
        setFindMatches(0);
        return;
      }
      const text = editor.getText();
      const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matches = text.match(new RegExp(escaped, "gi"));
      setFindMatches(matches ? matches.length : 0);
    }, [findQuery, isFindOpen, editor, stats.chars]);

    const handleReplaceAll = () => {
      if (!editor || !findQuery.trim()) return;
      const html = editor.getHTML();
      const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Replace text outside HTML tags safely
      const updated = html.replace(
        new RegExp(`(?![^<]*>)${escaped}`, "gi"),
        replaceQuery,
      );
      editor.commands.setContent(updated, { emitUpdate: true });
    };

    const insertNewClause = () => {
      if (!editor) return;
      const nextNum = getNextClauseNumber(editor.getHTML());
      editor
        .chain()
        .focus()
        .insertContent(
          `<h2 style="text-align: left">CLÁUSULA ${nextNum}.ª — NOVA CLÁUSULA</h2><p style="text-align: justify">Escreva aqui os termos e condições desta cláusula...</p>`,
        )
        .run();
    };

    const insertSignatureBlock = () => {
      if (!editor) return;
      const cityLabel = structuredData.city?.trim() || "Maputo";
      const dateLabel =
        structuredData.documentDate?.trim() ||
        new Date().toLocaleDateString("pt-PT", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        });
      editor
        .chain()
        .focus()
        .insertContent(
          `<p style="text-align: justify">E por estarem de pleno acordo e devidamente esclarecidos, as partes assinam o presente contrato em dois exemplares de igual teor e valor jurídico, em ${cityLabel}, aos ${dateLabel}.</p>`,
        )
        .run();
    };

    const handleImageUpload = (file: File | null) => {
      if (!file || !editor) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          editor.chain().focus().setImage({ src: reader.result }).run();
        }
      };
      reader.readAsDataURL(file);
    };

    useImperativeHandle(
      ref,
      () => ({
        getEditor: () => editor,
        setHtmlContent: (html: string) => {
          if (!editor) return;
          if (editor.getHTML() !== html) {
            editor.commands.setContent(html, { emitUpdate: false });
            setStats(countWordsAndChars(html));
          }
        },
        insertNewClause,
        insertSignatureBlock,
        jumpToClauseIndex: (index: number) => {
          const headings = sheetRef.current?.querySelectorAll("h1, h2, h3");
          const target = headings?.[index] as HTMLElement | undefined;
          if (target) {
            target.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        },
        jumpToPageNumber: (pageNumber: number) => {
          const scroller = scrollContainerRef.current;
          if (!scroller) return;
          const targetTop = Math.max(0, (pageNumber - 1) * A4_HEIGHT_PX * zoom);
          scroller.scrollTo({ top: targetTop, behavior: "smooth" });
          setActivePage(pageNumber);
        },
        openFindBar: () => setIsFindOpen((prev) => !prev),
        undo: () => editor?.chain().focus().undo().run(),
        redo: () => editor?.chain().focus().redo().run(),
      }),
      [editor, zoom, structuredData.city, structuredData.documentDate],
    );

    const marginPx = Math.round((styling.marginCm || 2.5) * 37.8);
    const companyName = company?.name?.trim() || "Empresa Contratante";
    const resolvedCounterparty = counterpartyName?.trim() || "Segunda Outorgante";
    const resolvedCity = structuredData.city?.trim() || "Maputo";
    const resolvedDate =
      structuredData.documentDate?.trim() ||
      new Date().toLocaleDateString("pt-PT", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });

    const toolBtn = (active: boolean) =>
      cn(
        "grid h-7 w-7 place-items-center rounded-md border text-xs transition",
        active
          ? "border-primary/40 bg-primary/15 text-primary font-bold"
          : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
      );

    return (
      <div className="flex flex-col h-full min-h-0 bg-slate-100/80 dark:bg-slate-950/50">
        {/* Collapsible Rich Formatting Toolbar */}
        {isToolbarCollapsed ? (
          <div className="shrink-0 border-b border-border bg-card/90 px-3 py-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Ferramentas de formatação recolhidas</span>
            <button
              type="button"
              onClick={() => setIsToolbarCollapsed(false)}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted transition"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Mostrar formatação</span>
            </button>
          </div>
        ) : (
        <div className="shrink-0 border-b border-border bg-card px-3 py-2 flex flex-wrap items-center gap-1 shadow-2xs">
          {/* Undo / Redo */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
            className={cn(toolBtn(false), "disabled:opacity-35")}
            title="Desfazer (Ctrl+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
            className={cn(toolBtn(false), "disabled:opacity-35")}
            title="Refazer (Ctrl+Y)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Font selector */}
          <select
            value={styling.fontFamily}
            onChange={(e) => {
              editor?.chain().focus().setFontFamily(e.target.value).run();
            }}
            className="h-7 max-w-[140px] rounded-md border border-border bg-background px-2 text-[11px] font-medium text-foreground"
            title="Fonte do texto selecionado"
          >
            {CONTRACT_FONT_OPTIONS.map((f) => (
              <option key={f.label} value={f.value}>
                {f.label.split(" ")[0]} {f.label.split(" ")[1] || ""}
              </option>
            ))}
          </select>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Bold / Italic / Underline */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className={toolBtn(Boolean(editor?.isActive("bold")))}
            title="Negrito (Ctrl+B)"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            className={toolBtn(Boolean(editor?.isActive("italic")))}
            title="Itálico (Ctrl+I)"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
            className={toolBtn(Boolean(editor?.isActive("underline")))}
            title="Sublinhado (Ctrl+U)"
          >
            <UnderlineIcon className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Headings & Auto Clause */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
            className={toolBtn(Boolean(editor?.isActive("heading", { level: 1 })))}
            title="Título Principal (H1)"
          >
            <Heading1 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
            className={toolBtn(Boolean(editor?.isActive("heading", { level: 2 })))}
            title="Título de Cláusula (H2)"
          >
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
            className={toolBtn(Boolean(editor?.isActive("heading", { level: 3 })))}
            title="Subtítulo (H3)"
          >
            <Heading3 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Alignment */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign("left").run()}
            className={toolBtn(Boolean(editor?.isActive({ textAlign: "left" })))}
            title="Alinhar à Esquerda"
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign("center").run()}
            className={toolBtn(Boolean(editor?.isActive({ textAlign: "center" })))}
            title="Centralizar"
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign("right").run()}
            className={toolBtn(Boolean(editor?.isActive({ textAlign: "right" })))}
            title="Alinhar à Direita"
          >
            <AlignRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign("justify").run()}
            className={toolBtn(Boolean(editor?.isActive({ textAlign: "justify" })))}
            title="Justificar (Padrão)"
          >
            <AlignJustify className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Lists */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className={toolBtn(Boolean(editor?.isActive("bulletList")))}
            title="Lista com Marcadores"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            className={toolBtn(Boolean(editor?.isActive("orderedList")))}
            title="Lista Numerada"
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Insert Clause, Table, Image, Signature */}
          <button
            type="button"
            onClick={insertNewClause}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/25 bg-primary/8 px-2 text-[11px] font-bold text-primary hover:bg-primary/15 transition"
            title="Inserir Cláusula Numerada Automaticamente"
          >
            <Plus className="h-3 w-3" />
            <span>Cláusula</span>
          </button>

          <button
            type="button"
            onClick={() =>
              editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
            className={toolBtn(Boolean(editor?.isActive("table")))}
            title="Inserir Tabela"
          >
            <TableIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={toolBtn(false)}
            title="Inserir Imagem"
          >
            <ImageIcon className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleImageUpload(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={insertSignatureBlock}
            className={toolBtn(false)}
            title="Inserir Texto de Fecho & Assinaturas"
          >
            <FileSignature className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFindOpen((v) => !v)}
            className={toolBtn(isFindOpen)}
            title="Localizar e Substituir"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsToolbarCollapsed(true)}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition"
            title="Recolher barra de formatação"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Recolher</span>
          </button>
        </div>
        )}

        {/* Inline Find & Replace Bar */}
        {isFindOpen && (
          <div className="shrink-0 border-b border-border bg-muted/40 px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={findQuery}
                onChange={(e) => setFindQuery(e.target.value)}
                placeholder="Localizar texto..."
                className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-12 text-xs"
              />
              {findQuery && (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-primary">
                  {findMatches}x
                </span>
              )}
            </div>
            <div className="relative flex-1 min-w-[160px]">
              <Replace className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                placeholder="Substituir por..."
                className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-3 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={handleReplaceAll}
              disabled={!findQuery.trim() || findMatches === 0}
              className="h-8 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-45"
            >
              Substituir tudo
            </button>
            <button
              type="button"
              onClick={() => setIsFindOpen(false)}
              className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Scrollable A4 Canvas Area (Default 61% zoom, directly editable) */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-auto p-4 sm:p-6 flex justify-center items-start"
        >
          <div
            style={{
              width: `${Math.round(A4_WIDTH_PX * zoom)}px`,
              minHeight: `${Math.round(estimatedPages * A4_HEIGHT_PX * zoom)}px`,
              position: "relative",
            }}
          >
            {/* Top floating page pill (DesignPaypa inspired) */}
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2 py-0.5 text-[10.5px] font-bold text-white shadow-xs">
                Página {activePage} de {estimatedPages}
              </span>
              <span>A4 (210 × 297 mm) · Clique no texto para editar diretamente</span>
            </div>

            <div
              style={{
                width: `${A4_WIDTH_PX}px`,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
            >
              <div
                ref={sheetRef}
                className="contract-a4-sheet relative rounded-sm shadow-xl border border-slate-300/80"
                style={{
                  width: `${A4_WIDTH_PX}px`,
                  minHeight: `${A4_HEIGHT_PX}px`,
                  padding: `${Math.max(48, Math.round(marginPx * 0.65))}px ${marginPx}px ${Math.max(64, Math.round(marginPx * 0.85))}px ${marginPx}px`,
                  backgroundColor: styling.bgColor || "#ffffff",
                  color: styling.textColor || "#111827",
                  fontFamily: styling.fontFamily,
                  fontSize: `${styling.fontSizePt || 12}pt`,
                  lineHeight: styling.lineHeight || 1.55,
                  boxSizing: "border-box",
                  overflowWrap: "break-word",
                }}
              >
                {/* Visual Page Break Guides for Multi-Page Awareness */}
                {Array.from({ length: Math.max(0, estimatedPages - 1) }, (_, idx) => (
                  <div
                    key={idx}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 right-0 z-10 flex items-center justify-center"
                    style={{ top: `${(idx + 1) * A4_HEIGHT_PX}px` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-slate-300" />
                    <span className="absolute rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-sans font-bold text-slate-600 shadow-2xs">
                      Quebra de Página · Página {idx + 2}
                    </span>
                  </div>
                ))}

                {/* Official Company Header */}
                {styling.showHeader && (
                  <header
                    style={{
                      borderBottom: `2px solid ${styling.accentColor || "#02664D"}`,
                      paddingBottom: "12px",
                      marginBottom: "18px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "16px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0 }}>
                      {company?.logo_url && (
                        <img
                          src={company.logo_url}
                          alt={companyName}
                          crossOrigin="anonymous"
                          style={{
                            maxHeight: "54px",
                            maxWidth: "160px",
                            objectFit: "contain",
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "14.5px",
                            fontWeight: 700,
                            textTransform: "uppercase",
                            color: "#0f172a",
                            lineHeight: 1.25,
                          }}
                        >
                          {companyName}
                        </div>
                        <div style={{ fontSize: "11px", color: "#475569", marginTop: "2px" }}>
                          {[company?.nuit ? `NUIT: ${company.nuit}` : null, company?.address || null]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                        {(company?.phone || company?.email) && (
                          <div style={{ fontSize: "11px", color: "#475569" }}>
                            {[company?.phone ? `Tel: ${company.phone}` : null, company?.email || null]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        )}
                      </div>
                    </div>
                  </header>
                )}

                {/* Live Editable Tiptap Document Body */}
                <EditorContent
                  editor={editor}
                  className="contract-tiptap-body outline-none min-h-[680px]"
                />

                {/* Automatic Formal Signature Block (kept together, never splits awkwardly) */}
                <div
                  style={{
                    marginTop: "32px",
                    paddingTop: "14px",
                    breakInside: "avoid",
                    pageBreakInside: "avoid",
                  }}
                >
                  <p
                    style={{
                      textAlign: "justify",
                      textAlignLast: "left",
                      marginBottom: "22px",
                      fontSize: "0.95em",
                    }}
                  >
                    E por estarem de pleno acordo e devidamente esclarecidos, as partes assinam o
                    presente instrumento em dois exemplares de igual teor e valor jurídico, em{" "}
                    <strong>{resolvedCity}</strong>, aos <strong>{resolvedDate}</strong>.
                  </p>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "36px",
                      alignItems: "end",
                    }}
                  >
                    <div style={{ textAlign: "center" }}>
                      <div
                        style={{
                          fontSize: "11.5px",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                          marginBottom: "8px",
                        }}
                      >
                        Pela Primeira Outorgante
                      </div>
                      <div
                        style={{
                          height: "48px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {structuredData.includeSignatureStamp !== false && company?.signature_url ? (
                          <img
                            src={company.signature_url}
                            alt="Assinatura"
                            crossOrigin="anonymous"
                            style={{ maxHeight: "44px", maxWidth: "145px", objectFit: "contain" }}
                          />
                        ) : null}
                      </div>
                      <div
                        style={{
                          borderTop: "1px solid #334155",
                          paddingTop: "5px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                        }}
                      >
                        {companyName}
                      </div>
                      {company?.nuit && (
                        <div style={{ fontSize: "11px", color: "#475569" }}>
                          NUIT: {company.nuit}
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: "center" }}>
                      <div
                        style={{
                          fontSize: "11.5px",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                          marginBottom: "8px",
                        }}
                      >
                        Pela Segunda Outorgante
                      </div>
                      <div style={{ height: "48px" }} />
                      <div
                        style={{
                          borderTop: "1px solid #334155",
                          paddingTop: "5px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                        }}
                      >
                        {resolvedCounterparty}
                      </div>
                      {counterpartyNuit && (
                        <div style={{ fontSize: "11px", color: "#475569" }}>
                          NUIT / Doc.: {counterpartyNuit}
                        </div>
                      )}
                    </div>
                  </div>

                  {(structuredData.witnesses || []).filter((w) => w.trim()).length > 0 && (
                    <div
                      style={{
                        marginTop: "24px",
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "36px",
                      }}
                    >
                      {(structuredData.witnesses || [])
                        .filter((w) => w.trim())
                        .map((w, idx) => (
                          <div key={idx} style={{ textAlign: "center" }}>
                            <div style={{ height: "28px" }} />
                            <div
                              style={{
                                borderTop: "1px solid #64748b",
                                paddingTop: "4px",
                                fontSize: "11.5px",
                              }}
                            >
                              Testemunha {idx + 1}: <strong>{w}</strong>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Configurable Footer */}
                {styling.showFooter && (
                  <footer
                    style={{
                      marginTop: "32px",
                      borderTop: "1px solid #e2e8f0",
                      paddingTop: "8px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: "10.5px",
                      color: "#64748b",
                    }}
                  >
                    <span>
                      {styling.customFooterText?.trim() ||
                        `${companyName}${company?.nuit ? ` · NUIT ${company.nuit}` : ""} · ${title}`}
                    </span>
                    {styling.showPageNumbers && (
                      <span>
                        {estimatedPages} {estimatedPages === 1 ? "página" : "páginas"} · A4
                      </span>
                    )}
                  </footer>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Status Bar */}
        <div className="shrink-0 border-t border-border bg-card px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span>
              <strong className="text-foreground">{stats.words}</strong> palavras
            </span>
            <span>·</span>
            <span>
              <strong className="text-foreground">{stats.chars}</strong> caracteres
            </span>
            <span>·</span>
            <span>
              <strong className="text-foreground">{estimatedPages}</strong>{" "}
              {estimatedPages === 1 ? "página A4" : "páginas A4"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span>Times New Roman · {styling.fontSizePt}pt · Margens {styling.marginCm.toFixed(1)}cm</span>
            <span className="font-bold text-primary">Zoom {Math.round(zoom * 100)}%</span>
          </div>
        </div>
      </div>
    );
  },
);

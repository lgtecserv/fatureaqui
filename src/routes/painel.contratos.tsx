import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Topbar } from "@/components/topbar";
import { useAuth } from "@/hooks/use-auth";
import { useProPlan } from "@/hooks/use-pro-plan";
import { formatMzn } from "@/lib/plans";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import {
  Sparkles,
  FileSignature,
  Download,
  FileText,
  Printer,
  Mail,
  Save,
  Plus,
  Trash2,
  Loader2,
  Crown,
  CheckCircle2,
  FolderOpen,
  Scale,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ZoomIn,
  ZoomOut,
  FileCheck2,
  X,
  History,
  Maximize2,
  Minimize2,
  Search,
  Undo2,
  Redo2,
  Eye,
  CloudOff,
  CloudCheck,
} from "lucide-react";
import type {
  Contract,
  ContractChatMessage,
  ContractCustomTemplate,
  ContractStatus,
  ContractStructuredData,
  ContractStylingConfig,
  ContractType,
  ContractVersion,
} from "@/types";
import { ContractDocumentPreview } from "@/components/contract-document-preview";
import {
  ContractA4Editor,
  type ContractA4EditorHandle,
} from "@/components/contracts/contract-a4-editor";
import { ContractLeftNavigator } from "@/components/contracts/contract-left-navigator";
import {
  ContractRightInspector,
  type ClientOption,
  type PendingAiReplacement,
} from "@/components/contracts/contract-right-inspector";
import { ContractVersionsModal } from "@/components/contracts/contract-versions-modal";
import {
  DEFAULT_CONTRACT_STRUCTURED_DATA,
  DEFAULT_CONTRACT_STYLING,
  DEFAULT_CONTRACT_ZOOM,
  MAX_CONTRACT_ZOOM,
  MIN_CONTRACT_ZOOM,
  buildStructuredContractMarkdown,
  contractHtmlToMarkdown,
  countWordsAndChars,
  extractClausesFromHtml,
  markdownToContractHtml,
} from "@/lib/contract-rich-content";
import { printPagesElements } from "@/lib/pdf-export";
import {
  exportContractToDocx,
  exportContractToVectorPdf,
} from "@/lib/contract-export";
import { sendDocumentByEmail } from "@/lib/document-email";
import { EmailPromptModal } from "@/components/email-prompt-modal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/painel/contratos")({
  component: ContratosPage,
});

const CONTRACT_TYPE_OPTIONS: Array<{ value: ContractType; label: string; description: string }> = [
  {
    value: "prestacao_servicos",
    label: "Prestação de Serviços",
    description: "Código Civil / Comercial · SLA, prazos, honorários e retenção na fonte",
  },
  {
    value: "trabalho_prazo_certo",
    label: "Trabalho a Prazo Certo",
    description: "Lei do Trabalho n.º 13/2023 · Duração, período probatório, INSS e férias",
  },
  {
    value: "trabalho_indeterminado",
    label: "Trabalho por Tempo Indeterminado",
    description: "Lei do Trabalho n.º 13/2023 · Direitos, deveres, sigilo e remuneração",
  },
  {
    value: "fornecimento",
    label: "Fornecimento de Bens",
    description: "Código Comercial · Entrega, guias, garantia, IVA 16% e pagamento",
  },
  {
    value: "arrendamento",
    label: "Arrendamento Comercial / Habitacional",
    description: "Lei do Inquilinato e Código Civil · Renda, caução, conservação e denúncia",
  },
  {
    value: "nda",
    label: "Acordo de Confidencialidade (NDA)",
    description: "Sigilo comercial, dados pessoais, propriedade intelectual e penalidades",
  },
  {
    value: "parceria",
    label: "Parceria / Consórcio Comercial",
    description: "Divisão de responsabilidades, receitas, propriedade e foro de Maputo",
  },
  {
    value: "personalizado",
    label: "Contrato Personalizado",
    description: "Minuta livre para qualquer acordo comercial ou civil em Moçambique",
  },
];

function buildStarterContractMarkdown(
  companyName: string,
  companyNuit?: string | null,
  companyAddress?: string | null,
  counterpartyName?: string,
  counterpartyNuit?: string,
): string {
  const emp = companyName || "[Nome da Empresa]";
  const nuit1 = companyNuit || "[NUIT da Empresa]";
  const addr1 = companyAddress || "[Endereço da Empresa em Moçambique]";
  const second = counterpartyName || "[Nome Completo / Denominação da Segunda Outorgante]";
  const nuit2 = counterpartyNuit || "[NUIT / BI]";

  return `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS

## I. IDENTIFICAÇÃO DAS PARTES OUTORGANTES

Pelo presente instrumento particular e na melhor forma de direito, as partes abaixo identificadas celebram o presente Contrato de Prestação de Serviços, regido pela legislação vigente na República de Moçambique:

**PRIMEIRA OUTORGANTE (CONTRATANTE):** **${emp}**, pessoa colectiva devidamente constituída ao abrigo das leis da República de Moçambique, titular do NUIT **${nuit1}**, com sede em ${addr1}, neste acto devidamente representada pelo seu representante legal com poderes para o efeito.

**SEGUNDA OUTORGANTE (PRESTADORA / CONTRATADA):** **${second}**, portadora do NUIT / Documento n.º **${nuit2}**, doravante designada simplesmente por Segunda Outorgante.

As partes ajustam entre si as cláusulas e condições seguintes, que reciprocamente aceitam e se obrigam a cumprir fielmente:

## CLÁUSULA 1.ª — OBJECTO DO CONTRATO

1. O presente contrato tem por objecto a prestação de serviços profissionais especializados pela Segunda Outorgante a favor da Primeira Outorgante, conforme o escopo técnico, prazos e especificações acordados entre as partes.
2. Os serviços serão executados com autonomia técnica, diligência e observância das normas profissionais e legais aplicáveis na República de Moçambique.

## CLÁUSULA 2.ª — DURAÇÃO E VIGÊNCIA

1. O presente contrato entra em vigor na data da sua assinatura e vigorará pelo prazo inicial de **12 (doze) meses**, podendo ser renovado por acordo escrito entre as partes.
2. Qualquer das partes pode denunciar o contrato mediante comunicação escrita prévia com antecedência mínima de **30 (trinta) dias**.

## CLÁUSULA 3.ª — REMUNERAÇÃO E CONDIÇÕES DE PAGAMENTO

1. Pela execução integral dos serviços objecto deste contrato, será devido o valor global ou mensal acordado em **Meticais (MT)**, contra a emissão da competente Factura/Recibo legalmente exigida pela Autoridade Tributária de Moçambique (AT).
2. Sobre os pagamentos incidirão, quando legalmente aplicáveis, o Imposto sobre o Valor Acrescentado (IVA) ou retenções na fonte previstas na legislação fiscal moçambicana.

## CLÁUSULA 4.ª — CONFIDENCIALIDADE E PROPRIEDADE INTELECTUAL

1. Ambas as partes obrigam-se a guardar estrito sigilo sobre quaisquer dados técnicos, comerciais, financeiros ou estratégicos a que tenham acesso por força da execução do presente contrato, mesmo após o seu término.

## CLÁUSULA 5.ª — LEI APLICÁVEL E FORO

O presente contrato é regido pelas leis da República de Moçambique. Para resolução de quaisquer litígios emergentes da interpretação ou execução deste instrumento, as partes privilegiam a via negocial amigável e, na falta de acordo, elegem o Tribunal Judicial da Cidade de Maputo como foro competente.`;
}

type AutoSaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

function ContratosPage() {
  const { user } = useAuth();
  const { hasBusinessAccess, businessPrice, isLoading: isLoadingPlan, company } = useProPlan();
  const queryClient = useQueryClient();
  const editorRef = useRef<ContractA4EditorHandle>(null);

  // Active contract core state
  const [activeContractId, setActiveContractId] = useState<string | null>(null);
  const [title, setTitle] = useState("Contrato de Prestação de Serviços");
  const [contractType, setContractType] = useState<ContractType>("prestacao_servicos");
  const [status, setStatus] = useState<ContractStatus>("rascunho");
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [counterpartyName, setCounterpartyName] = useState("");
  const [counterpartyNuit, setCounterpartyNuit] = useState("");
  const [counterpartyEmail, setCounterpartyEmail] = useState("");
  const [counterpartyPhone, setCounterpartyPhone] = useState("");
  const [counterpartyAddress, setCounterpartyAddress] = useState("");
  const [structuredData, setStructuredData] = useState<ContractStructuredData>(() => ({
    ...DEFAULT_CONTRACT_STRUCTURED_DATA,
  }));
  const [styling, setStyling] = useState<ContractStylingConfig>(() => ({
    ...DEFAULT_CONTRACT_STYLING,
  }));

  const initialStarterMd = useMemo(
    () => buildStarterContractMarkdown("Empresa", "", ""),
    [],
  );
  const [markdown, setMarkdown] = useState<string>(initialStarterMd);
  const [contentHtml, setContentHtml] = useState<string>(() =>
    markdownToContractHtml(initialStarterMd, "Contrato de Prestação de Serviços"),
  );
  const [hasEditedTemplate, setHasEditedTemplate] = useState(false);

  // Studio UI state (Zoom default strictly 61% as requested!)
  const [zoom, setZoom] = useState<number>(DEFAULT_CONTRACT_ZOOM);
  const [rightTab, setRightTab] = useState<"data" | "ai">("data");
  const [mobilePanel, setMobilePanel] = useState<"left" | "center" | "right">("center");
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isHeaderMenuCollapsed, setIsHeaderMenuCollapsed] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isVersionsOpen, setIsVersionsOpen] = useState(false);
  const [isExportPreviewOpen, setIsExportPreviewOpen] = useState(false);
  const [pageCount, setPageCount] = useState(1);
  const [activePage, setActivePage] = useState(1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [selectedEditorText, setSelectedEditorText] = useState("");
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // AI state
  const [aiMessages, setAiMessages] = useState<ContractChatMessage[]>([
    {
      id: "welcome-1",
      role: "assistant",
      content:
        "Olá! Sou o seu Advogado Empresarial especializado na legislação de Moçambique (Lei do Trabalho n.º 13/2023, Código Comercial, Código Civil e normas da AT). Pode usar as ações rápidas acima, selecionar uma cláusula no documento A4 para melhorar, ou descrever livremente o que pretende.",
      timestamp: new Date().toISOString(),
    },
  ]);
  const [aiPromptInput, setAiPromptInput] = useState("");
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [isInterviewPending, setIsInterviewPending] = useState(false);
  const [pendingAiReplacement, setPendingAiReplacement] =
    useState<PendingAiReplacement | null>(null);

  // Export & Email state
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingDocx, setIsExportingDocx] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isEmailPromptOpen, setIsEmailPromptOpen] = useState(false);

  // Sync company accent color & starter template before first edit
  useEffect(() => {
    if (company?.primary_color && !activeContractId && !hasEditedTemplate) {
      setStyling((prev) => ({ ...prev, accentColor: company.primary_color || prev.accentColor }));
    }
  }, [company?.primary_color, activeContractId, hasEditedTemplate]);

  useEffect(() => {
    if (company && !activeContractId && !hasEditedTemplate) {
      const nextMd = buildStarterContractMarkdown(
        company.name,
        company.nuit,
        company.address,
        counterpartyName,
        counterpartyNuit,
      );
      const nextHtml = markdownToContractHtml(nextMd, title);
      setMarkdown(nextMd);
      setContentHtml(nextHtml);
      editorRef.current?.setHtmlContent(nextHtml);
    }
  }, [company, activeContractId, hasEditedTemplate, counterpartyName, counterpartyNuit, title]);

  // Preserve HR Collaborator Drawer pre-fill via sessionStorage
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("fatureaqui_contract_prefill");
      if (!raw) return;
      window.sessionStorage.removeItem("fatureaqui_contract_prefill");
      const data = JSON.parse(raw) as {
        type?: ContractType;
        title?: string;
        counterpartyName?: string;
        counterpartyNuit?: string;
        counterpartyPhone?: string;
        counterpartyEmail?: string;
        counterpartyAddress?: string;
        prompt?: string;
      };
      if (data.type) setContractType(data.type);
      if (data.title) setTitle(data.title);
      if (data.counterpartyName) setCounterpartyName(data.counterpartyName);
      if (data.counterpartyNuit) setCounterpartyNuit(data.counterpartyNuit);
      if (data.counterpartyPhone) setCounterpartyPhone(data.counterpartyPhone);
      if (data.counterpartyEmail) setCounterpartyEmail(data.counterpartyEmail);
      if (data.counterpartyAddress) setCounterpartyAddress(data.counterpartyAddress);
      if (data.prompt) setAiPromptInput(data.prompt);
      setRightTab("ai");
    } catch {
      // Ignore malformed sessionStorage payload
    }
  }, []);

  // Queries: Clients, Saved Contracts, Versions, Company Custom Templates
  const { data: clients = [] } = useQuery({
    queryKey: ["contracts_clients", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("clients")
        .select("id, name, nuit, email, phone, address")
        .eq("company_id", company.id)
        .order("name", { ascending: true });
      if (error) throw error;
      return (data || []) as ClientOption[];
    },
    enabled: !!company?.id && hasBusinessAccess,
  });

  const { data: savedContracts = [], isLoading: isLoadingContracts } = useQuery({
    queryKey: ["contracts", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("contracts")
        .select("*")
        .eq("company_id", company.id)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data || []) as Contract[];
    },
    enabled: !!company?.id && hasBusinessAccess,
  });

  const { data: versions = [], isLoading: isLoadingVersions } = useQuery({
    queryKey: ["contract_versions", activeContractId],
    queryFn: async () => {
      if (!activeContractId) return [];
      const { data, error } = await supabase
        .from("contract_versions")
        .select("*")
        .eq("contract_id", activeContractId)
        .order("created_at", { ascending: false });
      if (error) return []; // Graceful fallback if migration 0049 not yet applied
      return (data || []) as ContractVersion[];
    },
    enabled: !!activeContractId && isVersionsOpen,
  });

  const { data: customTemplates = [] } = useQuery({
    queryKey: ["contract_templates", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("contract_templates")
        .select("*")
        .eq("company_id", company.id)
        .order("updated_at", { ascending: false });
      if (error) return []; // Graceful fallback if migration 0049 not yet applied
      return (data || []) as ContractCustomTemplate[];
    },
    enabled: !!company?.id && hasBusinessAccess,
  });

  const clauses = useMemo(() => extractClausesFromHtml(contentHtml), [contentHtml]);

  const handleHtmlChange = useCallback((nextHtml: string) => {
    setContentHtml(nextHtml);
    setMarkdown(contractHtmlToMarkdown(nextHtml));
    setHasEditedTemplate(true);
    setAutoSaveStatus("dirty");
  }, []);

  const handleSelectClient = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) return;
    const found = clients.find((c) => c.id === clientId);
    if (found) {
      setCounterpartyName(found.name || "");
      setCounterpartyNuit(found.nuit || "");
      setCounterpartyEmail(found.email || "");
      setCounterpartyPhone(found.phone || "");
      setCounterpartyAddress(found.address || "");
      setAutoSaveStatus("dirty");
      toast.success(`Dados de "${found.name}" preenchidos automaticamente.`);
    }
  };

  const resetForNewContract = () => {
    setActiveContractId(null);
    const defaultTitle = "Contrato de Prestação de Serviços";
    setTitle(defaultTitle);
    setContractType("prestacao_servicos");
    setStatus("rascunho");
    setSelectedClientId("");
    setCounterpartyName("");
    setCounterpartyNuit("");
    setCounterpartyEmail("");
    setCounterpartyPhone("");
    setCounterpartyAddress("");
    setStructuredData({ ...DEFAULT_CONTRACT_STRUCTURED_DATA });
    setStyling({
      ...DEFAULT_CONTRACT_STYLING,
      accentColor: company?.primary_color || DEFAULT_CONTRACT_STYLING.accentColor,
    });
    setHasEditedTemplate(false);
    setPendingAiReplacement(null);
    const starterMd = buildStarterContractMarkdown(
      company?.name || "Empresa",
      company?.nuit,
      company?.address,
    );
    const starterHtml = markdownToContractHtml(starterMd, defaultTitle);
    setMarkdown(starterMd);
    setContentHtml(starterHtml);
    editorRef.current?.setHtmlContent(starterHtml);
    setAutoSaveStatus("idle");
    setLastSavedAt(null);
    setIsHistoryOpen(false);
  };

  const loadContractIntoEditor = (c: Contract) => {
    setActiveContractId(c.id);
    setTitle(c.title);
    setContractType(c.contract_type || "personalizado");
    setStatus(c.status || "rascunho");
    setSelectedClientId("");
    setCounterpartyName(c.counterparty_name || "");
    setCounterpartyNuit(c.counterparty_nuit || "");
    setCounterpartyEmail(c.counterparty_email || "");
    setCounterpartyPhone(c.counterparty_phone || "");
    setCounterpartyAddress(c.counterparty_address || "");
    setStructuredData({
      ...DEFAULT_CONTRACT_STRUCTURED_DATA,
      ...(c.structured_data || {}),
    });
    setStyling({
      ...DEFAULT_CONTRACT_STYLING,
      accentColor: company?.primary_color || DEFAULT_CONTRACT_STYLING.accentColor,
      ...(c.styling_config || {}),
    });

    // Full backward compatibility with legacy contracts (content_html may be null)
    const loadedMd = c.content_markdown || "";
    const loadedHtml =
      c.content_html && c.content_html.trim()
        ? c.content_html
        : markdownToContractHtml(loadedMd, c.title);

    setMarkdown(loadedMd || contractHtmlToMarkdown(loadedHtml));
    setContentHtml(loadedHtml);
    editorRef.current?.setHtmlContent(loadedHtml);
    setHasEditedTemplate(true);
    setPendingAiReplacement(null);
    setAutoSaveStatus("saved");
    setLastSavedAt(
      new Date(c.updated_at).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }),
    );

    if (Array.isArray(c.ai_messages) && c.ai_messages.length > 0) {
      setAiMessages(c.ai_messages);
    } else {
      setAiMessages([
        {
          id: `loaded-${c.id}`,
          role: "assistant",
          content: `Contrato "${c.title}" carregado. Pode editar diretamente na folha A4 ao centro ou pedir melhorias e revisões aqui no Assistente IA.`,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
    setIsHistoryOpen(false);
  };

  const createVersionSnapshot = useCallback(
    async (contractId: string, label?: string) => {
      if (!company?.id) return;
      try {
        const { count } = await supabase
          .from("contract_versions")
          .select("*", { count: "exact", head: true })
          .eq("contract_id", contractId);

        const nextVer = (count || 0) + 1;
        const { words } = countWordsAndChars(contentHtml);
        await supabase.from("contract_versions").insert({
          contract_id: contractId,
          company_id: company.id,
          version_number: nextVer,
          label: label || `Versão ${nextVer}`,
          title: title.trim() || "Contrato sem título",
          content_markdown: markdown,
          content_html: contentHtml,
          structured_data: structuredData,
          styling_config: styling,
          word_count: words,
        });
        queryClient.invalidateQueries({ queryKey: ["contract_versions", contractId] });
      } catch {
        // Ignore silently if migration 0049 has not been run yet
      }
    },
    [company?.id, contentHtml, markdown, queryClient, structuredData, styling, title],
  );

  const persistContract = useCallback(
    async (opts?: { targetStatus?: ContractStatus; silent?: boolean; snapshotLabel?: string }) => {
      if (!company?.id || !user) throw new Error("Empresa não carregada.");
      const finalStatus = opts?.targetStatus || status;
      const basePayload = {
        company_id: company.id,
        title: title.trim() || "Contrato sem título",
        contract_type: contractType,
        counterparty_name: counterpartyName.trim() || null,
        counterparty_nuit: counterpartyNuit.trim() || null,
        counterparty_email: counterpartyEmail.trim() || null,
        counterparty_phone: counterpartyPhone.trim() || null,
        counterparty_address: counterpartyAddress.trim() || null,
        content_markdown: markdown,
        ai_messages: aiMessages,
        status: finalStatus,
        updated_at: new Date().toISOString(),
      };
      const extendedPayload = {
        ...basePayload,
        content_html: contentHtml,
        structured_data: structuredData,
        styling_config: styling,
      };

      const runWrite = async (payloadToSave: Record<string, unknown>) => {
        if (activeContractId) {
          return supabase
            .from("contracts")
            .update(payloadToSave)
            .eq("id", activeContractId)
            .select()
            .single();
        }
        return supabase.from("contracts").insert(payloadToSave).select().single();
      };

      let { data, error } = await runWrite(extendedPayload);

      // Graceful fallback if migration 0049 columns aren't in DB yet
      if (
        error &&
        (error.message?.includes("content_html") ||
          error.message?.includes("structured_data") ||
          error.message?.includes("styling_config"))
      ) {
        const retry = await runWrite(basePayload);
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      const saved = data as Contract;
      setActiveContractId(saved.id);
      setStatus(saved.status);
      setAutoSaveStatus("saved");
      setLastSavedAt(
        new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }),
      );
      queryClient.invalidateQueries({ queryKey: ["contracts", company.id] });

      if (opts?.snapshotLabel) {
        await createVersionSnapshot(saved.id, opts.snapshotLabel);
      }

      return saved;
    },
    [
      activeContractId,
      aiMessages,
      company?.id,
      contentHtml,
      contractType,
      counterpartyAddress,
      counterpartyEmail,
      counterpartyName,
      counterpartyNuit,
      counterpartyPhone,
      createVersionSnapshot,
      markdown,
      queryClient,
      status,
      structuredData,
      styling,
      title,
      user,
    ],
  );

  const saveContractMutation = useMutation({
    mutationFn: async (opts?: { targetStatus?: ContractStatus; snapshotLabel?: string }) =>
      persistContract(opts),
    onSuccess: (_saved, vars) => {
      toast.success(
        vars?.targetStatus === "finalizado"
          ? "Contrato finalizado e guardado com sucesso!"
          : "Contrato guardado com sucesso!",
      );
    },
    onError: (err: unknown) => {
      setAutoSaveStatus("error");
      const msg = err instanceof Error ? err.message : "Erro ao guardar contrato.";
      toast.error(msg);
    },
  });

  // Safe debounced Auto-Save (2.5s after edits, only when contract already exists or user edited content)
  useEffect(() => {
    if (autoSaveStatus !== "dirty" || !company?.id || !user || !hasEditedTemplate) return;
    const timer = window.setTimeout(async () => {
      setAutoSaveStatus("saving");
      try {
        await persistContract({ silent: true });
      } catch {
        setAutoSaveStatus("error");
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [autoSaveStatus, company?.id, hasEditedTemplate, persistContract, user]);

  const deleteContractMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("contracts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_res, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ["contracts", company?.id] });
      if (activeContractId === deletedId) {
        resetForNewContract();
      }
      toast.success("Contrato removido.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Erro ao remover contrato.");
    },
  });

  const snapshotMutation = useMutation({
    mutationFn: async () => {
      const saved = activeContractId ? { id: activeContractId } : await persistContract();
      await createVersionSnapshot(saved.id, `Ponto de restauro (${new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })})`);
    },
    onSuccess: () => toast.success("Versão guardada no histórico!"),
    onError: () => toast.error("Não foi possível gravar versão. Verifique a migração 0049."),
  });

  const handleSaveAsCustomTemplate = async () => {
    if (!company?.id) return;
    const tplName = window.prompt("Nome do modelo personalizado da empresa:", title);
    if (!tplName?.trim()) return;
    const { error } = await supabase.from("contract_templates").insert({
      company_id: company.id,
      name: tplName.trim(),
      contract_type: contractType,
      description: `Modelo personalizado (${CONTRACT_TYPE_OPTIONS.find((o) => o.value === contractType)?.label || contractType})`,
      content_markdown: markdown,
      content_html: contentHtml,
      styling_config: styling,
    });
    if (error) {
      toast.error("Execute a migração 0049 no Supabase para ativar modelos personalizados.");
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["contract_templates", company.id] });
    toast.success(`Modelo "${tplName.trim()}" guardado para reutilização!`);
  };

  const handleDeleteCustomTemplate = async (id: string) => {
    if (!window.confirm("Remover este modelo personalizado?")) return;
    const { error } = await supabase.from("contract_templates").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["contract_templates", company?.id] });
    toast.success("Modelo removido.");
  };

  const handleApplyCustomTemplate = (tpl: ContractCustomTemplate) => {
    if (
      hasEditedTemplate &&
      !window.confirm(`Aplicar o modelo "${tpl.name}" substituirá o conteúdo atual. Continuar?`)
    ) {
      return;
    }
    const nextHtml = tpl.content_html || markdownToContractHtml(tpl.content_markdown, tpl.name);
    setContractType(tpl.contract_type || "personalizado");
    setTitle(tpl.name);
    setContentHtml(nextHtml);
    setMarkdown(tpl.content_markdown || contractHtmlToMarkdown(nextHtml));
    if (tpl.styling_config) {
      setStyling({ ...DEFAULT_CONTRACT_STYLING, ...tpl.styling_config });
    }
    editorRef.current?.setHtmlContent(nextHtml);
    setHasEditedTemplate(true);
    setAutoSaveStatus("dirty");
    toast.success(`Modelo "${tpl.name}" aplicado!`);
  };

  const handleApplyStructuredDataToDoc = () => {
    if (
      hasEditedTemplate &&
      !window.confirm(
        "Aplicar os dados das 8 secções irá atualizar a redação do documento A4 com os campos preenchidos. Deseja continuar?",
      )
    ) {
      return;
    }
    const generatedMd = buildStructuredContractMarkdown({
      title,
      company: company || null,
      counterpartyName,
      counterpartyNuit,
      counterpartyAddress,
      data: structuredData,
    });
    const generatedHtml = markdownToContractHtml(generatedMd, title);
    setMarkdown(generatedMd);
    setContentHtml(generatedHtml);
    editorRef.current?.setHtmlContent(generatedHtml);
    setHasEditedTemplate(true);
    setAutoSaveStatus("dirty");
    toast.success("Dados das secções aplicados ao documento A4!");
  };

  const handleRestoreVersion = (ver: ContractVersion) => {
    const nextHtml = ver.content_html || markdownToContractHtml(ver.content_markdown, ver.title);
    setTitle(ver.title);
    setMarkdown(ver.content_markdown || contractHtmlToMarkdown(nextHtml));
    setContentHtml(nextHtml);
    if (ver.structured_data) {
      setStructuredData({ ...DEFAULT_CONTRACT_STRUCTURED_DATA, ...ver.structured_data });
    }
    if (ver.styling_config) {
      setStyling({ ...DEFAULT_CONTRACT_STYLING, ...ver.styling_config });
    }
    editorRef.current?.setHtmlContent(nextHtml);
    setHasEditedTemplate(true);
    setAutoSaveStatus("dirty");
    setIsVersionsOpen(false);
    toast.success(`Versão v${ver.version_number} restaurada!`);
  };

  // AI Assistant handler (preserves existing Edge Function + adds confirmation before replacing)
  const handleSendAiPrompt = async (
    customPrompt?: string,
    overrideType?: ContractType,
    forceGenerate = false,
  ) => {
    const promptText = (customPrompt ?? aiPromptInput).trim();
    if (!promptText || isAiGenerating) return;

    const effectiveType = overrideType || contractType;
    if (overrideType) setContractType(overrideType);
    if (!customPrompt) setAiPromptInput("");

    const userMsg: ContractChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: promptText,
      timestamp: new Date().toISOString(),
    };
    const nextMessages = [...aiMessages, userMsg];
    setAiMessages(nextMessages);
    setIsAiGenerating(true);

    try {
      const { data, error } = await supabase.functions.invoke("ai-assistant", {
        body: {
          mode: "contract",
          prompt: promptText,
          history: aiMessages.slice(-14).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          contractType: effectiveType,
          currentMarkdown: markdown,
          forceGenerate,
          counterpartyName: counterpartyName.trim() || undefined,
          counterpartyNuit: counterpartyNuit.trim() || undefined,
          counterpartyEmail: counterpartyEmail.trim() || undefined,
          counterpartyPhone: counterpartyPhone.trim() || undefined,
          counterpartyAddress: counterpartyAddress.trim() || undefined,
          companyContext: {
            name: company?.name,
            nuit: company?.nuit,
            address: company?.address,
            city: company?.city,
            province: company?.province,
            phone: company?.phone,
            email: company?.email,
          },
        },
      });

      if (error) {
        let details = error.message || "Falha ao comunicar com a IA Jurídica.";
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === "function") {
          try {
            const parsed = await ctx.json();
            if (parsed?.error) details = String(parsed.error);
          } catch {
            // ignore non-json
          }
        }
        throw new Error(details);
      }

      if (data?.error) {
        throw new Error(String(data.error));
      }

      const isReady = data?.ready !== false;
      setIsInterviewPending(!isReady);

      const replyText =
        typeof data?.reply === "string" && data.reply.trim()
          ? data.reply
          : isReady
            ? "Proposta de redação preparada com base na legislação moçambicana."
            : "Responda às questões acima para refinar o contrato.";

      if (isReady && data?.markdown && typeof data.markdown === "string" && data.markdown.trim()) {
        if (hasEditedTemplate) {
          // Ask explicit user confirmation before overwriting existing content
          setPendingAiReplacement({
            markdown: data.markdown,
            title:
              typeof data?.title === "string" && data.title.trim() ? data.title.trim() : undefined,
            reply: replyText,
          });
        } else {
          const nextTitle =
            typeof data?.title === "string" && data.title.trim() ? data.title.trim() : title;
          const nextHtml = markdownToContractHtml(data.markdown, nextTitle);
          setTitle(nextTitle);
          setMarkdown(data.markdown);
          setContentHtml(nextHtml);
          editorRef.current?.setHtmlContent(nextHtml);
          setHasEditedTemplate(true);
          setAutoSaveStatus("dirty");
          toast.success("Contrato redigido pela IA e aplicado na folha A4!");
        }
      }

      setAiMessages([
        ...nextMessages,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Erro ao processar o pedido com a IA.";
      toast.error(errMsg);
      setAiMessages([
        ...nextMessages,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Não foi possível processar esta etapa (${errMsg}). Tente novamente.`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleConfirmAiReplacement = async () => {
    if (!pendingAiReplacement) return;
    if (activeContractId) {
      await createVersionSnapshot(activeContractId, "Antes de aplicar sugestão IA");
    }
    const nextTitle = pendingAiReplacement.title || title;
    const nextHtml = markdownToContractHtml(pendingAiReplacement.markdown, nextTitle);
    setTitle(nextTitle);
    setMarkdown(pendingAiReplacement.markdown);
    setContentHtml(nextHtml);
    editorRef.current?.setHtmlContent(nextHtml);
    setHasEditedTemplate(true);
    setAutoSaveStatus("dirty");
    setPendingAiReplacement(null);
    toast.success("Alterações da IA aplicadas no documento A4!");
  };

  // Export, Print & Email handlers (all preserved and synced with current editor markdown)
  const getExportPageElements = (): HTMLElement[] =>
    Array.from(document.querySelectorAll<HTMLElement>("#contract-export .pdf-page"));

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    const toastId = toast.loading("A preparar PDF vetorial...");
    try {
      const ok = await exportContractToVectorPdf({
        title,
        markdown,
        company,
        counterpartyName,
        counterpartyNuit,
        counterpartyAddress,
        city: structuredData.city || "Maputo",
        documentDate: structuredData.documentDate || undefined,
        includeSignatureStamp: structuredData.includeSignatureStamp !== false,
        filename: `${title || "contrato"}.pdf`,
      });
      toast.dismiss(toastId);
      if (ok) toast.success("PDF gerado com sucesso!");
      else toast.error("Não foi possível exportar o PDF.");
    } catch (err) {
      toast.dismiss(toastId);
      toast.error(err instanceof Error ? err.message : "Erro ao exportar PDF.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadWord = async () => {
    setIsExportingDocx(true);
    const toastId = toast.loading("A construir documento Word (.docx)...");
    try {
      await exportContractToDocx({
        title,
        markdown,
        company,
        counterpartyName,
        counterpartyNuit,
        counterpartyAddress,
        city: structuredData.city || "Maputo",
        documentDate: structuredData.documentDate || undefined,
        includeSignatureStamp: structuredData.includeSignatureStamp !== false,
        filename: `${title || "contrato"}.docx`,
      });
      toast.dismiss(toastId);
      toast.success("Documento Word (.docx) transferido!");
    } catch (err) {
      toast.dismiss(toastId);
      toast.error(err instanceof Error ? err.message : "Erro ao gerar Word.");
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handlePrint = () => {
    const pages = getExportPageElements();
    if (pages.length === 0) {
      toast.error("Documento não disponível para impressão.");
      return;
    }
    void printPagesElements(pages, title || "Contrato");
  };

  const executeEmailSend = async (targetEmail: string, customMessage?: string) => {
    const pages = getExportPageElements();
    setIsSendingEmail(true);
    const toastId = toast.loading(`A enviar contrato em PDF para ${targetEmail}...`);
    try {
      const res = await sendDocumentByEmail({
        pageElements: pages,
        vectorContractOptions: {
          title,
          markdown,
          company,
          counterpartyName,
          counterpartyNuit,
          counterpartyAddress,
          city: structuredData.city || "Maputo",
          documentDate: structuredData.documentDate || undefined,
          includeSignatureStamp: structuredData.includeSignatureStamp !== false,
          filename: `${title || "contrato"}.pdf`,
        },
        toEmail: targetEmail,
        toName: counterpartyName || "Prezado(a) Outorgante",
        documentType: "Contrato",
        documentNumber: title,
        subject: `${title} — ${company?.name || "FatureAqui"}`,
        message: customMessage,
        companyName: company?.name || undefined,
        companyEmail: company?.email || undefined,
        companyPhone: company?.phone || undefined,
        companyLogoUrl: company?.logo_url || undefined,
        filename: `${title || "contrato"}.pdf`,
      });
      toast.dismiss(toastId);
      if (!res.success) {
        toast.error(res.error || "Erro ao enviar contrato por email.");
        return;
      }
      toast.success(`Contrato enviado para ${res.sentTo || targetEmail}!`);
      setIsEmailPromptOpen(false);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleSendEmailClick = () => {
    const clean = counterpartyEmail.trim();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      void executeEmailSend(clean);
    } else {
      setIsEmailPromptOpen(true);
    }
  };

  if (isLoadingPlan) {
    return (
      <div className="min-h-screen bg-background">
        <Topbar title="Contratos & Acordos (IA)" subtitle="A carregar estúdio jurídico..." />
        <div className="flex items-center justify-center py-28">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  if (!hasBusinessAccess) {
    return (
      <div className="min-h-screen bg-background pb-16">
        <Topbar
          title="Contratos & Acordos (IA)"
          subtitle="Recurso exclusivo do Plano Business"
        />
        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
          <div className="rounded-3xl border border-amber-300/60 bg-card p-8 sm:p-10 shadow-soft text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <Crown className="h-8 w-8" />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 mb-4">
              <Sparkles className="h-3.5 w-3.5" />
              Exclusivo Plano Business · {formatMzn(businessPrice)}/mês
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-foreground">
              Estúdio Profissional de Contratos Jurídicos com IA
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground leading-relaxed">
              Crie, edite diretamente sobre folhas A4, faça gestão de versões e exporte contratos jurídicos em{" "}
              <strong>PDF 4K</strong> e <strong>Word (.docx)</strong> adaptados à legislação moçambicana — incluído no{" "}
              <strong>Plano Business</strong>.
            </p>
            <div className="mt-8 flex justify-center">
              <Link
                to="/painel/assinatura"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-8 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 transition"
              >
                <Crown className="h-4 w-4" />
                Ativar Plano Business Agora
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden">
      {/* Compact Topbar (hidden in focus mode or when studio top menu is collapsed) */}
      {!isFocusMode && !isHeaderMenuCollapsed && (
        <Topbar
          title="Contratos & Acordos (IA)"
          subtitle="Estúdio A4 Profissional · Edição Direta · Legislação Moçambicana"
        />
      )}

      {/* Collapsible Studio Toolbar */}
      {isHeaderMenuCollapsed ? (
        <div className="shrink-0 border-b border-border bg-card px-3 py-1.5 flex items-center justify-between gap-2 shadow-2xs z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate text-xs font-bold text-foreground">{title}</span>
            <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              {autoSaveStatus === "saving" ? "A guardar..." : lastSavedAt ? `Guardado ${lastSavedAt}` : "Guardado"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background px-1 py-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(MIN_CONTRACT_ZOOM, Number((z - 0.08).toFixed(2))))}
                className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-muted"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(DEFAULT_CONTRACT_ZOOM)}
                className="min-w-[34px] text-center text-[11px] font-bold tabular"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(MAX_CONTRACT_ZOOM, Number((z + 0.08).toFixed(2))))}
                className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-muted"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-bold text-primary-foreground"
            >
              <Download className="h-3 w-3" /> PDF
            </button>
            <button
              type="button"
              onClick={() => setIsHeaderMenuCollapsed(false)}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted transition"
              title="Expandir menu superior"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Mostrar menu</span>
            </button>
          </div>
        </div>
      ) : (
      <div className="shrink-0 border-b border-border bg-card px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs z-10">
        {/* Left: Saved Contracts + New + Inline Editable Title + AutoSave status */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsHistoryOpen((v) => !v)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition",
              isHistoryOpen
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-foreground hover:bg-muted",
            )}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Guardados ({savedContracts.length})</span>
          </button>

          <button
            type="button"
            onClick={resetForNewContract}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted transition"
            title="Criar novo contrato"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Novo</span>
          </button>

          <div className="hidden md:block h-4 w-px bg-border" />

          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setAutoSaveStatus("dirty");
            }}
            className="h-8 w-44 sm:w-56 rounded-lg border border-transparent hover:border-border focus:border-primary bg-transparent px-2 text-xs font-bold text-foreground focus:bg-background focus:outline-none truncate"
            title="Clique para renomear o contrato"
          />

          {/* Auto-Save Status Pill */}
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
              autoSaveStatus === "saving"
                ? "bg-blue-500/10 text-blue-700"
                : autoSaveStatus === "error"
                  ? "bg-destructive/10 text-destructive"
                  : autoSaveStatus === "dirty"
                    ? "bg-amber-500/15 text-amber-700"
                    : "bg-emerald-500/12 text-emerald-700",
            )}
          >
            {autoSaveStatus === "saving" ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" /> A guardar...
              </>
            ) : autoSaveStatus === "error" ? (
              <>
                <CloudOff className="h-3 w-3" /> Erro ao guardar
              </>
            ) : autoSaveStatus === "dirty" ? (
              <>Por guardar</>
            ) : (
              <>
                <CloudCheck className="h-3 w-3" /> {lastSavedAt ? `Guardado ${lastSavedAt}` : "Guardado"}
              </>
            )}
          </span>
        </div>

        {/* Center: Undo/Redo + Zoom (Default 61%) + Find + Focus Mode */}
        <div className="flex items-center gap-1.5">
          <div className="hidden lg:flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => editorRef.current?.undo()}
              disabled={!canUndo}
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35"
              title="Desfazer"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editorRef.current?.redo()}
              disabled={!canRedo}
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35"
              title="Refazer"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editorRef.current?.openFindBar()}
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Localizar e Substituir"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Zoom Control — Default 61% */}
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background px-1.5 py-0.5">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(MIN_CONTRACT_ZOOM, Number((z - 0.08).toFixed(2))))
              }
              className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Reduzir zoom"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(DEFAULT_CONTRACT_ZOOM)}
              className="min-w-[40px] text-center text-xs font-bold tabular text-foreground hover:text-primary"
              title="Repor zoom padrão (61%)"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(MAX_CONTRACT_ZOOM, Number((z + 0.08).toFixed(2))))
              }
              className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Aumentar zoom"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsFocusMode((v) => !v)}
            className={cn(
              "inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition",
              isFocusMode
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-muted-foreground hover:text-foreground",
            )}
            title={isFocusMode ? "Sair do Modo Foco" : "Modo de Concentração (Foco)"}
          >
            {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{isFocusMode ? "Sair Foco" : "Foco"}</span>
          </button>
        </div>

        {/* Right: Versions, IA, Preview, Save, Email, Print, Word, PDF, Finalize */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsVersionsOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted transition"
            title="Histórico de versões"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Versões</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsFocusMode(false);
              setRightTab("ai");
              setMobilePanel("right");
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/30 bg-primary/8 px-2.5 text-xs font-bold text-primary hover:bg-primary/15 transition"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>IA</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExportPreviewOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted transition"
            title="Pré-visualização A4 final antes de exportar"
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Pré-ver</span>
          </button>

          <button
            type="button"
            onClick={() => saveContractMutation.mutate({ targetStatus: status })}
            disabled={saveContractMutation.isPending}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
          >
            {saveContractMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Guardar</span>
          </button>

          <button
            type="button"
            onClick={handleSendEmailClick}
            disabled={isSendingEmail}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-foreground hover:bg-muted transition disabled:opacity-50"
            title="Enviar por Email"
          >
            {isSendingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-foreground hover:bg-muted transition"
            title="Imprimir"
          >
            <Printer className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadWord}
            disabled={isExportingDocx}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-600/30 bg-blue-600/10 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-600/20 transition disabled:opacity-50"
          >
            {isExportingDocx ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">Word</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 transition disabled:opacity-50"
          >
            {isExportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>PDF</span>
          </button>

          {status !== "finalizado" && (
            <button
              type="button"
              onClick={() =>
                saveContractMutation.mutate({
                  targetStatus: "finalizado",
                  snapshotLabel: "Contrato Finalizado",
                })
              }
              disabled={saveContractMutation.isPending}
              className="hidden sm:inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
              title="Marcar contrato como finalizado e gravar versão"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Finalizar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsHeaderMenuCollapsed(true)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition"
            title="Recolher menu superior para ambiente mais limpo"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Recolher</span>
          </button>
        </div>
      </div>
      )}

      {/* Saved Contracts Drawer */}
      {isHistoryOpen && (
        <div className="shrink-0 border-b border-border bg-card px-4 py-3 shadow-sm max-h-56 overflow-y-auto">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              Contratos Guardados ({savedContracts.length})
            </h3>
            <button
              type="button"
              onClick={() => setIsHistoryOpen(false)}
              className="rounded-full p-1 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {isLoadingContracts ? (
            <div className="py-4 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          ) : savedContracts.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              Ainda não guardou nenhum contrato. Edite na folha A4 e clique em Guardar.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {savedContracts.map((c) => (
                <div
                  key={c.id}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-xl border p-2.5 transition",
                    activeContractId === c.id
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-muted/40",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => loadContractIntoEditor(c)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-bold text-foreground">{c.title}</div>
                    <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                      {c.counterparty_name || "Sem outorgante"} ·{" "}
                      {new Date(c.updated_at).toLocaleDateString("pt-PT")}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteContractMutation.mutate(c.id)}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title="Apagar contrato"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mobile / Tablet Panel Switcher */}
      <div className="shrink-0 flex xl:hidden border-b border-border bg-muted/30 p-1 gap-1">
        {(
          [
            { id: "left", label: "Estrutura & Estilo" },
            { id: "center", label: "Documento A4" },
            { id: "right", label: "Dados & IA" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePanel(tab.id)}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-xs font-bold transition",
              mobilePanel === tab.id
                ? "bg-card text-primary shadow-xs"
                : "text-muted-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* MAIN 3-PANEL STUDIO WORKSPACE (DesignPaypa inspired) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT PANEL: Structure, Templates, Page Navigator & Styling */}
        {!isFocusMode && (
          <div
            className={cn(
              "w-full xl:w-[260px] shrink-0 h-full min-h-0",
              mobilePanel === "left" ? "block" : "hidden xl:block",
            )}
          >
            <ContractLeftNavigator
              company={company || null}
              contractType={contractType}
              contractTypeOptions={CONTRACT_TYPE_OPTIONS}
              onSelectContractType={(t) => {
                setContractType(t);
                setAutoSaveStatus("dirty");
              }}
              clauses={clauses}
              onJumpToClause={(idx) => {
                setMobilePanel("center");
                editorRef.current?.jumpToClauseIndex(idx);
              }}
              onAddNewClause={() => {
                setMobilePanel("center");
                editorRef.current?.insertNewClause();
              }}
              pageCount={pageCount}
              activePage={activePage}
              onJumpToPage={(p) => {
                setMobilePanel("center");
                editorRef.current?.jumpToPageNumber(p);
              }}
              styling={styling}
              onChangeStyling={(next) => {
                setStyling(next);
                setAutoSaveStatus("dirty");
              }}
              customTemplates={customTemplates}
              onApplyCustomTemplate={handleApplyCustomTemplate}
              onSaveAsCustomTemplate={() => void handleSaveAsCustomTemplate()}
              onDeleteCustomTemplate={(id) => void handleDeleteCustomTemplate(id)}
            />
          </div>
        )}

        {/* CENTER PANEL: Rich Toolbar + Directly Editable A4 Canvas (Default 61% zoom) */}
        <div
          className={cn(
            "flex-1 min-w-0 h-full min-h-0",
            mobilePanel === "center" ? "block" : "hidden xl:block",
          )}
        >
          <ContractA4Editor
            ref={editorRef}
            initialHtml={contentHtml}
            company={company || null}
            title={title}
            counterpartyName={counterpartyName}
            counterpartyNuit={counterpartyNuit}
            structuredData={structuredData}
            styling={styling}
            zoom={zoom}
            onChangeHtml={handleHtmlChange}
            onSelectionTextChange={setSelectedEditorText}
            onPageMetricsChange={(total, current) => {
              setPageCount(total);
              setActivePage(current);
            }}
            onCanUndoRedoChange={(u, r) => {
              setCanUndo(u);
              setCanRedo(r);
            }}
          />
        </div>

        {/* RIGHT PANEL: 8 Structured Data Sections + Legal AI Assistant */}
        {!isFocusMode && (
          <div
            className={cn(
              "w-full xl:w-[340px] shrink-0 h-full min-h-0",
              mobilePanel === "right" ? "block" : "hidden xl:block",
            )}
          >
            <ContractRightInspector
              activeTab={rightTab}
              onChangeTab={setRightTab}
              title={title}
              onChangeTitle={(v) => {
                setTitle(v);
                setAutoSaveStatus("dirty");
              }}
              contractType={contractType}
              onChangeContractType={(v) => {
                setContractType(v);
                setAutoSaveStatus("dirty");
              }}
              contractTypeOptions={CONTRACT_TYPE_OPTIONS}
              status={status}
              onChangeStatus={(v) => {
                setStatus(v);
                setAutoSaveStatus("dirty");
              }}
              clients={clients}
              selectedClientId={selectedClientId}
              onSelectClient={handleSelectClient}
              counterpartyName={counterpartyName}
              onChangeCounterpartyName={(v) => {
                setCounterpartyName(v);
                setAutoSaveStatus("dirty");
              }}
              counterpartyNuit={counterpartyNuit}
              onChangeCounterpartyNuit={(v) => {
                setCounterpartyNuit(v);
                setAutoSaveStatus("dirty");
              }}
              counterpartyEmail={counterpartyEmail}
              onChangeCounterpartyEmail={(v) => {
                setCounterpartyEmail(v);
                setAutoSaveStatus("dirty");
              }}
              counterpartyPhone={counterpartyPhone}
              onChangeCounterpartyPhone={(v) => {
                setCounterpartyPhone(v);
                setAutoSaveStatus("dirty");
              }}
              counterpartyAddress={counterpartyAddress}
              onChangeCounterpartyAddress={(v) => {
                setCounterpartyAddress(v);
                setAutoSaveStatus("dirty");
              }}
              structuredData={structuredData}
              onChangeStructuredData={(next) => {
                setStructuredData(next);
                setAutoSaveStatus("dirty");
              }}
              hasCompanySignature={Boolean(company?.signature_url)}
              onApplyStructuredDataToDoc={handleApplyStructuredDataToDoc}
              aiMessages={aiMessages}
              aiPromptInput={aiPromptInput}
              onChangeAiPromptInput={setAiPromptInput}
              isAiGenerating={isAiGenerating}
              isInterviewPending={isInterviewPending}
              selectedEditorText={selectedEditorText}
              pendingAiReplacement={pendingAiReplacement}
              onConfirmAiReplacement={() => void handleConfirmAiReplacement()}
              onDismissAiReplacement={() => setPendingAiReplacement(null)}
              onSendAiPrompt={(p, t, f) => void handleSendAiPrompt(p, t, f)}
            />
          </div>
        )}
      </div>

      {/* Pre-Export Official Multi-Page A4 Preview Modal */}
      {isExportPreviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex w-full max-w-4xl h-[90vh] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">
                  Pré-visualização Oficial Antes da Exportação
                </h3>
                <p className="text-xs text-muted-foreground">
                  Verifique a paginação A4 final antes de transferir em PDF 4K ou Word (.docx)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadWord}
                  disabled={isExportingDocx}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-600/30 bg-blue-600/10 px-3 text-xs font-bold text-blue-700"
                >
                  <FileText className="h-3.5 w-3.5" /> Word (.docx)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"
                >
                  <Download className="h-3.5 w-3.5" /> PDF 4K
                </button>
                <button
                  type="button"
                  onClick={() => setIsExportPreviewOpen(false)}
                  className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-200/80 p-6 flex justify-center">
              <ContractDocumentPreview
                idPrefix="contract-modal-preview"
                company={company || null}
                title={title}
                markdown={markdown}
                counterpartyName={counterpartyName}
                counterpartyNuit={counterpartyNuit}
                counterpartyAddress={counterpartyAddress}
                city={structuredData.city || "Maputo"}
                documentDate={structuredData.documentDate || undefined}
                includeSignatureStamp={structuredData.includeSignatureStamp !== false}
                scale={0.78}
              />
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      <ContractVersionsModal
        isOpen={isVersionsOpen}
        onClose={() => setIsVersionsOpen(false)}
        versions={versions}
        isLoading={isLoadingVersions}
        onRestoreVersion={handleRestoreVersion}
        onCreateManualSnapshot={() => snapshotMutation.mutate()}
        isCreatingSnapshot={snapshotMutation.isPending}
      />

      {/* Offscreen 1:1 Unscaled Container for Print & Email Capture */}
      <div
        id="contract-export-container"
        style={{
          position: "fixed",
          left: "-9999px",
          top: 0,
          width: "794px",
          background: "#ffffff",
          zIndex: -999,
          pointerEvents: "none",
        }}
        aria-hidden="true"
      >
        <ContractDocumentPreview
          idPrefix="contract-export"
          company={company || null}
          title={title}
          markdown={markdown}
          counterpartyName={counterpartyName}
          counterpartyNuit={counterpartyNuit}
          counterpartyAddress={counterpartyAddress}
          city={structuredData.city || "Maputo"}
          documentDate={structuredData.documentDate || undefined}
          includeSignatureStamp={structuredData.includeSignatureStamp !== false}
          isExportMode
          scale={1}
        />
      </div>

      <EmailPromptModal
        isOpen={isEmailPromptOpen}
        onClose={() => setIsEmailPromptOpen(false)}
        onConfirm={executeEmailSend}
        initialEmail={counterpartyEmail}
        recipientName={counterpartyName || undefined}
        documentLabel={title}
        isSending={isSendingEmail}
      />
    </div>
  );
}

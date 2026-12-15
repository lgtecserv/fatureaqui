import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect } from "react";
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
  Send,
  Loader2,
  Lock,
  Crown,
  CheckCircle2,
  FolderOpen,
  Scale,
  Edit3,
  Bot,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  FileCheck2,
  X,
} from "lucide-react";
import type {
  Contract,
  ContractChatMessage,
  ContractStatus,
  ContractType,
} from "@/types";

interface ClientOption {
  id: string;
  name: string;
  nuit: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
}
import { ContractDocumentPreview } from "@/components/contract-document-preview";
import { printPagesElements } from "@/lib/pdf-export";
import {
  exportContractToDocx,
  exportContractToVectorPdf,
  parseContractMarkdown,
  paginateContractBlocks,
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

const QUICK_AI_PROMPTS: Array<{
  title: string;
  contractType: ContractType;
  prompt: string;
}> = [
  {
    title: "Trabalho a Prazo Certo",
    contractType: "trabalho_prazo_certo",
    prompt:
      "Quero elaborar um Contrato de Trabalho a Prazo Certo ao abrigo da Lei n.º 13/2023 de Moçambique. Faça-me as perguntas essenciais (identificação do trabalhador, cargo, justificação do prazo certo, duração, salário em MT, subsídios, horário e condições) para redigir um contrato completo e bem detalhado por extenso.",
  },
  {
    title: "Prestação de Serviços",
    contractType: "prestacao_servicos",
    prompt:
      "Preciso de um Contrato de Prestação de Serviços em Moçambique. Entreviste-me recolhendo todos os dados necessários (prestador, escopo e entregáveis, SLA, prazos, honorários em MT, impostos/retenção, garantias e confidencialidade) antes de redigir as cláusulas extensas.",
  },
  {
    title: "Arrendamento",
    contractType: "arrendamento",
    prompt:
      "Preciso celebrar um Contrato de Arrendamento em Moçambique. Faça-me primeiro todas as perguntas necessárias sobre as partes, identificação do imóvel, finalidade, renda em MT, caução, duração, conservação e despesas.",
  },
  {
    title: "Fornecimento / NDA",
    contractType: "fornecimento",
    prompt:
      "Quero elaborar um contrato comercial de Fornecimento ou Confidencialidade (NDA) sujeito às leis de Moçambique. Pergunte-me os detalhes específicos antes de montar o texto integral.",
  },
];

function buildStarterContractMarkdown(
  companyName: string,
  companyNuit?: string | null,
  companyAddress?: string | null,
  counterpartyName?: string,
  counterpartyNuit?: string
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

function ContratosPage() {
  const { user } = useAuth();
  const { hasBusinessAccess, businessPrice, isLoading: isLoadingPlan, company } = useProPlan();
  const queryClient = useQueryClient();

  // Active contract editor state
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
  const [city, setCity] = useState("Maputo");
  const [includeSignatureStamp, setIncludeSignatureStamp] = useState(true);
  const [markdown, setMarkdown] = useState<string>(() =>
    buildStarterContractMarkdown("Empresa", "", "")
  );
  const [hasEditedTemplate, setHasEditedTemplate] = useState(false);

  // UI state
  const [activeTab, setActiveTab] = useState<"ai" | "editor">("ai");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [previewScale, setPreviewScale] = useState(0.72);
  const [aiMessages, setAiMessages] = useState<ContractChatMessage[]>([
    {
      id: "welcome-1",
      role: "assistant",
      content:
        "Olá! Sou o seu Advogado Empresarial especializado na legislação de Moçambique (Lei do Trabalho n.º 13/2023, Código Comercial, Código Civil e normas da AT). Diga-me que contrato precisa de celebrar — eu vou fazer-lhe todas as perguntas essenciais sobre partes, valores, prazos e condições específicas para depois redigir um contrato extenso, rigoroso e completo ponto por ponto.",
      timestamp: new Date().toISOString(),
    },
  ]);
  const [aiPromptInput, setAiPromptInput] = useState("");
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [isInterviewPending, setIsInterviewPending] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingDocx, setIsExportingDocx] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isEmailPromptOpen, setIsEmailPromptOpen] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Sync company info into initial starter template before user customizes it
  useEffect(() => {
    if (company && !activeContractId && !hasEditedTemplate) {
      setMarkdown(
        buildStarterContractMarkdown(
          company.name,
          company.nuit,
          company.address,
          counterpartyName,
          counterpartyNuit
        )
      );
    }
  }, [company, activeContractId, hasEditedTemplate, counterpartyName, counterpartyNuit]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [aiMessages, isAiGenerating]);

  // Pre-fill employment contract details when opened from RH Collaborator drawer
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
      setActiveTab("ai");
    } catch {
      // Ignore malformed sessionStorage payload
    }
  }, []);

  // Fetch company clients for quick counterparty autofill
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

  // Fetch saved contracts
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

  const pageCount = useMemo(() => {
    const blocks = parseContractMarkdown(markdown, title);
    return paginateContractBlocks(blocks).length;
  }, [markdown, title]);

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
    }
  };

  const resetForNewContract = () => {
    setActiveContractId(null);
    setTitle("Contrato de Prestação de Serviços");
    setContractType("prestacao_servicos");
    setStatus("rascunho");
    setSelectedClientId("");
    setCounterpartyName("");
    setCounterpartyNuit("");
    setCounterpartyEmail("");
    setCounterpartyPhone("");
    setCounterpartyAddress("");
    setHasEditedTemplate(false);
    setMarkdown(
      buildStarterContractMarkdown(
        company?.name || "Empresa",
        company?.nuit,
        company?.address
      )
    );
    setAiMessages([
      {
        id: `msg-${Date.now()}`,
        role: "assistant",
        content:
          "Novo contrato iniciado! Descreva o que necessita (ex.: tipo de contrato, prazos, valores em MT, obrigações especiais) ou escolha um dos modelos rápidos acima.",
        timestamp: new Date().toISOString(),
      },
    ]);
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
    setMarkdown(c.content_markdown || "");
    setHasEditedTemplate(true);
    if (Array.isArray(c.ai_messages) && c.ai_messages.length > 0) {
      setAiMessages(c.ai_messages);
    } else {
      setAiMessages([
        {
          id: `loaded-${c.id}`,
          role: "assistant",
          content: `Contrato "${c.title}" carregado. Pode pedir alterações ou cláusulas adicionais aqui pelo chat ou ajustar o texto manualmente no separador Editor Manual.`,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
    setIsHistoryOpen(false);
  };

  const saveContractMutation = useMutation({
    mutationFn: async (targetStatus?: ContractStatus) => {
      if (!company?.id || !user) throw new Error("Empresa não carregada.");
      const finalStatus = targetStatus || status;
      const payload = {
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

      if (activeContractId) {
        const { data, error } = await supabase
          .from("contracts")
          .update(payload)
          .eq("id", activeContractId)
          .select()
          .single();
        if (error) throw error;
        return data as Contract;
      } else {
        const { data, error } = await supabase
          .from("contracts")
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        return data as Contract;
      }
    },
    onSuccess: (saved) => {
      setActiveContractId(saved.id);
      setStatus(saved.status);
      queryClient.invalidateQueries({ queryKey: ["contracts", company?.id] });
      toast.success("Contrato guardado com sucesso!");
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Erro ao guardar contrato.";
      toast.error(msg);
    },
  });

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
      const msg = err instanceof Error ? err.message : "Erro ao remover contrato.";
      toast.error(msg);
    },
  });

  const handleSendAiPrompt = async (
    customPrompt?: string,
    overrideType?: ContractType,
    forceGenerate = false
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
          currentMarkdown: hasEditedTemplate ? markdown : undefined,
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
            // ignore non-json error response
          }
        }
        throw new Error(details);
      }

      if (data?.error) {
        throw new Error(String(data.error));
      }

      const isReady = data?.ready !== false;
      setIsInterviewPending(!isReady);

      if (isReady && data?.markdown && typeof data.markdown === "string" && data.markdown.trim()) {
        setMarkdown(data.markdown);
        setHasEditedTemplate(true);
      }
      if (isReady && data?.title && typeof data.title === "string" && data.title.trim()) {
        setTitle(data.title);
      }

      const replyText =
        typeof data?.reply === "string" && data.reply.trim()
          ? data.reply
          : isReady
            ? "O contrato foi redigido por extenso e actualizado na pré-visualização com conformidade jurídica moçambicana."
            : "Preciso que responda às questões acima para elaborar o contrato com todos os pormenores necessários.";

      setAiMessages([
        ...nextMessages,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
        },
      ]);

      if (isReady) {
        toast.success("Contrato redigido por extenso pela IA!");
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Erro ao processar o pedido com a IA.";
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

  const getExportPageElements = (): HTMLElement[] => {
    return Array.from(document.querySelectorAll<HTMLElement>("#contract-export .pdf-page"));
  };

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
        city,
        includeSignatureStamp,
        filename: `${title || "contrato"}.pdf`,
      });
      toast.dismiss(toastId);
      if (ok) {
        toast.success("PDF gerado instantaneamente!");
      } else {
        toast.error("Não foi possível exportar o PDF.");
      }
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
        city,
        includeSignatureStamp,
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
          city,
          includeSignatureStamp,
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
        <Topbar title="Contratos & Acordos (IA)" subtitle="A carregar ambiente jurídico..." />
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
              Elabore Contratos Jurídicos Completos com IA
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground leading-relaxed">
              A criação de contratos jurídicos com IA (Lei do Trabalho n.º 13/2023, prestação de serviços, fornecimento,
              arrendamento e NDA adaptados a Moçambique, com logotipo e exportação <strong>PDF 4K</strong> / <strong>Word</strong>) está incluída exclusivamente no <strong>Plano Business</strong>.
            </p>

            <div className="mt-8 grid gap-4 text-left sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Scale className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Legislação Moçambicana</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  IA treinada na Lei do Trabalho n.º 13/2023, Código Comercial e normas fiscais da AT.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <FileSignature className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">Multi-Página & Logotipo</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Documentos estruturados automaticamente com cabeçalho oficial, Times New Roman e assinaturas.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Download className="h-5 w-5 text-primary mb-2" />
                <h3 className="text-sm font-bold text-foreground">PDF 4K, Word & Email</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Descarregue em PDF de ultra-definição, edite em Microsoft Word ou envie por email.
                </p>
              </div>
            </div>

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
    <div className="min-h-screen bg-background pb-16">
      <Topbar
        title="Contratos & Acordos (IA)"
        subtitle="Assistente jurídico moçambicano · Multi-página · Times New Roman & Justificado"
      />

      <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 space-y-5">
        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsHistoryOpen(!isHistoryOpen)}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition",
                isHistoryOpen
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-foreground hover:bg-muted"
              )}
            >
              <FolderOpen className="h-4 w-4" />
              <span>Guardados ({savedContracts.length})</span>
            </button>

            <button
              type="button"
              onClick={resetForNewContract}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted transition"
            >
              <Plus className="h-4 w-4" />
              <span>Novo Contrato</span>
            </button>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                status === "finalizado"
                  ? "bg-emerald-500/15 text-emerald-700"
                  : "bg-amber-500/15 text-amber-700"
              )}
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              {status === "finalizado" ? "Finalizado" : "Rascunho"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => saveContractMutation.mutate(status)}
              disabled={saveContractMutation.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
            >
              {saveContractMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Guardar</span>
            </button>

            <button
              type="button"
              onClick={handleSendEmailClick}
              disabled={isSendingEmail}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
            >
              {isSendingEmail ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Email</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted transition"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Imprimir</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadWord}
              disabled={isExportingDocx}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-600/30 bg-blue-600/10 px-3.5 text-xs font-bold text-blue-700 hover:bg-blue-600/20 transition disabled:opacity-50"
            >
              {isExportingDocx ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              <span>Word (.docx)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 transition disabled:opacity-50"
            >
              {isExportingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>PDF 4K</span>
            </button>
          </div>
        </div>

        {/* Saved Contracts Drawer */}
        {isHistoryOpen && (
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft animate-in fade-in duration-150">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">Contratos Guardados</h3>
              <button
                type="button"
                onClick={() => setIsHistoryOpen(false)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isLoadingContracts ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : savedContracts.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Ainda não guardou nenhum contrato. Crie ou peça à IA e clique em &ldquo;Guardar&rdquo;.
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {savedContracts.map((c) => (
                  <div
                    key={c.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border p-3 transition",
                      activeContractId === c.id
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background hover:bg-muted/40"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => loadContractIntoEditor(c)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-bold text-foreground">{c.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {c.counterparty_name || "Sem outorgante"} ·{" "}
                        {new Date(c.updated_at).toLocaleDateString("pt-PT")}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteContractMutation.mutate(c.id)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition"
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

        {/* Main Workspace Split */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* LEFT: Metadata + AI Legal Chat / Manual Editor */}
          <div className="lg:col-span-6 space-y-5">
            {/* Parties & Contract Configuration */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Scale className="h-4 w-4 text-primary" />
                  Dados do Contrato e Segunda Outorgante
                </h2>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ContractStatus)}
                  className="rounded-lg border border-input bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
                >
                  <option value="rascunho">Rascunho</option>
                  <option value="finalizado">Finalizado</option>
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Título do Contrato
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Contrato de Prestação de Serviços"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Tipo Jurídico (Moçambique)
                  </label>
                  <select
                    value={contractType}
                    onChange={(e) => setContractType(e.target.value as ContractType)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  >
                    {CONTRACT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Associar Cliente Registado (Opcional)
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => handleSelectClient(e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  >
                    <option value="">-- Digitar manualmente --</option>
                    {clients.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.name}
                        {cl.nuit ? ` (${cl.nuit})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Segunda Outorgante (Nome / Empresa)
                  </label>
                  <input
                    type="text"
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder="Nome completo ou empresa"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    NUIT ou BI da Segunda Outorgante
                  </label>
                  <input
                    type="text"
                    value={counterpartyNuit}
                    onChange={(e) => setCounterpartyNuit(e.target.value)}
                    placeholder="Ex.: 400123456"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Email da Segunda Outorgante
                  </label>
                  <input
                    type="email"
                    value={counterpartyEmail}
                    onChange={(e) => setCounterpartyEmail(e.target.value)}
                    placeholder="email@contraparte.co.mz"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Cidade da Assinatura
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Maputo"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>
              </div>

              {company?.signature_url && (
                <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={includeSignatureStamp}
                    onChange={(e) => setIncludeSignatureStamp(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  <span>Incluir assinatura / carimbo digital da empresa no bloco final</span>
                </label>
              )}
            </div>

            {/* Dual Mode Workspace: AI Chat vs Manual Markdown Editor */}
            <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
              <div className="flex border-b border-border bg-muted/30 p-1.5 gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("ai")}
                  className={cn(
                    "flex-1 inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition",
                    activeTab === "ai"
                      ? "bg-card text-primary shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Bot className="h-4 w-4" />
                  <span>Assistente Jurídico IA (Moçambique)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("editor")}
                  className={cn(
                    "flex-1 inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition",
                    activeTab === "editor"
                      ? "bg-card text-primary shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Editor Manual do Texto</span>
                </button>
              </div>

              {activeTab === "ai" ? (
                <div className="flex flex-col h-[560px]">
                  {/* Quick Template Prompt Chips */}
                  <div className="border-b border-border bg-muted/20 px-4 py-2.5">
                    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Modelos Rápidos com Legislação de Moçambique
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_AI_PROMPTS.map((q) => (
                        <button
                          key={q.title}
                          type="button"
                          disabled={isAiGenerating}
                          onClick={() => void handleSendAiPrompt(q.prompt, q.contractType)}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/5 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 transition disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>{q.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Conversation History */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/10">
                    {aiMessages.map((msg, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          "flex",
                          msg.role === "user" ? "justify-end" : "justify-start"
                        )}
                      >
                        <div
                          className={cn(
                            "max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-xs whitespace-pre-wrap",
                            msg.role === "user"
                              ? "bg-primary text-primary-foreground rounded-br-sm"
                              : "bg-card border border-border text-foreground rounded-bl-sm"
                          )}
                        >
                          {msg.content}
                        </div>
                      </div>
                    ))}
                    {isAiGenerating && (
                      <div className="flex justify-start">
                        <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-xs">
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                          <span>A redigir cláusulas com base na legislação moçambicana...</span>
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Optional Interview Status Banner + Skip Button */}
                  {isInterviewPending && !isAiGenerating && (
                    <div className="border-t border-amber-500/25 bg-amber-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-amber-900 dark:text-amber-200">
                        Responda às perguntas acima ou avance já:
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleSendAiPrompt(
                            "Pode gerar já o contrato completo e bem desenvolvido por extenso com os dados que já tem até ao momento.",
                            undefined,
                            true
                          )
                        }
                        className="rounded-full bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-700 transition"
                      >
                        Gerar Contrato Mesmo Assim
                      </button>
                    </div>
                  )}

                  {/* Flexible Prompt Input */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendAiPrompt();
                    }}
                    className="border-t border-border bg-card p-3 flex items-end gap-2"
                  >
                    <textarea
                      rows={2}
                      value={aiPromptInput}
                      onChange={(e) => setAiPromptInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendAiPrompt();
                        }
                      }}
                      placeholder="Peça livremente: ex. 'Cria um contrato de trabalho a prazo certo para Técnico de TI com salário de 45.000 MT, 90 dias probatórios e cláusula de sigilo' ou peça alterações..."
                      disabled={isAiGenerating}
                      className="flex-1 rounded-xl border border-input bg-background px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={isAiGenerating || !aiPromptInput.trim()}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-soft hover:opacity-95 transition disabled:opacity-45"
                      title="Enviar instrução para IA"
                    >
                      {isAiGenerating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      Formatação: <code># Título</code> · <code>## Cláusula</code> ·{" "}
                      <code>**Negrito**</code> · <code>- Item</code>
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Sincronizado ao vivo
                    </span>
                  </div>
                  <textarea
                    rows={22}
                    value={markdown}
                    onChange={(e) => {
                      setMarkdown(e.target.value);
                      setHasEditedTemplate(true);
                    }}
                    className="w-full rounded-xl border border-input bg-background p-4 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                    placeholder="# CONTRATO..."
                  />
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Sticky Live Multi-Page A4 Contract Preview */}
          <div className="lg:col-span-6 lg:sticky lg:top-6">
            <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Pré-visualização A4 Oficial
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {pageCount} {pageCount === 1 ? "página" : "páginas"} · Logotipo automático ·
                    Times New Roman · Justificado
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewScale((s) => Math.max(0.45, Number((s - 0.08).toFixed(2))))}
                    className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground"
                    title="Reduzir zoom"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[44px] text-center text-xs font-semibold text-foreground">
                    {Math.round(previewScale * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewScale((s) => Math.min(1, Number((s + 0.08).toFixed(2))))}
                    className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground"
                    title="Aumentar zoom"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="max-h-[calc(100vh-190px)] overflow-auto bg-slate-200/70 p-4 sm:p-6 flex justify-center">
                <ContractDocumentPreview
                  idPrefix="contract-preview"
                  company={company || null}
                  title={title}
                  markdown={markdown}
                  counterpartyName={counterpartyName}
                  counterpartyNuit={counterpartyNuit}
                  counterpartyAddress={counterpartyAddress}
                  city={city}
                  includeSignatureStamp={includeSignatureStamp}
                  scale={previewScale}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Offscreen 1:1 Unscaled Container for 4K PDF, Print & Email Capture */}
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
          city={city}
          includeSignatureStamp={includeSignatureStamp}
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

import { useRef, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  FileSignature,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Wallet,
  Wand2,
  X,
} from "lucide-react";
import type {
  ContractChatMessage,
  ContractParty,
  ContractStatus,
  ContractStructuredData,
  ContractType,
} from "@/types";
import { cn } from "@/lib/utils";

export interface ClientOption {
  id: string;
  name: string;
  nuit: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
}

export interface PendingAiReplacement {
  markdown: string;
  title?: string;
  reply: string;
  isClauseOnly?: boolean;
}

interface ContractRightInspectorProps {
  activeTab: "data" | "ai";
  onChangeTab: (tab: "data" | "ai") => void;
  // Core contract fields
  title: string;
  onChangeTitle: (v: string) => void;
  contractType: ContractType;
  onChangeContractType: (v: ContractType) => void;
  contractTypeOptions: Array<{ value: ContractType; label: string; description: string }>;
  status: ContractStatus;
  onChangeStatus: (v: ContractStatus) => void;
  // Clients & Counterparty
  clients: ClientOption[];
  selectedClientId: string;
  onSelectClient: (clientId: string) => void;
  counterpartyName: string;
  onChangeCounterpartyName: (v: string) => void;
  counterpartyNuit: string;
  onChangeCounterpartyNuit: (v: string) => void;
  counterpartyEmail: string;
  onChangeCounterpartyEmail: (v: string) => void;
  counterpartyPhone: string;
  onChangeCounterpartyPhone: (v: string) => void;
  counterpartyAddress: string;
  onChangeCounterpartyAddress: (v: string) => void;
  // Structured 8 sections data
  structuredData: ContractStructuredData;
  onChangeStructuredData: (next: ContractStructuredData) => void;
  hasCompanySignature: boolean;
  onApplyStructuredDataToDoc: () => void;
  // AI Assistant
  aiMessages: ContractChatMessage[];
  aiPromptInput: string;
  onChangeAiPromptInput: (v: string) => void;
  isAiGenerating: boolean;
  isInterviewPending: boolean;
  selectedEditorText: string;
  pendingAiReplacement: PendingAiReplacement | null;
  onConfirmAiReplacement: () => void;
  onDismissAiReplacement: () => void;
  onSendAiPrompt: (customPrompt?: string, overrideType?: ContractType, forceGenerate?: boolean) => void;
}

const AI_QUICK_ACTIONS: Array<{
  id: string;
  label: string;
  buildPrompt: (selectedText: string) => string;
  forceGenerate?: boolean;
}> = [
  {
    id: "generate",
    label: "Gerar contrato",
    buildPrompt: () =>
      "Gere um contrato completo e rigoroso com base nos dados preenchidos, adaptado à legislação da República de Moçambique.",
    forceGenerate: true,
  },
  {
    id: "add_clause",
    label: "Adicionar cláusula",
    buildPrompt: () =>
      "Adicione uma nova cláusula bem redigida de proteção contratual, penalidades e resolução de litígios ao contrato atual, mantendo todas as cláusulas existentes intactas.",
    forceGenerate: true,
  },
  {
    id: "improve",
    label: "Melhorar texto",
    buildPrompt: (sel) =>
      sel
        ? `Melhore a redação jurídica APENAS deste trecho selecionado, mantendo o resto do contrato intacto:\n\n"${sel}"`
        : "Melhore a clareza, precisão técnica e redação jurídica do contrato atual, preservando todos os dados das partes.",
    forceGenerate: true,
  },
  {
    id: "review",
    label: "Rever contrato",
    buildPrompt: () =>
      "Faça uma revisão jurídica completa do contrato atual, apontando eventuais lacunas, inconsistências ou cláusulas em falta, e sugira as melhorias.",
    forceGenerate: false,
  },
  {
    id: "simplify",
    label: "Simplificar linguagem",
    buildPrompt: (sel) =>
      sel
        ? `Simplifique a linguagem APENAS do trecho abaixo para torná-lo claro e objetivo sem perder rigor jurídico, mantendo o restante documento igual:\n\n"${sel}"`
        : "Simplifique a linguagem do contrato atual para torná-lo claro e direto para ambas as partes, mantendo o rigor jurídico.",
    forceGenerate: true,
  },
  {
    id: "risks",
    label: "Analisar riscos",
    buildPrompt: () =>
      "Analise os principais riscos jurídicos, fiscais e comerciais do contrato atual segundo a lei moçambicana e indique como mitigar cada risco.",
    forceGenerate: false,
  },
  {
    id: "mozambique",
    label: "Adaptar a Moçambique",
    buildPrompt: () =>
      "Adapte integralmente o contrato atual ao enquadramento jurídico e fiscal da República de Moçambique (Código Civil, Código Comercial, Lei do Trabalho n.º 13/2023 quando aplicável, IVA/AT e Foro de Maputo).",
    forceGenerate: true,
  },
];

export function ContractRightInspector(props: ContractRightInspectorProps) {
  const {
    activeTab,
    onChangeTab,
    title,
    onChangeTitle,
    contractType,
    onChangeContractType,
    contractTypeOptions,
    status,
    onChangeStatus,
    clients,
    selectedClientId,
    onSelectClient,
    counterpartyName,
    onChangeCounterpartyName,
    counterpartyNuit,
    onChangeCounterpartyNuit,
    counterpartyEmail,
    onChangeCounterpartyEmail,
    counterpartyPhone,
    onChangeCounterpartyPhone,
    counterpartyAddress,
    onChangeCounterpartyAddress,
    structuredData,
    onChangeStructuredData,
    hasCompanySignature,
    onApplyStructuredDataToDoc,
    aiMessages,
    aiPromptInput,
    onChangeAiPromptInput,
    isAiGenerating,
    isInterviewPending,
    selectedEditorText,
    pendingAiReplacement,
    onConfirmAiReplacement,
    onDismissAiReplacement,
    onSendAiPrompt,
  } = props;

  const [openSection, setOpenSection] = useState<number>(1);
  const [newDeliverable, setNewDeliverable] = useState("");
  const [newWitness, setNewWitness] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeTab === "ai") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [aiMessages, isAiGenerating, activeTab]);

  const patchData = (partial: Partial<ContractStructuredData>) => {
    onChangeStructuredData({ ...structuredData, ...partial });
  };

  const addAdditionalParty = () => {
    const nextParty: ContractParty = {
      id: `party-${Date.now()}`,
      role: "Terceira Outorgante / Fiador",
      name: "",
      nuit: "",
      email: "",
      phone: "",
      address: "",
      representativeName: "",
      representativeRole: "",
    };
    patchData({
      additionalParties: [...(structuredData.additionalParties || []), nextParty],
    });
  };

  const updateAdditionalParty = (id: string, field: keyof ContractParty, value: string) => {
    patchData({
      additionalParties: (structuredData.additionalParties || []).map((p) =>
        p.id === id ? { ...p, [field]: value } : p,
      ),
    });
  };

  const removeAdditionalParty = (id: string) => {
    patchData({
      additionalParties: (structuredData.additionalParties || []).filter((p) => p.id !== id),
    });
  };

  const addDeliverable = () => {
    const clean = newDeliverable.trim();
    if (!clean) return;
    patchData({ deliverables: [...(structuredData.deliverables || []), clean] });
    setNewDeliverable("");
  };

  const removeDeliverable = (idx: number) => {
    patchData({
      deliverables: (structuredData.deliverables || []).filter((_, i) => i !== idx),
    });
  };

  const addWitness = () => {
    const clean = newWitness.trim();
    if (!clean) return;
    patchData({ witnesses: [...(structuredData.witnesses || []), clean] });
    setNewWitness("");
  };

  const removeWitness = (idx: number) => {
    patchData({
      witnesses: (structuredData.witnesses || []).filter((_, i) => i !== idx),
    });
  };

  const renderAccordion = (
    num: number,
    label: string,
    icon: React.ReactNode,
    children: React.ReactNode,
  ) => {
    const isOpen = openSection === num;
    return (
      <div className="border-b border-border/70">
        <button
          type="button"
          onClick={() => setOpenSection(isOpen ? 0 : num)}
          className={cn(
            "flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-bold transition",
            isOpen ? "bg-primary/5 text-primary" : "text-foreground hover:bg-muted/40",
          )}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="text-primary shrink-0">{icon}</span>
            <span className="truncate">
              {num}. {label}
            </span>
          </span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-primary" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
        {isOpen && <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 bg-background/50">{children}</div>}
      </div>
    );
  };

  return (
    <aside className="flex flex-col h-full bg-card border-l border-border/80 overflow-hidden">
      {/* Top Tabs: Dados do Contrato vs Assistente IA */}
      <div className="shrink-0 flex border-b border-border bg-muted/30 p-1.5 gap-1">
        <button
          type="button"
          onClick={() => onChangeTab("data")}
          className={cn(
            "flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition",
            activeTab === "data"
              ? "bg-card text-primary shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Scale className="h-3.5 w-3.5" />
          <span>Dados (8 Secções)</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab("ai")}
          className={cn(
            "flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition",
            activeTab === "ai"
              ? "bg-card text-primary shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Bot className="h-3.5 w-3.5" />
          <span>Assistente IA</span>
        </button>
      </div>

      {activeTab === "data" ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto">
            {/* 1. Partes Contratantes */}
            {renderAccordion(
              1,
              "Partes contratantes",
              <Users className="h-3.5 w-3.5" />,
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Representante da 1.ª Outorgante (Sua Empresa)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={structuredData.firstPartyRepresentative || ""}
                      onChange={(e) => patchData({ firstPartyRepresentative: e.target.value })}
                      placeholder="Nome do representante"
                      className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={structuredData.firstPartyRepresentativeRole || ""}
                      onChange={(e) => patchData({ firstPartyRepresentativeRole: e.target.value })}
                      placeholder="Cargo (ex: Director)"
                      className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="pt-1 border-t border-border/60">
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Seleccionar Cliente Registado
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => onSelectClient(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <option value="">— Digitar manualmente —</option>
                    {clients.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.name}
                        {cl.nuit ? ` (${cl.nuit})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    2.ª Outorgante (Nome / Empresa)
                  </label>
                  <input
                    type="text"
                    value={counterpartyName}
                    onChange={(e) => onChangeCounterpartyName(e.target.value)}
                    placeholder="Nome completo ou denominação social"
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      NUIT / BI
                    </label>
                    <input
                      type="text"
                      value={counterpartyNuit}
                      onChange={(e) => onChangeCounterpartyNuit(e.target.value)}
                      placeholder="400123456"
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Telefone
                    </label>
                    <input
                      type="text"
                      value={counterpartyPhone}
                      onChange={(e) => onChangeCounterpartyPhone(e.target.value)}
                      placeholder="+258 84..."
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Email da 2.ª Outorgante
                  </label>
                  <input
                    type="email"
                    value={counterpartyEmail}
                    onChange={(e) => onChangeCounterpartyEmail(e.target.value)}
                    placeholder="email@contraparte.co.mz"
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Endereço da 2.ª Outorgante
                  </label>
                  <input
                    type="text"
                    value={counterpartyAddress}
                    onChange={(e) => onChangeCounterpartyAddress(e.target.value)}
                    placeholder="Av. / Rua, Cidade"
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>

                {/* Additional Parties */}
                {(structuredData.additionalParties || []).map((party, pIdx) => (
                  <div
                    key={party.id}
                    className="rounded-xl border border-border bg-muted/25 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-bold text-primary">
                        Parte Adicional #{pIdx + 3}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAdditionalParty(party.id)}
                        className="text-muted-foreground hover:text-destructive"
                        title="Remover parte"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={party.role}
                      onChange={(e) => updateAdditionalParty(party.id, "role", e.target.value)}
                      placeholder="Papel (ex: Fiador, Parceiro)"
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                    <input
                      type="text"
                      value={party.name}
                      onChange={(e) => updateAdditionalParty(party.id, "name", e.target.value)}
                      placeholder="Nome completo / Empresa"
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={party.nuit}
                        onChange={(e) => updateAdditionalParty(party.id, "nuit", e.target.value)}
                        placeholder="NUIT / BI"
                        className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                      />
                      <input
                        type="text"
                        value={party.representativeName}
                        onChange={(e) =>
                          updateAdditionalParty(party.id, "representativeName", e.target.value)
                        }
                        placeholder="Representante legal"
                        className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                      />
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={addAdditionalParty}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/40 py-1.5 text-[11px] font-bold text-primary hover:bg-primary/5 transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Adicionar outra parte contratante</span>
                </button>
              </>,
            )}

            {/* 2. Dados Gerais */}
            {renderAccordion(
              2,
              "Dados gerais do contrato",
              <FileText className="h-3.5 w-3.5" />,
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Título do Contrato
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => onChangeTitle(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Tipo Jurídico (Moçambique)
                  </label>
                  <select
                    value={contractType}
                    onChange={(e) => onChangeContractType(e.target.value as ContractType)}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  >
                    {contractTypeOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Cidade da Assinatura
                    </label>
                    <input
                      type="text"
                      value={structuredData.city || "Maputo"}
                      onChange={(e) => patchData({ city: e.target.value })}
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Estado
                    </label>
                    <select
                      value={status}
                      onChange={(e) => onChangeStatus(e.target.value as ContractStatus)}
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="rascunho">Rascunho</option>
                      <option value="finalizado">Finalizado</option>
                    </select>
                  </div>
                </div>
              </>,
            )}

            {/* 3. Objecto do Contrato (DesignPaypa Scope of Work inspired) */}
            {renderAccordion(
              3,
              "Objecto do contrato",
              <Sparkles className="h-3.5 w-3.5" />,
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Descrição do Objecto / Escopo
                  </label>
                  <textarea
                    rows={3}
                    value={structuredData.objectSummary || ""}
                    onChange={(e) => patchData({ objectSummary: e.target.value })}
                    placeholder="Descreva os serviços, bens ou âmbito principal do acordo..."
                    className="w-full rounded-lg border border-input bg-background p-2.5 text-xs resize-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Entregáveis / Itens ({(structuredData.deliverables || []).length})
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newDeliverable}
                      onChange={(e) => setNewDeliverable(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addDeliverable();
                        }
                      }}
                      placeholder="Adicionar entregável..."
                      className="flex-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={addDeliverable}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground hover:opacity-90"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {(structuredData.deliverables || []).length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {(structuredData.deliverables || []).map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/25 px-2.5 py-1.5 text-xs"
                        >
                          <span className="leading-snug">{item}</span>
                          <button
                            type="button"
                            onClick={() => removeDeliverable(idx)}
                            className="text-muted-foreground hover:text-destructive shrink-0 mt-0.5"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>,
            )}

            {/* 4. Valores e Pagamentos */}
            {renderAccordion(
              4,
              "Valores e pagamentos",
              <Wallet className="h-3.5 w-3.5" />,
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Valor Acordado
                    </label>
                    <input
                      type="text"
                      value={structuredData.totalValue || ""}
                      onChange={(e) => patchData({ totalValue: e.target.value })}
                      placeholder="Ex: 45.000,00"
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Periodicidade
                    </label>
                    <select
                      value={structuredData.paymentFrequency || "Mensal"}
                      onChange={(e) => patchData({ paymentFrequency: e.target.value })}
                      className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    >
                      <option value="Valor Global (Único)">Valor Global (Único)</option>
                      <option value="Mensal">Mensal</option>
                      <option value="Por Fases / Marcos">Por Fases / Marcos</option>
                      <option value="Anual">Anual</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Condições de Pagamento
                  </label>
                  <textarea
                    rows={2}
                    value={structuredData.paymentTerms || ""}
                    onChange={(e) => patchData({ paymentTerms: e.target.value })}
                    placeholder="Ex: 50% na assinatura e 50% na entrega, via transferência/M-Pesa..."
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs resize-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Impostos (IVA / Retenção AT)
                  </label>
                  <input
                    type="text"
                    value={structuredData.taxNotes || ""}
                    onChange={(e) => patchData({ taxNotes: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
              </>,
            )}

            {/* 5. Prazos e Vigência */}
            {renderAccordion(
              5,
              "Prazos e vigência",
              <Calendar className="h-3.5 w-3.5" />,
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Data de Início
                    </label>
                    <input
                      type="date"
                      value={structuredData.startDate || ""}
                      onChange={(e) => patchData({ startDate: e.target.value })}
                      className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Data de Término
                    </label>
                    <input
                      type="date"
                      value={structuredData.endDate || ""}
                      onChange={(e) => patchData({ endDate: e.target.value })}
                      className="w-full rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Duração
                    </label>
                    <input
                      type="text"
                      value={structuredData.durationText || ""}
                      onChange={(e) => patchData({ durationText: e.target.value })}
                      placeholder="Ex: 12 meses"
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                      Aviso Prévio (dias)
                    </label>
                    <input
                      type="text"
                      value={structuredData.noticePeriodDays || "30"}
                      onChange={(e) => patchData({ noticePeriodDays: e.target.value })}
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Renovação
                  </label>
                  <input
                    type="text"
                    value={structuredData.renewalTerms || ""}
                    onChange={(e) => patchData({ renewalTerms: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
              </>,
            )}

            {/* 6. Obrigações das Partes */}
            {renderAccordion(
              6,
              "Obrigações das partes",
              <ShieldAlert className="h-3.5 w-3.5" />,
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Obrigações da 1.ª Outorgante (Contratante)
                  </label>
                  <textarea
                    rows={2}
                    value={structuredData.firstPartyObligations || ""}
                    onChange={(e) => patchData({ firstPartyObligations: e.target.value })}
                    placeholder="Ex: Fornecer informações, efetuar pagamentos nos prazos..."
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs resize-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Obrigações da 2.ª Outorgante (Contratada)
                  </label>
                  <textarea
                    rows={2}
                    value={structuredData.secondPartyObligations || ""}
                    onChange={(e) => patchData({ secondPartyObligations: e.target.value })}
                    placeholder="Ex: Cumprir prazos, garantir qualidade técnica e sigilo..."
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs resize-none"
                  />
                </div>
              </>,
            )}

            {/* 7. Cláusulas Adicionais */}
            {renderAccordion(
              7,
              "Cláusulas adicionais",
              <Scale className="h-3.5 w-3.5" />,
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Confidencialidade / Sigilo
                  </label>
                  <textarea
                    rows={2}
                    value={structuredData.confidentialityNotes || ""}
                    onChange={(e) => patchData({ confidentialityNotes: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs resize-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Penalidades / Multas (opcional)
                  </label>
                  <input
                    type="text"
                    value={structuredData.penaltyNotes || ""}
                    onChange={(e) => patchData({ penaltyNotes: e.target.value })}
                    placeholder="Ex: Juros de mora ou multa rescisória..."
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Foro Competente
                  </label>
                  <input
                    type="text"
                    value={structuredData.jurisdictionCity || "Cidade de Maputo"}
                    onChange={(e) => patchData({ jurisdictionCity: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Outras Disposições
                  </label>
                  <textarea
                    rows={2}
                    value={structuredData.extraClausesNotes || ""}
                    onChange={(e) => patchData({ extraClausesNotes: e.target.value })}
                    placeholder="Cláusulas específicas adicionais..."
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs resize-none"
                  />
                </div>
              </>,
            )}

            {/* 8. Assinaturas */}
            {renderAccordion(
              8,
              "Assinaturas",
              <FileSignature className="h-3.5 w-3.5" />,
              <>
                {hasCompanySignature && (
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={structuredData.includeSignatureStamp !== false}
                      onChange={(e) => patchData({ includeSignatureStamp: e.target.checked })}
                      className="h-4 w-4 rounded text-primary"
                    />
                    <span>Incluir assinatura / carimbo digital da empresa</span>
                  </label>
                )}
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Data do Documento (opcional)
                  </label>
                  <input
                    type="text"
                    value={structuredData.documentDate || ""}
                    onChange={(e) => patchData({ documentDate: e.target.value })}
                    placeholder="Automática (data atual)"
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Testemunhas (opcional)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newWitness}
                      onChange={(e) => setNewWitness(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addWitness();
                        }
                      }}
                      placeholder="Nome da testemunha..."
                      className="flex-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={addWitness}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {(structuredData.witnesses || []).map((w, idx) => (
                    <div
                      key={idx}
                      className="mt-1.5 flex items-center justify-between rounded-lg border border-border bg-muted/25 px-2.5 py-1 text-xs"
                    >
                      <span className="truncate">{w}</span>
                      <button
                        type="button"
                        onClick={() => removeWitness(idx)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </>,
            )}
          </div>

          {/* Sticky Footer Action to Sync Structured Data -> A4 Editor */}
          <div className="shrink-0 border-t border-border bg-card p-3">
            <button
              type="button"
              onClick={onApplyStructuredDataToDoc}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3.5 py-2.5 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Aplicar Dados no Documento A4</span>
            </button>
          </div>
        </div>
      ) : (
        /* ASSISTENTE JURÍDICO IA TAB */
        <div className="flex-1 flex flex-col min-h-0">
          {/* Quick Legal AI Actions */}
          <div className="shrink-0 border-b border-border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <Wand2 className="h-3 w-3 text-primary" /> Ações Rápidas IA
              </span>
              {selectedEditorText.trim() && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                  Trecho selecionado
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AI_QUICK_ACTIONS.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  disabled={isAiGenerating}
                  onClick={() =>
                    onSendAiPrompt(
                      act.buildPrompt(selectedEditorText.trim()),
                      undefined,
                      act.forceGenerate,
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/5 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 transition disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{act.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Legal Disclaimer */}
          <div className="shrink-0 border-b border-amber-500/20 bg-amber-500/8 px-3 py-1.5 text-[10.5px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Apoio redacional por IA. Revise sempre o documento antes de assinar — não substitui aconselhamento jurídico formal.
            </span>
          </div>

          {/* Pending Replacement Confirmation Banner */}
          {pendingAiReplacement && (
            <div className="shrink-0 border-b border-primary/30 bg-primary/10 p-3 space-y-2">
              <div className="text-xs font-bold text-foreground">
                A IA preparou uma proposta de atualização do documento.
              </div>
              <p className="text-[11px] text-muted-foreground">
                Confirme se pretende aplicar estas alterações no editor A4 (uma versão anterior será guardada automaticamente).
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onConfirmAiReplacement}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-95"
                >
                  <Check className="h-3.5 w-3.5" /> Aplicar no Documento
                </button>
                <button
                  type="button"
                  onClick={onDismissAiReplacement}
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  Descartar
                </button>
              </div>
            </div>
          )}

          {/* Chat Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-muted/10">
            {aiMessages.map((msg, idx) => (
              <div
                key={idx}
                className={cn("flex", msg.role === "user" ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs whitespace-pre-wrap",
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-card border border-border text-foreground rounded-bl-sm",
                  )}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {isAiGenerating && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>A analisar e redigir cláusulas...</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {isInterviewPending && !isAiGenerating && (
            <div className="shrink-0 border-t border-amber-500/25 bg-amber-500/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-amber-900 dark:text-amber-200 truncate">
                Quer avançar já?
              </span>
              <button
                type="button"
                onClick={() =>
                  onSendAiPrompt(
                    "Pode gerar já o contrato completo por extenso com os dados disponíveis até ao momento.",
                    undefined,
                    true,
                  )
                }
                className="shrink-0 rounded-full bg-amber-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-amber-700"
              >
                Gerar Agora
              </button>
            </div>
          )}

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSendAiPrompt();
            }}
            className="shrink-0 border-t border-border bg-card p-2.5 flex items-end gap-2"
          >
            <textarea
              rows={2}
              value={aiPromptInput}
              onChange={(e) => onChangeAiPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSendAiPrompt();
                }
              }}
              placeholder="Peça à IA para redigir, rever ou melhorar uma cláusula..."
              disabled={isAiGenerating}
              className="flex-1 rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 resize-none"
            />
            <button
              type="submit"
              disabled={isAiGenerating || !aiPromptInput.trim()}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-45"
              title="Enviar"
            >
              {isAiGenerating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}

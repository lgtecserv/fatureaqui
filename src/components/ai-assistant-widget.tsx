import React, { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  X,
  Send,
  RotateCcw,
  Copy,
  Check,
  Bot,
  User,
  Loader2,
  FileText,
  CreditCard,
  ShieldCheck,
  HelpCircle,
  Compass,
  Maximize2,
  Minimize2,
  AlertCircle,
  RefreshCw,
  PenLine,
  GripVertical,
} from "lucide-react";
import { useLocation } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { DraggableFloatingWidget } from "@/components/ui/draggable-floating-widget";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  isError?: boolean;
  retryQuery?: string;
}

interface AiAssistantWidgetProps {
  company?: {
    id?: string;
    name?: string | null;
    nuit?: string | null;
    address?: string | null;
    city?: string | null;
    province?: string | null;
    country?: string | null;
    email?: string | null;
    phone?: string | null;
    website?: string | null;
    currency?: string | null;
    bank_name?: string | null;
    bank_account?: string | null;
    bank_iban?: string | null;
    mpesa_number?: string | null;
    emola_number?: string | null;
  } | null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseInline(str: string): string {
  return escapeHtml(str)
    .replace(/\*\*(.*?)\*\*/g, '<strong class="font-semibold text-foreground">$1</strong>')
    .replace(/\*(.*?)\*/g, '<em class="italic">$1</em>')
    .replace(/`([^`]+)`/g, '<code class="bg-muted px-1 py-0.5 rounded text-xs font-mono">$1</code>');
}

// Render rich markdown cleanly (headings, lists, blockquotes, fenced code blocks, dividers)
function renderFormattedText(text: string) {
  const lines = text.split("\n");
  const formattedElements: React.ReactNode[] = [];

  let currentList: string[] = [];
  let isNumberedList = false;
  let inCodeBlock = false;
  let codeLines: string[] = [];

  const flushList = () => {
    if (currentList.length > 0) {
      if (isNumberedList) {
        formattedElements.push(
          <ol
            key={`ol-${formattedElements.length}`}
            className="list-decimal pl-5 my-2 space-y-1.5 text-xs sm:text-sm"
          >
            {currentList.map((item, idx) => (
              <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
            ))}
          </ol>,
        );
      } else {
        formattedElements.push(
          <ul
            key={`ul-${formattedElements.length}`}
            className="list-disc pl-5 my-2 space-y-1 text-xs sm:text-sm"
          >
            {currentList.map((item, idx) => (
              <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
            ))}
          </ul>,
        );
      }
      currentList = [];
    }
  };

  const flushCode = () => {
    if (codeLines.length > 0) {
      formattedElements.push(
        <pre
          key={`code-${formattedElements.length}`}
          className="my-2 rounded-xl bg-muted/80 border border-border p-3 text-xs font-mono overflow-x-auto text-foreground"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      codeLines = [];
    }
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flushList();
      if (inCodeBlock) {
        flushCode();
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      return;
    }

    if (!trimmed) {
      flushList();
      formattedElements.push(<div key={`empty-${index}`} className="h-2" />);
      return;
    }

    if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
      flushList();
      formattedElements.push(<hr key={`hr-${index}`} className="my-2.5 border-border/60" />);
      return;
    }

    if (trimmed.startsWith("> ")) {
      flushList();
      const quoteText = trimmed.replace(/^>\s*/, "");
      formattedElements.push(
        <div
          key={`quote-${index}`}
          className="border-l-3 border-emerald-500 bg-muted/30 px-3 py-1.5 my-2 rounded-r-lg text-xs sm:text-sm text-foreground/90 italic"
        >
          <div dangerouslySetInnerHTML={{ __html: parseInline(quoteText) }} />
        </div>,
      );
      return;
    }

    const headerMatch = trimmed.match(/^(?:#\s*){1,6}(.*)$/);
    if (headerMatch) {
      flushList();
      const headingClean = headerMatch[1].trim();
      formattedElements.push(
        <h4
          key={`h-${index}`}
          className="font-bold text-sm sm:text-base mt-2.5 mb-1 text-foreground leading-snug"
        >
          {headingClean}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      if (isNumberedList) flushList();
      isNumberedList = false;
      currentList.push(parseInline(trimmed.substring(2)));
      return;
    }

    const matchNumber = trimmed.match(/^(\d+)\.\s+(.*)/);
    if (matchNumber) {
      if (!isNumberedList) flushList();
      isNumberedList = true;
      currentList.push(parseInline(matchNumber[2]));
      return;
    }

    flushList();
    formattedElements.push(
      <p
        key={`p-${index}`}
        className="leading-relaxed text-xs sm:text-sm my-0.5 text-foreground/90"
        dangerouslySetInnerHTML={{ __html: parseInline(line) }}
      />,
    );
  });

  flushCode();
  flushList();
  return formattedElements;
}

async function extractInvokeErrorMessage(error: unknown): Promise<string> {
  if (!error) return "Erro desconhecido ao comunicar com a IA.";
  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.json === "function") {
    try {
      const body = await errObj.context.clone().json();
      if (body?.error) return String(body.error);
    } catch {
      try {
        const txt = await errObj.context.clone().text();
        if (txt) return txt;
      } catch {
        // ignore parse failure
      }
    }
  }
  return errObj.message || "Falha de comunicação com o serviço de IA.";
}

export function AiAssistantWidget({ company }: AiAssistantWidgetProps) {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [inputPrompt, setInputPrompt] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content: `Olá! Sou o **Assistente de IA do FatureAqui**.\n\nEstou disponível sem limitações para ajudar a **${company?.name || "sua empresa"}** em qualquer assunto — tal como o ChatGPT: pode pedir para **redigir textos, emails, propostas ou publicações**, tirar dúvidas gerais de negócio/RH/marketing, ou pedir ajuda passo a passo sobre **qualquer funcionalidade do sistema** (Faturas, Recibos, Contratos, Rascunhos, Definições, etc.).`,
      timestamp: new Date(),
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, messages]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Texto copiado para a área de transferência!");
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputPrompt).trim();
    if (!query || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: query,
      timestamp: new Date(),
    };

    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    if (!textToSend) setInputPrompt("");
    setIsLoading(true);

    try {
      const companyContext = {
        name: company?.name || "A Minha Empresa",
        nuit: company?.nuit || "",
        address: company?.address || "",
        city: company?.city || "",
        province: company?.province || "",
        country: company?.country || "Moçambique",
        email: company?.email || "",
        phone: company?.phone || "",
        website: company?.website || "",
        currency: company?.currency || "MZN",
        bank_name: company?.bank_name || "",
        bank_account: company?.bank_account || "",
        bank_iban: company?.bank_iban || "",
        mpesa_number: company?.mpesa_number || "",
        emola_number: company?.emola_number || "",
      };

      const apiHistory = nextMessages
        .filter((m) => !m.isError)
        .slice(-20)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const { data, error } = await supabase.functions.invoke("ai-assistant", {
        body: {
          mode: "chat",
          messages: apiHistory,
          companyContext,
          currentRoute: location.pathname,
        },
      });

      if (error) {
        const detailed = await extractInvokeErrorMessage(error);
        throw new Error(detailed);
      }

      if (data?.error) {
        throw new Error(String(data.error));
      }

      if (!data?.content) {
        throw new Error("O serviço de IA retornou uma resposta vazia.");
      }

      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: data.content,
          timestamp: new Date(),
        },
      ]);
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : "Não foi possível obter resposta da IA.";
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: `Não foi possível processar o seu pedido neste momento.\n\n**Detalhe técnico:** ${errMsg}\n\nVerifique se a Edge Function \`ai-assistant\` está publicada no Supabase com a \`OPENAI_API_KEY\` ativa.`,
          timestamp: new Date(),
          isError: true,
          retryQuery: query,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const quickPrompts = [
    {
      label: "Redigir texto / proposta",
      icon: PenLine,
      query:
        "Escreva uma proposta comercial profissional apresentando os serviços da nossa empresa para um novo cliente.",
    },
    {
      label: "Mensagem de Cobrança",
      icon: FileText,
      query:
        "Crie uma mensagem educada e profissional para cobrar uma fatura vencida pelo WhatsApp e por email.",
    },
    {
      label: "Ajuda no Sistema",
      icon: Compass,
      query:
        "Explique como funcionam Rascunhos, Retificações (NC/ND), Recibos e o Ganho Real aqui no FatureAqui.",
    },
    {
      label: "Configurar Pagamentos",
      icon: CreditCard,
      query: "Onde configuro o logótipo, dados bancários, M-Pesa e e-Mola da minha empresa?",
    },
  ];

  return (
    <>
      {/* Draggable Floating Trigger Button */}
      {!isOpen && (
        <DraggableFloatingWidget
          storageKey="fatureaqui_floating_pos_ai"
          defaultBottom={20}
          defaultRight={20}
        >
          {({ isDragging }) => (
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label="Abrir Assistente de IA (arraste para mover)"
              title="Clique para abrir o Assistente IA ou arraste para mover"
              className={`group relative flex items-center gap-2 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white w-12 h-12 sm:w-auto sm:h-auto sm:pl-2.5 sm:pr-4 sm:py-3 rounded-full shadow-xl transition-shadow duration-200 border border-white/20 justify-center ${
                isDragging ? "scale-105 shadow-2xl opacity-95" : "hover:shadow-2xl"
              }`}
            >
              <GripVertical className="hidden sm:block w-3.5 h-3.5 text-white/65 shrink-0" />
              <div className="relative">
                <Sparkles className="w-5 h-5 text-amber-200" />
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-amber-400 rounded-full animate-ping" />
              </div>
              <span className="font-semibold text-sm hidden sm:inline-block tracking-tight whitespace-nowrap">
                Assistente IA
              </span>
              <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] uppercase font-bold tracking-wider bg-white/20 rounded-md">
                PRO
              </span>
            </button>
          )}
        </DraggableFloatingWidget>
      )}

      {/* Chat Window Dialog */}
      {isOpen && (
        <div
          className={`fixed z-50 bg-background border border-border/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-5 duration-200 transition-all ${
            isExpanded
              ? "inset-3 sm:inset-6 w-auto h-auto"
              : "inset-x-2 bottom-2 sm:inset-auto sm:bottom-4 sm:right-4 w-auto sm:w-[460px] h-[84vh] sm:h-[620px]"
          }`}
          role="dialog"
          aria-modal="true"
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 text-white px-4 py-3 flex items-center justify-between shadow-sm shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/15 backdrop-blur-sm flex items-center justify-center border border-white/20 shrink-0">
                <Sparkles className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-semibold text-sm truncate">Assistente FatureAqui</h3>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                </div>
                <p className="text-[11px] text-emerald-100 truncate">
                  {company?.name ? `${company.name} · IA Aberta` : "IA Aberta & Apoio Empresarial"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? "Reduzir janela" : "Expandir janela"}
                className="hidden sm:inline-flex p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 hover:text-white transition-colors"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessages([
                    {
                      id: "welcome-reset",
                      role: "assistant",
                      content: `Conversa reiniciada. Pergunte o que precisar ou peça qualquer texto, análise ou orientação para a **${company?.name || "sua empresa"}**!`,
                      timestamp: new Date(),
                    },
                  ]);
                }}
                title="Limpar conversa"
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 hover:text-white transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Fechar"
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 bg-muted/20">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2 sm:gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border mt-0.5 ${
                      msg.isError
                        ? "bg-destructive/10 text-destructive border-destructive/30"
                        : "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200/50"
                    }`}
                  >
                    {msg.isError ? <AlertCircle className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                  </div>
                )}

                <div
                  className={`group relative max-w-[88%] sm:max-w-[85%] rounded-2xl px-3.5 py-2.5 shadow-xs text-sm ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-tr-none ml-4 sm:ml-6"
                      : msg.isError
                        ? "bg-destructive/5 border border-destructive/30 text-card-foreground rounded-tl-none mr-1 sm:mr-2"
                        : "bg-card border border-border/70 text-card-foreground rounded-tl-none mr-1 sm:mr-2"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <div>
                      <div className="space-y-1">{renderFormattedText(msg.content)}</div>
                      <div className="mt-2 pt-2 border-t border-border/40 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="text-[10px] opacity-70">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {msg.isError && msg.retryQuery && (
                            <button
                              type="button"
                              onClick={() => handleSendMessage(msg.retryQuery)}
                              className="flex items-center gap-1 text-primary hover:underline font-semibold text-xs px-2 py-0.5 rounded bg-primary/10"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Tentar novamente</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.content, msg.id)}
                            className="flex items-center gap-1 hover:text-foreground transition-colors font-medium text-xs px-2 py-0.5 rounded bg-muted/60 hover:bg-muted"
                            title="Copiar texto gerado"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-600 font-semibold">Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copiar</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}
                </div>

                {msg.role === "user" && (
                  <div className="w-7 h-7 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0 border border-primary/30 mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex gap-2 sm:gap-2.5 justify-start">
                <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="bg-card border border-border/70 rounded-2xl rounded-tl-none px-4 py-3 shadow-xs flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span className="text-xs text-muted-foreground font-medium">A pensar e a preparar resposta...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Prompts (if chat is fresh) */}
          {messages.length <= 2 && !isLoading && (
            <div className="px-3 py-2 bg-muted/30 border-t border-border/40 shrink-0">
              <div className="text-[11px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                <HelpCircle className="w-3 h-3" /> Sugestões rápidas (ou pergunte qualquer tema livremente):
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {quickPrompts.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleSendMessage(item.query)}
                    className="flex items-center gap-1.5 text-left text-[11px] bg-card hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700 dark:hover:text-emerald-400 border border-border/60 hover:border-emerald-300 rounded-lg p-2 transition-all shadow-xs"
                  >
                    <item.icon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input Box */}
          <div className="p-3 bg-background border-t border-border shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-end gap-2"
            >
              <textarea
                ref={inputRef}
                value={inputPrompt}
                onChange={(e) => setInputPrompt(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Pergunte qualquer coisa, peça textos, estratégias ou ajuda no sistema..."
                rows={1}
                className="flex-1 resize-none bg-muted/50 border border-input rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 max-h-28 min-h-[40px]"
              />
              <button
                type="submit"
                disabled={!inputPrompt.trim() || isLoading}
                aria-label="Enviar mensagem"
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white p-2.5 rounded-xl shadow-xs transition-all shrink-0 active:scale-95"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground px-1">
              <span>Enter para enviar · Shift+Enter para nova linha</span>
              <span className="flex items-center gap-1 text-emerald-600 font-medium">
                <ShieldCheck className="w-3 h-3" /> Dados isolados e seguros
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

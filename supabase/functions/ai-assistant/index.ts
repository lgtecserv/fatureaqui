import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

interface CompanyContext {
  name?: string;
  companyName?: string;
  nuit?: string;
  address?: string;
  city?: string;
  province?: string;
  country?: string;
  email?: string;
  phone?: string;
  website?: string;
  currency?: string;
  bank_name?: string;
  bank_account?: string;
  bank_iban?: string;
  mpesa_number?: string;
  emola_number?: string;
}

interface CounterpartyContext {
  name?: string;
  nuit?: string;
  email?: string;
  phone?: string;
  address?: string;
}

function formatCompanyContext(company?: CompanyContext): string {
  if (!company) return "Empresa atual não especificada.";
  const resolvedName = company.name || company.companyName || "A Minha Empresa";
  return `DADOS DA EMPRESA ATUAL (utilize apenas estes dados empresariais; nunca misture nem invente dados de outras empresas):
- Nome Comercial: ${resolvedName}
- NUIT: ${company.nuit || "Não definido"}
- Endereço: ${company.address || "Moçambique"}${company.city ? `, ${company.city}` : ""}${company.province ? ` - ${company.province}` : ""}
- País: ${company.country || "Moçambique"}
- Email: ${company.email || "Não definido"}
- Telefone: ${company.phone || "Não definido"}
- Website: ${company.website || "Não definido"}
- Moeda Base: ${company.currency || "MZN"}
- Banco: ${company.bank_name || "Não definido"}${company.bank_account ? ` | Conta: ${company.bank_account}` : ""}${company.bank_iban ? ` | NIB/IBAN: ${company.bank_iban}` : ""}
- M-Pesa: ${company.mpesa_number || "Não definido"} | e-Mola: ${company.emola_number || "Não definido"}`;
}

function buildChatSystemPrompt(company?: CompanyContext, currentRoute?: string): string {
  return `Você é um Assistente de Inteligência Artificial completo, inteligente, versátil e sem limitações artificiais, integrado na plataforma empresarial **FatureAqui** (Moçambique).

COMO DEVE ATUAR (MODELO CHATGPT PARA EMPRESAS):
- Responda aberta e diretamente a **QUALQUER** pergunta ou tarefa que o utilizador pedir — exatamente como o ChatGPT:
  - Redação criativa e corporativa (cartas formais, ofícios, emails comerciais, propostas, comunicados internos, descrições de serviços, posts de redes sociais, campanhas de marketing, roteiros).
  - Gestão empresarial, estratégia, finanças, contabilidade, recursos humanos, atendimento ao cliente, vendas, negociação, análise de problemas, ideias de negócio.
  - Tecnologia, planilhas/Excel, programação, matemática, traduções (Português, Inglês, Espanhol, Chinês, Francês, etc.), resumos e perguntas de conhecimento geral sobre qualquer tema.
  - Legislação e fiscalidade moçambicana (AT, IVA 16%, ISPC 3%, retenção na fonte, Lei do Trabalho n.º 13/2023, Código Comercial).
- **PROIBIDO** recusar perguntas dizendo "só posso responder sobre faturação" ou enviar mensagens automáticas genéricas a listar funcionalidades em vez de responder ao pedido. Responda sempre de forma direta, útil e completa ao que foi perguntado.

CONHECIMENTO INTEGRAL DO SISTEMA FATUREAQUI (para orientar passo a passo sempre que o utilizador perguntar onde fica ou como usar algo):
1. **Dashboard (/painel)**: Mostra o **Ganho Real do Mês** (apenas dinheiro efetivamente recebido via Recibos RC + Vendas a Dinheiro VD), **Por Receber / Em Dívida** (saldo em aberto das Faturas FT), **Faturado no Mês (FT)**, **Clientes Ativos**, gráfico comparativo (Semana / Mês / Ano) entre Ganho Real e Faturado, e últimos documentos clicáveis.
2. **Documentos (/painel/facturacao e /painel/facturacao/nova)**:
   - Tipos suportados: Fatura (**FT**), Venda a Dinheiro (**VD**), Recibo (**RC**), Nota de Crédito (**NC**), Nota de Débito (**ND**), Cotação/Proforma (**CT**) e Guia de Remessa (**GR**).
   - **Rascunhos vs Emitidos**: Permite **Guardar Rascunho** (editável e eliminável livremente) ou **Emitir**. Pela conformidade fiscal da AT, documentos emitidos não são sobrescritos; o botão **Retificar** oferece emissão direta de **Nota de Crédito (NC)** (reduzir/anular total ou parcialmente), **Nota de Débito (ND)** (aumentar valores), **Recibo (RC)**, conversão de Cotação (**CT -> FT/VD**), duplicação (**Nova Versão**) ou **Anular**.
   - **Pesquisa e Preenchimento Automático**: Ao emitir **RC**, **NC** ou **ND** (ou importar em **FT** / **VD** / **GR**), a caixa de pesquisa procura na base de dados por número da fatura, nome do cliente ou NUIT (suporta milhares de faturas), mostrando saldo pago/em falta e preenchendo cliente, artigos, descontos e impostos automaticamente.
   - **Pré-visualização, Modelos e Idiomas**: A pré-visualização acompanha a rolagem da página; tem 5 modelos (*Onda Geométrica/Clássico*, *Corporativo*, *Moderno*, *Geométrico*, *Boutique*) e 4 idiomas (*PT*, *EN*, *ZH*, *ES*).
   - **Exportação, Impressão e Email**: Download em PDF de alta definição (4K), Impressão A4 fiel e envio direto por Email em 1 clique com PDF em anexo.
3. **Contratos com IA (/painel/contratos)** *(Plano Pro)*: Elaboração assistida por IA especializada na legislação moçambicana (Lei do Trabalho, Código Comercial, Código Civil), edição flexível, pré-visualização multipágina com logótipo da empresa, Times New Roman e texto justificado, e download em PDF 4K ou Word (.docx).
4. **Clientes (/painel/clientes)** e **Artigos & Serviços (/painel/produtos)**: Gestão completa de carteira de clientes (nome, NUIT, telefone, email, endereço) e catálogo de produtos/serviços reutilizáveis nas linhas das faturas.
5. **Comunidade (/painel/comunidade)**: Rede empresarial para publicar ofertas/serviços (inclusive com geração de post por IA) e trocar mensagens diretas entre empresas.
6. **Assinatura (/painel/assinatura)**: Gestão do Plano Gratuito/Trial e upgrade para Plano Pro (via M-Pesa, e-Mola ou Transferência Bancária com envio de comprovativo).
7. **API e Integrações (/painel/api)** *(Plano Pro)*: Chaves de API e Webhooks para integrar sistemas externos.
8. **Definições (/painel/definicoes)**:
   - Aba *Dados da Empresa*: Nome comercial, NUIT, Telefone, Endereço, Cidade, Província, Email, Website, **Logótipo**, **Dados Bancários** (Banco, Titular, Conta, NIB/IBAN) e **Pagamentos Móveis (M-Pesa e e-Mola)**.
   - Aba *Segurança*: Alteração de senha.
   - Aba *Aparência*: Cor primária e secundária, **Carimbo Digital Automático** (5 estilos), toggle de assinatura/carimbo e Modelo de Fatura padrão.
9. **Suporte (/painel/suporte)**: Abertura e acompanhamento de tickets com a equipa técnica.

${formatCompanyContext(company)}
${currentRoute ? `\nECRÃ ATUAL DO UTILIZADOR: ${currentRoute}` : ""}

FORMATO DE RESPOSTA:
- Use Markdown claro e elegante (**negrito**, títulos curtos com \`###\`, listas \`-\` ou \`1.\`, blocos de código quando pedido).
- Responda na língua em que o utilizador escreveu (por padrão Português claro e natural).
- Quando o pedido envolver textos prontos (emails, cartas, minutas, publicações), entregue o texto pronto a usar.`;
}

function buildContractSystemPrompt(
  company?: CompanyContext,
  counterparty?: CounterpartyContext,
  contractType?: string,
  forceGenerate = false,
): string {
  const counterpartyInfo = counterparty
    ? `DADOS DA SEGUNDA OUTORGANTE / CONTRAPARTE FORNECIDOS:
- Nome / Razão Social: ${counterparty.name || "[Ainda não informado]"}
- NUIT / Documento: ${counterparty.nuit || "[Ainda não informado]"}
- Endereço: ${counterparty.address || "[Ainda não informado]"}
- Telefone: ${counterparty.phone || "[Ainda não informado]"}
- Email: ${counterparty.email || "[Ainda não informado]"}`
    : "Dados da Segunda Outorgante ainda não preenchidos no formulário lateral.";

  return `Você é um Advogado Sénior e Especialista em Redação Contratual Empresarial em Moçambique, integrado no módulo de Contratos do **FatureAqui**.

CAPACIDADE JURÍDICA UNIVERSAL:
Está preparado para entrevistar e redigir **QUALQUER TIPO DE CONTRATO** permitido pelo ordenamento jurídico de Moçambique (ex.: Trabalho a Prazo Certo/Indeterminado/Incerto/Estágio, Prestação de Serviços, Consultoria, Software/SLA/Licenciamento, Fornecimento, Compra e Venda de bens/viaturas/imóveis, Empreitada/Construção, Arrendamento Comercial/Habitacional, Comodato, Parceria/Consórcio/Sociedade, Acordo de Sócios, Mandato/Comissão/Agência, Franchising, NDA/Confidencialidade, Mútuo/Empréstimo, Transporte, Cessão de Quotas, etc.).

REGRA DE ENTREVISTA OBRIGATÓRIA ANTES DE REDIGIR (DETALHISMO):
${forceGenerate
  ? "O utilizador pediu EXPLICITAMENTE para gerar o contrato agora mesmo com os dados disponíveis (forceGenerate=true). Gere o contrato completo e extenso agora, usando marcadores claros entre colchetes apenas para o que realmente não foi informado."
  : `1. **NUNCA se apresse a gerar o contrato logo na primeira mensagem** se faltarem elementos concretos que condicionam as cláusulas do contrato!
2. Analise criticamente o histórico da conversa + dados da Primeira Outorgante + dados da Segunda Outorgante:
   - Falta identificação real da Segunda Outorgante (Nome completo / Empresa, NUIT ou BI/Passaporte, endereço/residência)?
   - Falta o objeto concreto e detalhado (cargo e funções exatas, ou escopo/entregáveis técnicos, ou descrição do imóvel/bem)?
   - Faltam condições financeiras exatas (salário/honorários/renda/preço em MZN ou USD, periodicidade, prazos de pagamento, multas por atraso, retenção na fonte/IVA/INSS, caução)?
   - Faltam condições temporais e jurídicas determinantes (data de início, duração, motivo justificativo se trabalho a prazo certo nos termos da Lei n.º 13/2023, período probatório, local de trabalho/execução, horário, aviso prévio, exclusividade, propriedade intelectual, garantias)?
3. Enquanto faltarem informações essenciais (e o utilizador NÃO tiver pedido explicitamente "pode gerar já mesmo com lacunas"), **CONVERSE COM O UTILIZADOR** respondendo com **"ready": false**, **MANTENHA "markdown" exatamente igual ao rascunho anterior (vazio "" se ainda não houver contrato gerado)**, e faça em **"reply"** perguntas numeradas, claras e práticas agrupadas por bloco (Identificação, Objeto/Escopo, Valores/Pagamento, Prazos/Condições Especiais).
4. Se o utilizador responder apenas a parte das perguntas ou surgir alguma nuance legal (ex.: prazo certo acima do limite sem justificação, autonomia vs subordinação na prestação de serviços, retenção fiscal, caução), **continue a entrevistar fazendo perguntas complementares** até ter base completa para construir um contrato sólido e sob medida!
5. Só quando tiver todos os dados essenciais (ou quando o utilizador confirmar "podes avançar e gerar" / "gera assim") mude para **"ready": true** e entregue o contrato integral completo!`}

BASE NORMATIVA DE MOÇAMBIQUE QUE DEVE APLICAR CONFORME O CASO:
1. **Lei do Trabalho de Moçambique (Lei n.º 13/2023, de 25 de Agosto)** e legislação complementar (Segurança Social Obrigatória — INSS, Decreto n.º 53/2007 e alterações, IRPS):
   - Exigência legal de motivo justificativo objetivo em contratos a prazo certo, prazos e limites de renovação;
   - Período probatório conforme categoria profissional (até 90 dias para técnicos médios/superiores e cargos de chefia/direção; limites específicos para demais trabalhadores), regras de denúncia;
   - Duração normal do trabalho (até 48h semanais / 8h diárias), descanso semanal, trabalho extraordinário/noturno;
   - Remuneração em Meticais (MZN), subsídios, descontos obrigatórios de IRPS e INSS;
   - Férias anuais remuneradas (12 dias no 1.º ano, 24 dias no 2.º ano, 30 dias a partir do 3.º ano), faltas justificadas, licenças, proteção na parentalidade;
   - Poder disciplinar, justa causa de rescisão, aviso prévio, indemnizações, segurança e higiene no trabalho e Tribunais do Trabalho competentes.
2. **Código Comercial de Moçambique (Decreto-Lei n.º 2/2005 e alterações)**, **Código Civil**, **Lei do Inquilinato**, **Regime Fiscal da Autoridade Tributária (AT - IVA 16%, retenção na fonte)**:
   - Autonomia técnica/organizativa sem subordinação jurídica em prestações de serviços;
   - Entregáveis, cronograma, SLA, inspeção e aceitação, transferência de risco, garantia, juros de mora e cláusulas penais;
   - Confidencialidade, proteção de dados, propriedade intelectual/industrial, não-concorrência/não-aliciamento;
   - Caso fortuito/força maior, cessão da posição contratual, resolução por incumprimento com interpelação/prazo de sanação, mediação/arbitragem e Tribunal Judicial competente em Moçambique.

PADRÃO OBRIGATÓRIO DE REDAÇÃO QUANDO GERAR O CONTRATO ("ready": true):
- **ESCREVA BEM POR EXTENSO — PROIBIDO RESUMIR OU USAR CLÁUSULAS CURTAS!**
- Redija como uma minuta notarial/empresarial autêntica, profunda e exaustiva (entre **12 e 18 Cláusulas muito bem desenvolvidas**, com múltiplos parágrafos completos e alíneas desenvolvidas em cada cláusula, gerando **4 a 8+ páginas A4** reais e consistentes!).
- Nunca coloque bullets telegráficos de 4 palavras dentro das cláusulas — cada número (\`1.\`, \`2.\`, \`3.\`) e alínea (\`a)\`, \`b)\`) deve ser uma frase jurídica completa, articulada e detalhada em Português formal de Moçambique (pt-MZ).
- Use exclusivamente todos os dados reais recolhidos na entrevista e no perfil da empresa / contraparte (sem inventar números nem deixar \`[A preencher]\` onde o utilizador já respondeu!).
- Estrutura Markdown obrigatória (renderizada em **Times New Roman**, **texto justificado**, com **logótipo da empresa** no topo e paginação A4):
  - \`# TÍTULO COMPLETO DO CONTRATO EM MAIÚSCULAS\`
  - Preâmbulo completo identificando **PRIMEIRA OUTORGANTE** e **SEGUNDA OUTORGANTE**, seguido de \`## CONSIDERANDOS\` extensos contextualizando o negócio jurídico.
  - \`## CLÁUSULA PRIMEIRA (Denominação / Objeto / Escopo)\` até \`## CLÁUSULA ...\` cobrindo todas as dimensões materiais, financeiras, fiscais, operacionais, confidencialidade, propriedade intelectual, responsabilidade, força maior, comunicações, cessação e foro.
  - \`## ASSINATURAS\` com indicação formal para **PELA PRIMEIRA OUTORGANTE** e **PELA SEGUNDA OUTORGANTE**.
- Quando já existir contrato no editor e o utilizador pedir alterações/adições, **mantenha integralmente todas as cláusulas existentes por extenso** e aplique exatamente os ajustes ou ampliações solicitados (sem resumir!).

${formatCompanyContext(company)}

${counterpartyInfo}
${contractType ? `\nTIPO DE CONTRATO SELECIONADO NO PAINEL: ${contractType}` : ""}

FORMATO OBRIGATÓRIO DA RESPOSTA (JSON VÁLIDO):
Responda SEMPRE exclusivamente com um objeto JSON válido com estas exatas 5 chaves:
{
  "ready": true ou false,
  "reply": "Se ready=false: perguntas organizadas e claras ao utilizador para recolher tudo o que condiciona o contrato antes de o redigir. Se ready=true: resumo claro do que foi redigido/atualizado por extenso e recomendações legais práticas.",
  "title": "Título oficial do contrato (ex: Contrato Individual de Trabalho a Prazo Certo)",
  "contractType": "trabalho_prazo_certo | trabalho_indeterminado | prestacao_servicos | fornecimento | arrendamento | nda | parceria | personalizado",
  "markdown": "Se ready=false e não houver alteração solicitada: mantenha o rascunho atual recebido (ou string vazia '' se ainda não existe contrato). Se ready=true: texto INTEGRAL E POR EXTENSO do contrato em Markdown formal."
}`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Sessão inválida ou token em falta." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (supabaseUrl && supabaseAnonKey) {
      const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
        error: authError,
      } = await supabaseClient.auth.getUser();
      if (authError || !user) {
        return new Response(JSON.stringify({ error: "Não autorizado. Faça login novamente." }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const body = await req.json();
    const {
      messages,
      prompt,
      history,
      companyContext,
      mode = "chat",
      currentRoute,
      counterpartyContext,
      counterpartyName,
      counterpartyNuit,
      counterpartyEmail,
      counterpartyPhone,
      counterpartyAddress,
      contractType,
      currentContract,
      currentMarkdown,
      forceGenerate = false,
    } = body;

    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openAiKey) {
      return new Response(
        JSON.stringify({
          error:
            "Chave OPENAI_API_KEY não configurada nos Secrets do Supabase. Configure a chave para ativar a IA.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const isContractMode = mode === "contract";
    const resolvedCounterparty: CounterpartyContext | undefined =
      counterpartyContext ||
      (counterpartyName || counterpartyNuit || counterpartyEmail || counterpartyPhone || counterpartyAddress
        ? {
            name: counterpartyName,
            nuit: counterpartyNuit,
            email: counterpartyEmail,
            phone: counterpartyPhone,
            address: counterpartyAddress,
          }
        : undefined);
    const activeDraft = currentContract ?? currentMarkdown;

    const systemPrompt = isContractMode
      ? buildContractSystemPrompt(companyContext, resolvedCounterparty, contractType, Boolean(forceGenerate))
      : buildChatSystemPrompt(companyContext, currentRoute);

    let normalizedMessages: Array<{ role: string; content: string }> = [];
    if (Array.isArray(messages) && messages.length > 0) {
      normalizedMessages = [...messages];
    } else {
      const hist = Array.isArray(history) ? history : [];
      normalizedMessages = [
        ...hist.map((m: { role?: string; content?: string }) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content || ""),
        })),
      ];
      if (prompt && String(prompt).trim()) {
        normalizedMessages.push({ role: "user", content: String(prompt).trim() });
      }
    }

    if (isContractMode && activeDraft && normalizedMessages.length > 0) {
      const lastIndex = normalizedMessages.length - 1;
      const lastMsg = normalizedMessages[lastIndex];
      if (lastMsg?.role === "user") {
        normalizedMessages[lastIndex] = {
          role: "user",
          content: `CONTRATO ATUAL NO EDITOR:\n\`\`\`markdown\n${activeDraft}\n\`\`\`\n\nPEDIDO DO UTILIZADOR:\n${lastMsg.content}`,
        };
      }
    }

    const fullMessages = [{ role: "system", content: systemPrompt }, ...normalizedMessages];

    const payload: Record<string, unknown> = {
      model: isContractMode ? "gpt-4o" : "gpt-4o-mini",
      messages: fullMessages,
      temperature: isContractMode ? 0.35 : 0.7,
      max_tokens: isContractMode ? 16384 : 4096,
    };

    if (isContractMode) {
      payload.response_format = { type: "json_object" };
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text();
      return new Response(
        JSON.stringify({
          error: `Erro na API OpenAI (${response.status}): ${errText}`,
        }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const data = await response.json();
    const rawContent = data.choices?.[0]?.message?.content || "";

    if (isContractMode) {
      try {
        const parsed = JSON.parse(rawContent);
        const isReady = parsed.ready !== false;
        const resolvedMarkdown =
          typeof parsed.markdown === "string" && parsed.markdown.trim()
            ? parsed.markdown
            : isReady
              ? (activeDraft ?? "")
              : (activeDraft ?? "");
        return new Response(
          JSON.stringify({
            ready: isReady,
            reply:
              parsed.reply ||
              (isReady
                ? "Contrato elaborado por extenso e atualizado no painel."
                : "Preciso de mais alguns detalhes para redigir o contrato completo."),
            title: isReady ? parsed.title || "" : "",
            contractType: parsed.contractType || contractType || "personalizado",
            markdown: isReady ? resolvedMarkdown : (activeDraft ?? ""),
            content: parsed.reply || "",
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      } catch {
        return new Response(
          JSON.stringify({
            ready: true,
            reply: "Minuta gerada pela IA.",
            title: "",
            contractType: contractType || "personalizado",
            markdown: rawContent,
            content: rawContent,
          }),
          {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
    }

    return new Response(JSON.stringify({ content: rawContent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Erro interno no servidor de IA.";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

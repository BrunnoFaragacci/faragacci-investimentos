import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── portfolio-insights ──────────────────────────────
// Recebe um resumo compacto (não os dados brutos da planilha) de uma seção
// da Análise de Carteira — Renda Fixa, Ações/FIIs ou a carteira inteira
// ("geral", só usada no modo dedicado "💡 Insights" da tela inicial) — e pede
// à API da Anthropic uma mensagem em primeira pessoa, como se o próprio
// assessor tivesse escrito, pronta para copiar e colar no e-mail ou
// WhatsApp do cliente. Modos de estilo (ver "modo"):
// - "chamar_atencao": mensagem fria, gatilhos de urgência/curiosidade, para
//   fazer o cliente responder.
// - "imparcial": observações equilibradas e sem viés — não escolhe pender
//   para o lado positivo nem negativo, só aponta o que for mais relevante
//   nos dados como realmente é.
// - "positiva"/"negativa": mesmo tom da imparcial, mas enviesando o
//   CONTEÚDO para os pontos favoráveis ou os pontos de atenção reais dos
//   dados — nunca inventando o que não está nos dados.
// - "custom": o assessor descreve o que quer via promptCustom.
//
// Suporta continuar a conversa (botão "Ajustar" no front-end): o cliente
// envia "mensagens" (o histórico já trocado) + "novaInstrucao", e a função
// devolve a resposta ajustada mais o histórico atualizado, para o front-end
// guardar e permitir mais um ajuste depois. Sem isso (primeira chamada),
// usa "resumo" para montar a mensagem inicial.
//
// Exige login (verify_jwt=true) para reduzir risco de abuso, já que cada
// chamada consome crédito pago na conta da Anthropic. No front-end, a
// chamada só acontece quando o assessor clica em um dos botões de modo
// (não automaticamente) — e esses botões só aparecem depois que o assessor
// clica em "Gerar Insights" (não vêm à mostra por padrão).

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODELO = "claude-haiku-4-5-20251001";
const MAX_TOKENS = 350;
const MAX_TOKENS_GERAL = 900;

interface ResumoRF {
  totalInvestido?: number;
  qtdAtivos?: number;
  prazoMedioAnos?: number;
  porIndexador?: Record<string, number>;
  maioresEmissores?: { emissor: string; valor: number }[];
}

interface ResumoRV {
  totalInvestido?: number;
  qtdAtivos?: number;
  dyMedioPct?: number;
  upsideMedioPct?: number;
  maioresPosicoes?: { ticker: string; valor: number; pesoPct: number }[];
  porSegmento?: Record<string, number>;
}

interface ResumoGeral {
  totalGeral?: number;
  porClasse?: Record<string, number>;
  rv?: ResumoRV;
  rf?: ResumoRF;
}

type Modo = "chamar_atencao" | "imparcial" | "positiva" | "negativa" | "custom";
const MODOS_VALIDOS: Modo[] = ["chamar_atencao", "imparcial", "positiva", "negativa", "custom"];

interface Mensagem {
  role: "user" | "assistant";
  content: string;
}

interface Payload {
  secao: "rf" | "rv" | "geral";
  resumo?: ResumoRF | ResumoRV | ResumoGeral;
  modo: Modo;
  promptCustom?: string | null;
  mensagens?: Mensagem[];
  novaInstrucao?: string;
}

function fBRL(v: number | undefined): string {
  if (typeof v !== "number" || isNaN(v)) return "não informado";
  return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function montarPromptRF(r: ResumoRF): string {
  const linhas: string[] = [];
  linhas.push(`Total investido em renda fixa: ${fBRL(r.totalInvestido)}`);
  if (typeof r.qtdAtivos === "number") linhas.push(`Quantidade de ativos: ${r.qtdAtivos}`);
  if (typeof r.prazoMedioAnos === "number") linhas.push(`Prazo médio até o vencimento: ${r.prazoMedioAnos.toFixed(1)} anos`);
  if (r.porIndexador) {
    const total = Object.values(r.porIndexador).reduce((a, b) => a + b, 0) || 1;
    const partes = Object.entries(r.porIndexador)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}: ${((v / total) * 100).toFixed(0)}% (${fBRL(v)})`);
    linhas.push(`Distribuição por indexador: ${partes.join(", ")}`);
  }
  if (r.maioresEmissores?.length) {
    const partes = r.maioresEmissores.slice(0, 5).map((e) => `${e.emissor} (${fBRL(e.valor)})`);
    linhas.push(`Maiores emissores: ${partes.join(", ")}`);
  }
  return linhas.join("\n");
}

function montarPromptRV(r: ResumoRV): string {
  const linhas: string[] = [];
  linhas.push(`Total investido em ações/FIIs: ${fBRL(r.totalInvestido)}`);
  if (typeof r.qtdAtivos === "number") linhas.push(`Quantidade de ativos: ${r.qtdAtivos}`);
  if (typeof r.dyMedioPct === "number") linhas.push(`Dividend Yield médio (12m): ${r.dyMedioPct.toFixed(2)}%`);
  if (typeof r.upsideMedioPct === "number") linhas.push(`Upside médio (XP): ${r.upsideMedioPct.toFixed(2)}%`);
  if (r.maioresPosicoes?.length) {
    const partes = r.maioresPosicoes.slice(0, 5).map((p) => `${p.ticker} (${p.pesoPct.toFixed(1)}% da carteira, ${fBRL(p.valor)})`);
    linhas.push(`Maiores posições: ${partes.join(", ")}`);
  }
  if (r.porSegmento) {
    const total = Object.values(r.porSegmento).reduce((a, b) => a + b, 0) || 1;
    const partes = Object.entries(r.porSegmento)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k, v]) => `${k}: ${((v / total) * 100).toFixed(0)}%`);
    linhas.push(`Distribuição por segmento: ${partes.join(", ")}`);
  }
  return linhas.join("\n");
}

function montarPromptGeral(r: ResumoGeral): string {
  const linhas: string[] = [];
  linhas.push(`Total geral da carteira (todas as classes): ${fBRL(r.totalGeral)}`);
  if (r.porClasse) {
    const total = Object.values(r.porClasse).reduce((a, b) => a + b, 0) || 1;
    const partes = Object.entries(r.porClasse)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}: ${((v / total) * 100).toFixed(0)}% (${fBRL(v)})`);
    linhas.push(`Distribuição por classe de ativo: ${partes.join(", ")}`);
  }
  if (r.rv) { linhas.push(""); linhas.push("Detalhes da parte de Ações/FIIs:"); linhas.push(montarPromptRV(r.rv)); }
  if (r.rf) { linhas.push(""); linhas.push("Detalhes da parte de Renda Fixa:"); linhas.push(montarPromptRF(r.rf)); }
  return linhas.join("\n");
}

const REGRAS_BASE = `Você é um assessor de investimentos brasileiro, escrevendo uma mensagem que ele mesmo vai enviar para o cliente — em primeira pessoa, como se você mesmo tivesse escrito.

Regras que valem sempre, em qualquer estilo:
- Nunca use markdown (nada de **, #, listas ou marcadores) — só texto corrido, pronto para copiar e colar no e-mail ou WhatsApp.
- Use literalmente "[nome]" como placeholder para o nome do cliente — você não sabe o nome real.
- Nunca proponha um percentual-alvo, uma meta numérica de rebalanceamento ou a troca de um ativo específico. Fique no nível de observação — os números e o plano de ação ficam para a conversa real entre o assessor e o cliente.
- Você recebe apenas um resumo agregado (números e proporções) da carteira — nunca o nome real do cliente.
- Nunca invente um fato, número ou qualidade que não esteja nos dados recebidos — o viés de estilo (positivo, negativo, etc., quando houver) é sobre O QUE VOCÊ ESCOLHE DESTACAR dentro dos dados reais, nunca sobre inventar algo que não está lá.`;

function montarEscopo(secao: Payload["secao"]): string {
  return secao === "geral"
    ? "Você vai comentar a carteira INTEIRA do cliente (todas as classes de ativos combinadas). Escolha os pontos mais relevantes — não precisa cobrir tudo."
    : "Você vai comentar só uma parte da carteira do cliente (a seção de dados a seguir). Escolha apenas 1 ou 2 pontos que mais chamam atenção — não tente cobrir tudo.";
}

function montarEstiloTomBase(secao: Payload["secao"]): string {
  const tamanho = secao === "geral" ? "Mensagem de tamanho moderado (5 a 7 parágrafos curtos)." : "Mensagem curta (2 a 3 parágrafos curtos).";
  return `Escreva em tom próximo, cordial e consultivo, como se você mesmo estivesse escrevendo para o cliente — sem ser chamativo nem usar gatilhos de urgência. Comece com uma saudação curta e natural (ex.: "Oi, [nome]! Tudo bem?"). Parágrafos curtos, fáceis de ler no celular. Termine convidando para uma conversa (ex.: "Podemos marcar um horário rápido para conversar sobre isso?") e uma despedida simples (ex.: "Abraço,"). ${tamanho}`;
}

function montarEstilo(modo: Modo, secao: Payload["secao"], promptCustom?: string | null): string {
  if (modo === "chamar_atencao") {
    return `Esta mensagem vai ser enviada de verdade por WhatsApp (ou outra plataforma de mensagem direta) para um cliente frio ou pouco engajado, com o objetivo de fazer ele responder. Ela PRECISA chamar a atenção de verdade: use gatilhos mentais de urgência, escassez ou receio de perda (ex.: algo que pode estar custando dinheiro ao cliente, um risco que ele talvez não tenha notado) — sem soar alarmista a ponto de parecer falso ou sensacionalista. A primeira frase já precisa despertar curiosidade — nada de gastar a abertura só com "oi, tudo bem?". Termine com uma pergunta direta que praticamente exija resposta. Seja bem mais curto que uma análise normal: no máximo 2 parágrafos curtos.`;
  }
  if (modo === "imparcial") {
    return montarEstiloTomBase(secao) + ` Seja rigorosamente IMPARCIAL: aponte as observações mais relevantes exatamente como os dados mostram, sejam elas favoráveis ou desfavoráveis — sem inclinar propositalmente o texto para o lado positivo ou negativo. Não escolha destacar só os pontos bons nem só os pontos de atenção: traga o que for mais relevante e verdadeiro nos dados, com isenção, como uma leitura neutra dos fatos.`;
  }
  if (modo === "positiva") {
    return montarEstiloTomBase(secao) + ` Dentre os pontos REAIS presentes nos dados, escolha e destaque os pontos POSITIVOS da carteira — bons indicadores, diversificação adequada, yield atrativo, disciplina de alocação, o que estiver indo bem. Tom otimista e encorajador. Se a carteira genuinamente não tiver nenhum ponto positivo relevante nos dados, diga isso com honestidade em vez de forçar um elogio vazio.`;
  }
  if (modo === "negativa") {
    return montarEstiloTomBase(secao) + ` Dentre os pontos REAIS presentes nos dados, escolha e destaque os pontos de ATENÇÃO da carteira — concentrações, indicadores fora do padrão, riscos que merecem cuidado. Tom cauteloso e construtivo (o objetivo é alertar para uma conversa útil, não assustar) — nunca alarmista. Se a carteira genuinamente não tiver nenhum ponto de atenção relevante nos dados, diga isso com honestidade em vez de inventar um problema.`;
  }
  return `Instrução do assessor sobre como esta mensagem deve ser (siga à risca, mas sem violar as regras acima): "${promptCustom || ""}"`;
}

function montarSystemPrompt(secao: Payload["secao"], modo: Modo, promptCustom?: string | null): string {
  return REGRAS_BASE + "\n\n" + montarEscopo(secao) + "\n\n" + montarEstilo(modo, secao, promptCustom);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método não permitido." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // somente usuário com sessão válida: a chave anônima, que é pública, não basta
  const aut = req.headers.get("authorization") || "";
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", { headers: { authorization: aut, apikey: Deno.env.get("SUPABASE_ANON_KEY")! } });
  if (!quem.ok) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "ANTHROPIC_API_KEY não configurada no projeto." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const payload = (await req.json()) as Payload;
    if (!payload || (payload.secao !== "rf" && payload.secao !== "rv" && payload.secao !== "geral")) {
      return new Response(JSON.stringify({ error: "Payload inválido: 'secao' deve ser 'rf', 'rv' ou 'geral'." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!MODOS_VALIDOS.includes(payload.modo)) {
      return new Response(JSON.stringify({ error: "Payload inválido: 'modo' deve ser um de: " + MODOS_VALIDOS.join(", ") + "." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const continuandoConversa = Array.isArray(payload.mensagens) && payload.mensagens.length > 0;

    let mensagens: Mensagem[];
    if (continuandoConversa) {
      if (!payload.novaInstrucao || !payload.novaInstrucao.trim()) {
        return new Response(JSON.stringify({ error: "Payload inválido: 'novaInstrucao' é obrigatória ao continuar a conversa." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      mensagens = [...payload.mensagens!, { role: "user", content: payload.novaInstrucao }];
    } else {
      if (!payload.resumo) {
        return new Response(JSON.stringify({ error: "Payload inválido: 'resumo' é obrigatório na primeira geração." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const dadosTexto = payload.secao === "rf"
        ? montarPromptRF(payload.resumo as ResumoRF)
        : payload.secao === "rv"
        ? montarPromptRV(payload.resumo as ResumoRV)
        : montarPromptGeral(payload.resumo as ResumoGeral);
      const tituloSecao = payload.secao === "rf" ? "Renda Fixa" : payload.secao === "rv" ? "Ações/FIIs" : "toda a carteira (todas as classes de ativos)";
      mensagens = [{ role: "user", content: `Dados da seção "${tituloSecao}" da carteira do cliente:\n\n${dadosTexto}` }];
    }

    const systemPrompt = montarSystemPrompt(payload.secao, payload.modo, payload.promptCustom);
    const maxTokens = payload.secao === "geral" ? MAX_TOKENS_GERAL : MAX_TOKENS;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: mensagens,
      }),
    });

    if (!resp.ok) {
      const textoErro = await resp.text();
      return new Response(JSON.stringify({ error: "Falha na API da Anthropic: HTTP " + resp.status + " — " + textoErro.slice(0, 300) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const dados = await resp.json();
    const texto = Array.isArray(dados.content)
      ? dados.content.map((b: { type: string; text?: string }) => (b.type === "text" ? b.text : "")).join("")
      : "";

    const mensagensAtualizadas: Mensagem[] = [...mensagens, { role: "assistant", content: texto.trim() }];

    return new Response(JSON.stringify({ insight: texto.trim(), mensagens: mensagensAtualizadas }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "Erro ao gerar mensagem: " + (e instanceof Error ? e.message : String(e)) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

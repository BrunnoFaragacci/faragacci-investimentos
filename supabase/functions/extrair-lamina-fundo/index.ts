import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { PDFDocument } from "npm:pdf-lib@1.17.1";

// ── extrair-lamina-fundo ──────────────────────────────
// Recebe o PDF da lâmina/prospecto de um fundo (base64) e usa a API da
// Anthropic (suporte nativo a documentos PDF + saída estruturada) para
// extrair os campos do formulário de cadastro de Fundos Cetipados. Exige
// login (verify_jwt=true) porque cada chamada consome crédito pago na conta
// da Anthropic. Usa Sonnet, não Haiku — testado com Haiku e ele errou o
// percentual de rentabilidade-alvo e não encontrou o tamanho do fundo em um
// documento real de 32 páginas; a precisão em números que vão direto para o
// cadastro compensa o custo maior aqui.
//
// Campos removidos do schema a pedido do usuário (nunca aparecem na lâmina):
// dia útil de pagamento, e-mail da gestora. "Últimos rendimentos pagos" nunca
// fez parte deste schema (é preenchido manualmente no formulário).
//
// Só as primeiras MAX_PAGINAS páginas do PDF são enviadas à Anthropic (a
// pedido do usuário, com aviso no formulário) — protege contra o custo de
// documentos incomumente longos. Como o custo é dominado pela entrada (número
// de páginas), isso só gera economia de verdade em lâminas com mais de
// MAX_PAGINAS páginas; lâminas mais curtas (a maioria) não são afetadas.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODELO = "claude-sonnet-5";
const MAX_TOKENS = 1200;
const MAX_PAGINAS = 50;

async function limitarPaginasPdf(base64: string): Promise<{ base64: string; paginasOriginais: number; truncado: boolean }> {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPaginas = doc.getPageCount();
  if (totalPaginas <= MAX_PAGINAS) {
    return { base64, paginasOriginais: totalPaginas, truncado: false };
  }

  const novoDoc = await PDFDocument.create();
  const indices = Array.from({ length: MAX_PAGINAS }, (_, i) => i);
  const paginasCopiadas = await novoDoc.copyPages(doc, indices);
  paginasCopiadas.forEach((p) => novoDoc.addPage(p));
  const novosBytes = await novoDoc.save();

  let binOut = "";
  const CHUNK = 8192;
  for (let i = 0; i < novosBytes.length; i += CHUNK) {
    binOut += String.fromCharCode(...novosBytes.subarray(i, i + CHUNK));
  }
  return { base64: btoa(binOut), paginasOriginais: totalPaginas, truncado: true };
}

const SCHEMA = {
  type: "object",
  properties: {
    nome: { type: ["string", "null"], description: "Nome completo do fundo. Normalmente aparece já na primeira página (capa/resumo) do documento." },
    gestora: { type: ["string", "null"], description: "Apenas o nome da GESTORA do fundo. Não inclua o administrador, custodiante ou escriturador, mesmo que apareçam juntos no documento — somente a gestora." },
    tipo: { type: ["string", "null"], description: "Tipo/segmento do fundo, ex.: Imobiliário, Agronegócio, Infraestrutura, Data Center, Crédito Privado, Hedge Fund, Logística, Papel/Recebivéis." },
    rentabilidadeAlvo: { type: ["string", "null"], description: "Rentabilidade-alvo/objetivo do fundo, no formato como aparece no documento, ex.: 'IPCA+10,20%' ou 'CDI+2%' ou 'Prefixado 15%'." },
    dataInicio: { type: ["string", "null"], description: "Corresponde à 'Data de Liquidação da Oferta' (ou nomenclatura equivalente, como 'Data de Liquidação' ou 'Data de Integralização'). Use especificamente essa data, no formato AAAA-MM-DD. Use null se essa data específica não constar no documento." },
    taxaAdministracao: { type: ["string", "null"], description: "Taxa de administração ao ano. Apenas o número com vírgula decimal, ex.: '1,20' (sem o símbolo %, sem 'a.a.')." },
    estrategia: { type: ["string", "null"], description: "Resumo objetivo da estratégia de alocação e da tese de investimento do fundo, em até 3 frases." },
    ativos: { type: ["string", "null"], description: "Principais ativos, projetos ou operações que compõem o fundo, em texto corrido separado por vírgulas." },
    tamanhoMM: { type: ["string", "null"], description: "Patrimônio líquido / tamanho do fundo em milhões de reais. Normalmente aparece já na primeira página (capa/resumo) do documento. Apenas o número com vírgula decimal, ex.: '250,5' (sem 'R$', sem 'MM', sem 'milhões')." }
  },
  required: ["nome", "gestora", "tipo", "rentabilidadeAlvo", "dataInicio", "taxaAdministracao", "estrategia", "ativos", "tamanhoMM"],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `Você extrai dados estruturados de lâminas e prospectos de fundos de investimento brasileiros (FIIs, fundos de crédito, agronegócio, infraestrutura etc.) para popular um formulário de cadastro.

Leia o documento PDF fornecido (pode ser um recorte das primeiras páginas do documento original) e extraia exatamente os campos do schema. Regras importantes:
- Se um campo não estiver claramente presente no documento, retorne null para ele. Nunca invente ou estime um valor que não esteja escrito no documento.
- Números devem vir exatamente como campos numéricos puros (sem símbolos de moeda, percentual ou unidades) conforme descrito em cada campo do schema.
- Se houver mais de uma taxa de administração (ex.: taxa máxima e taxa praticada), use a taxa efetivamente praticada/atual.`;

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

  // somente usuário master: cada chamada consome crédito pago, e a chave anônima, que é pública, não basta
  const credenciais = { authorization: req.headers.get("authorization") || "", apikey: Deno.env.get("SUPABASE_ANON_KEY")!, "content-type": "application/json" };
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/is_master", { method: "POST", headers: credenciais, body: "{}" });
  if (!quem.ok || (await quem.json()) !== true) {
    return new Response(JSON.stringify({ error: "Recurso restrito ao usuário master." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "ANTHROPIC_API_KEY não configurada no projeto." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const payload = await req.json();
    const pdfBase64 = payload?.pdfBase64;
    if (!pdfBase64 || typeof pdfBase64 !== "string") {
      return new Response(JSON.stringify({ error: "Payload inválido: 'pdfBase64' é obrigatório." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let pdfParaEnviar = pdfBase64;
    try {
      const resultado = await limitarPaginasPdf(pdfBase64);
      pdfParaEnviar = resultado.base64;
      if (resultado.truncado) {
        console.log("pdf_truncado", JSON.stringify({ paginasOriginais: resultado.paginasOriginais, paginasEnviadas: MAX_PAGINAS }));
      }
    } catch (e) {
      // Se não conseguir processar o PDF (formato incomum, criptografia sem
      // senha etc.), segue com o arquivo original em vez de falhar a extração.
      console.log("aviso_limitar_paginas", String(e instanceof Error ? e.message : e));
    }

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: MAX_TOKENS,
        thinking: { type: "disabled" },
        system: SYSTEM_PROMPT,
        output_config: { format: { type: "json_schema", schema: SCHEMA } },
        messages: [
          {
            role: "user",
            content: [
              { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfParaEnviar } },
              { type: "text", text: "Extraia os dados desse fundo conforme o schema configurado." },
            ],
          },
        ],
      }),
    });

    if (!resp.ok) {
      const textoErro = await resp.text();
      return new Response(JSON.stringify({ error: "Falha na API da Anthropic: HTTP " + resp.status + " — " + textoErro.slice(0, 500) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const dados = await resp.json();

    // Log do consumo real de tokens de cada chamada, para conferir custo nos
    // logs do Supabase (Edge Functions > extrair-lamina-fundo > Logs) sem
    // depender de estimativa.
    if (dados.usage) {
      console.log("uso_tokens", JSON.stringify({ modelo: MODELO, input: dados.usage.input_tokens, output: dados.usage.output_tokens }));
    }

    const textoResposta = Array.isArray(dados.content)
      ? dados.content.map((b: { type: string; text?: string }) => (b.type === "text" ? b.text : "")).join("")
      : "";

    let extraido: unknown;
    try {
      extraido = JSON.parse(textoResposta);
    } catch {
      return new Response(JSON.stringify({ error: "Não foi possível interpretar a resposta da IA." }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ dados: extraido }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "Erro ao extrair dados da lâmina: " + (e instanceof Error ? e.message : String(e)) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

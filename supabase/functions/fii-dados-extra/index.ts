import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── fii-dados-extra ──────────────────────────────────────────────────────
// Busca indicadores de FIIs no Investidor10 para uso como FALLBACK quando a
// Brapi não retorna o dado, ou (caso comprovado da Taxa de Administração e
// do Segmento) retorna um valor incorreto ou genérico demais. A Brapi é
// sempre a fonte prioritária; esta função só deve ser chamada pelo cliente
// para complementar/validar campos específicos. Não requer autenticação de
// conta do Investidor10 — usa apenas a página pública de cada FII.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

// Fase 2 (segurança): somente usuário com sessão válida (a chave anônima, que é
// pública, não basta).
// Chamadas internas entre funções usam a chave service_role do próprio projeto.
async function autorizado(req: Request): Promise<boolean> {
  const aut = req.headers.get("authorization") || "";
  if (!aut) return false;
  if (aut === "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
    headers: { authorization: aut, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
  });
  return quem.ok;
}

// Remove tags de script/estilo, converte fechamentos de bloco em quebras de
// linha (para preservar a separação "rótulo" / "valor" que existe no HTML
// original) e por fim remove as tags restantes, produzindo um texto simples
// equivalente ao que aparece visualmente na página.
function limparHtml(html: string): string {
  let texto = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  texto = texto.replace(/<\/(div|p|tr|td|th|li|h[1-6]|section|header|footer|span)>/gi, "\n");
  texto = texto.replace(/<br\s*\/?>/gi, "\n");
  texto = texto.replace(/<[^>]+>/g, " ");
  texto = texto
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&aacute;/gi, "á").replace(/&eacute;/gi, "é").replace(/&iacute;/gi, "í")
    .replace(/&oacute;/gi, "ó").replace(/&uacute;/gi, "ú").replace(/&atilde;/gi, "ã")
    .replace(/&otilde;/gi, "õ").replace(/&ccedil;/gi, "ç").replace(/&ecirc;/gi, "ê")
    .replace(/&ocirc;/gi, "ô").replace(/&aacute;/gi, "á").replace(/&Aacute;/gi, "Á")
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'");
  return texto
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0)
    .join("\n");
}

// Procura um rótulo (case-insensitive) e retorna o primeiro trecho que casa
// com regexValor dentro de uma janela de caracteres logo após o rótulo.
// Quando a página mostra "-" no lugar do valor, o campo está vazio: não se
// avança para o número do campo seguinte.
function extrairAposLabel(texto: string, label: string, regexValor: RegExp, janela = 200): string | null {
  const idx = texto.toUpperCase().indexOf(label.toUpperCase());
  if (idx === -1) return null;
  const trecho = texto.slice(idx + label.length, idx + label.length + janela);
  if (/^\s*:?\s*(R\$\s*)?-(?!\s*\d)/.test(trecho)) return null;
  const m = trecho.match(regexValor);
  return m ? m[0].trim() : null;
}

// A página do Investidor10 repete alguns rótulos (ex.: "Segmento" aparece
// também como link de filtro/navegação, com valores genéricos como
// "Tijolo"). O bloco confiável e específico do fundo começa em
// "INFORMAÇÕES SOBRE {TICKER}" e termina em "HISTÓRICO DE INDICADORES
// FUNDAMENTALISTAS". Extrair campos cadastrais dentro dessa janela evita
// colisão com esses links.
function extrairBlocoInformacoes(texto: string): string {
  const upper = texto.toUpperCase();
  const inicio = upper.indexOf("INFORMAÇÕES SOBRE");
  if (inicio === -1) return texto;
  const fim = upper.indexOf("HISTÓRICO DE INDICADORES", inicio);
  return texto.slice(inicio, fim === -1 ? inicio + 2000 : fim);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const tickerBruto = (url.searchParams.get("ticker") || "").trim();
  const ticker = tickerBruto.toLowerCase().replace(/[^a-z0-9]/g, "");

  if (!ticker) {
    return new Response(JSON.stringify({ error: "Parâmetro 'ticker' é obrigatório." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const resp = await fetch(`https://investidor10.com.br/fiis/${ticker}/`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!resp.ok) {
      throw new Error("HTTP " + resp.status);
    }

    const html = await resp.text();
    const texto = limparHtml(html);
    const blocoInfo = extrairBlocoInformacoes(texto);

    // Campos cadastrais do fundo: extraídos do bloco "Informações sobre",
    // que é específico do fundo e não colide com links de navegação.
    const segmento = extrairAposLabel(blocoInfo, "SEGMENTO", /.+/);
    // Classificação ANBIMA do fundo — "Fundo de Tijolo" (imóveis físicos),
    // "Fundo de Papel" (recebíveis/CRI), "Fundo Híbrido" ou "Fundo de
    // Fundos" (investe em outros FIIs). Vem no mesmo bloco cadastral do
    // Segmento, mas é um campo distinto e mais direto para a distinção que
    // o usuário do site precisa (Papel x Tijolo), já que o Segmento traz
    // uma categoria mais granular (ex.: "Logístico / Indústria / Galpões").
    const tipoFundo = extrairAposLabel(blocoInfo, "TIPO DE FUNDO", /.+/);
    const tipoGestao = extrairAposLabel(blocoInfo, "TIPO DE GESTÃO", /.+/);
    const taxaAdministracao =
      extrairAposLabel(blocoInfo, "TAXA DE ADMINISTRAÇÃO", /[\d.,]+%\s*a\.?a\.?/i) ||
      extrairAposLabel(texto, "TAXA DE ADMINISTRAÇÃO", /[\d.,]+%\s*a\.?a\.?/i);

    // Fundos encerrados ou incorporados ficam na página apenas como
    // histórico; os indicadores de mercado deixam de fazer sentido (ex.:
    // PATL11, com dividend yield de 29.800%) e não são devolvidos.
    const inativo = /n[ãa]o recebem mais atualiza/i.test(texto);
    const atual = (v: string | null) => (inativo ? null : v);

    const vacancia = atual(
      extrairAposLabel(blocoInfo, "VACÂNCIA", /[\d.,]+%/) ||
      extrairAposLabel(texto, "VACÂNCIA", /[\d.,]+%/));
    const valorPatrimonial = atual(extrairAposLabel(blocoInfo, "VALOR PATRIMONIAL", /R\$\s*[\d.,]+\s*(Bilh(ão|ões|oes)|Milh(ão|ões|oes)|Mil)?/i));
    const valPatrimonialPorCota = atual(extrairAposLabel(blocoInfo, "VAL. PATRIMONIAL P/ COTA", /R\$\s*[\d.,]+/i));
    const cotasEmitidas = atual(extrairAposLabel(blocoInfo, "COTAS EMITIDAS", /[\d.,]+/));
    const numeroCotistas = atual(
      extrairAposLabel(blocoInfo, "NUMERO DE COTISTAS", /[\d.,]+/) ||
      extrairAposLabel(blocoInfo, "NÚMERO DE COTISTAS", /[\d.,]+/));

    // Campos de mercado: buscados no texto completo (não fazem parte do
    // bloco "Informações sobre" e não têm rótulos ambíguos conhecidos).
    const pvp = atual(extrairAposLabel(texto, "P/VP", /[\d.,]+/));
    const dividendYield12m = atual(
      extrairAposLabel(texto, "YIELD 12 MESES", /[\d.,]+%/) ||
      extrairAposLabel(texto, "DY ATUAL", /[\d.,]+%/));
    const liquidezDiaria = atual(extrairAposLabel(texto, "LIQUIDEZ DIÁRIA", /R\$\s*[\d.,]+\s*[KMB]?/i));
    const cotacao = atual(extrairAposLabel(texto, ticker.toUpperCase() + " COTAÇÃO", /R\$\s*[\d.,]+/i));

    // Último rendimento pago por cota — usado como fallback de "Próximos
    // proventos" quando nem a Brapi tem data futura anunciada nem histórico
    // de pagamentos suficiente para estimar uma média (fundos novos/pequenos,
    // pouco cobertos pela Brapi). A página do Investidor10 traz esse valor
    // tanto no card de resumo ("ÚLTIMO RENDIMENTO") quanto, com outro rótulo,
    // na seção de dividendos ("DIVIDENDO") — tentamos os dois.
    const ultimoRendimento = atual(
      extrairAposLabel(texto, "ÚLTIMO RENDIMENTO", /R\$\s*[\d.,]+/i) ||
      extrairAposLabel(texto, "ULTIMO RENDIMENTO", /R\$\s*[\d.,]+/i) ||
      extrairAposLabel(texto, "DIVIDENDO", /R\$\s*[\d.,]+/i));

    const dados = {
      ticker: ticker.toUpperCase(),
      fonte: "investidor10",
      atualizadoEm: new Date().toISOString(),
      inativo,
      taxaAdministracao,
      vacancia,
      pvp,
      dividendYield12m,
      liquidezDiaria,
      valorPatrimonial,
      valPatrimonialPorCota,
      cotasEmitidas,
      numeroCotistas,
      cotacao,
      segmento,
      tipoFundo,
      tipoGestao,
      ultimoRendimento,
    };

    return new Response(JSON.stringify(dados), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "Falha ao consultar Investidor10: " + (e instanceof Error ? e.message : String(e)) }),
      { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

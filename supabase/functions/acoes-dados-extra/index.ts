import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── acoes-dados-extra ──────────────────────────────────────
// Busca P/L, P/VP, Dividend Yield (12m), ROE e Setor de ações no Investidor10
// para uso como FALLBACK quando a Brapi não retorna esses campos — o plano
// atual da Brapi bloqueia inteiramente os módulos defaultKeyStatistics/
// financialData (mesmo problema de plano já resolvido para FIIs pela
// fii-dados-extra), e summaryProfile.sector também vem ausente com alguma
// frequência, mesmo para ações comuns bem conhecidas. A Brapi é sempre a
// fonte prioritária; esta função só complementa quando ela não tiver o
// dado. Não requer autenticação — usa apenas a página pública de cada ação.
//
// P/L, P/VP, Dividend Yield e ROE vêm de atributos "data-indicator"/
// "data-current-value" já numéricos (ex.: data-indicator="P/VP"
// data-current-value="0.86"). O Setor não tem esse mesmo atributo — vem do
// parágrafo "Informações Adicionais", no formato fixo "está listada na
// Bolsa de Valores no setor de <a>SETOR</a> e no segmento <a>...</a>",
// confirmado em várias ações de setores diferentes.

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

function escaparRegex(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extrairIndicador(html: string, nomeIndicador: string): number | null {
  const re = new RegExp(
    'data-indicator="' + escaparRegex(nomeIndicador) + '"\\s+data-current-value="(-?[\\d.]+)"',
  );
  const m = html.match(re);
  if (!m) return null;
  const n = Number(m[1]);
  return isNaN(n) ? null : n;
}

function extrairSetor(html: string): string | null {
  const m = html.match(/no setor de\s*<a[^>]*>([^<]+)<\/a>/i);
  return m ? m[1].trim() : null;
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

    const resp = await fetch(`https://investidor10.com.br/acoes/${ticker}/`, {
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

    const dados = {
      ticker: ticker.toUpperCase(),
      fonte: "investidor10",
      atualizadoEm: new Date().toISOString(),
      pl: extrairIndicador(html, "P/L"),
      pvp: extrairIndicador(html, "P/VP"),
      dividendYield12m: extrairIndicador(html, "Dividend Yield"),
      roe: extrairIndicador(html, "ROE"),
      setor: extrairSetor(html),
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

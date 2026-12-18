import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── brapi-proxy ──────────────────────────────────────────────────────────
// Repassa chamadas à API da Brapi (https://brapi.dev/api/...) injetando o
// token de autenticação aqui, no servidor, para que ele nunca precise
// aparecer no código do site (visível a qualquer visitante via "Ver
// código-fonte da página"). O token real fica apenas nesta função.
//
// Fase 2 (segurança): exige usuário com sessão válida (ver autorizado()
// abaixo); a chave anônima pública não basta, para ninguém consumir a cota
// paga da Brapi chamando esta função por fora do site. O token da Brapi fica
// no segredo BRAPI_TOKEN do projeto, nunca neste código.
//
// Uso pelo cliente: chamar esta função com o mesmo caminho e os mesmos
// parâmetros de consulta usados diretamente em brapi.dev/api, sem o
// parâmetro "token" (ele é sempre definido aqui, sobrescrevendo qualquer
// valor eventualmente enviado pelo cliente). Exemplos:
//   .../functions/v1/brapi-proxy/quote/PETR4?fundamental=true
//   .../functions/v1/brapi-proxy/v2/fii/indicators?symbols=HGLG11,XPML11
//   .../functions/v1/brapi-proxy/v2/currency?currency=USD-BRL

// Token lido do segredo BRAPI_TOKEN do projeto (Fase 2: antes ficava
// embutido neste código; não voltar a embutir).
const BRAPI_TOKEN = Deno.env.get("BRAPI_TOKEN") || "";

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

  // O caminho recebido inclui o prefixo da própria função
  // (/functions/v1/brapi-proxy); tudo o que vem depois é o caminho real da
  // API da Brapi a ser repassado (ex.: "/quote/PETR4", "/v2/fii/indicators").
  const marcador = "/brapi-proxy";
  const idx = url.pathname.indexOf(marcador);
  const subCaminho = idx === -1 ? "" : url.pathname.slice(idx + marcador.length);

  if (!subCaminho || subCaminho === "/") {
    return new Response(JSON.stringify({ error: "Caminho da API da Brapi não informado." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Monta a URL final da Brapi, repassando todos os parâmetros de consulta
  // recebidos e sempre sobrescrevendo "token" com o valor real do servidor.
  const brapiUrl = new URL("https://brapi.dev/api" + subCaminho);
  url.searchParams.forEach((valor, chave) => {
    if (chave.toLowerCase() !== "token") brapiUrl.searchParams.set(chave, valor);
  });
  brapiUrl.searchParams.set("token", BRAPI_TOKEN);

  try {
    // Tempo-limite generoso: a Brapi ocasionalmente demora mais de 15s para
    // retornar dados fundamentalistas de vários tickers em uma única consulta
    // (endpoint /quote com fundamental=true), o que antes derrubava o lote
    // inteiro como erro no site mesmo quando a Brapi acabaria respondendo.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const resp = await fetch(brapiUrl.toString(), {
      headers: { "Authorization": "Bearer " + BRAPI_TOKEN },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const corpo = await resp.text();
    return new Response(corpo, {
      status: resp.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "Falha ao consultar a Brapi: " + (e instanceof Error ? e.message : String(e)) }),
      { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

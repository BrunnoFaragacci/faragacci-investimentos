import "jsr:@supabase/functions-js/edge-runtime.d.ts";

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

const BASE = "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais";

const INDICADORES = [
  { chave: "ipca", nome: "IPCA", unidade: "%" },
  { chave: "selic", nome: "Selic", unidade: "%" },
  { chave: "cambio", nome: "Câmbio", unidade: "R$" },
  { chave: "pib", nome: "PIB Total", unidade: "%" },
];

interface Leitura {
  ano: number;
  mediana: number | null;
  media: number | null;
  dataColeta: string | null;
  numeroRespondentes: number | null;
}

async function buscarIndicador(nome: string, ano: number): Promise<Leitura> {
  const filtro = `Indicador eq '${nome}' and DataReferencia eq '${ano}' and baseCalculo eq 0`;
  const url = BASE + "?$top=1&$format=json&$orderby=Data%20desc&$filter=" + encodeURIComponent(filtro);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    const item = (d.value && d.value[0]) || null;
    if (!item) return { ano, mediana: null, media: null, dataColeta: null, numeroRespondentes: null };
    return {
      ano,
      mediana: typeof item.Mediana === "number" ? item.Mediana : null,
      media: typeof item.Media === "number" ? item.Media : null,
      dataColeta: item.Data || null,
      numeroRespondentes: typeof item.numeroRespondentes === "number" ? item.numeroRespondentes : null,
    };
  } catch (_e) {
    return { ano, mediana: null, media: null, dataColeta: null, numeroRespondentes: null };
  }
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

  try {
    const anoAtual = new Date().getFullYear();
    const anos = [anoAtual, anoAtual + 1, anoAtual + 2, anoAtual + 3];

    const indicadores = await Promise.all(
      INDICADORES.map(async (ind) => {
        const leituras = await Promise.all(anos.map((ano) => buscarIndicador(ind.nome, ano)));
        return { chave: ind.chave, nome: ind.nome, unidade: ind.unidade, leituras };
      }),
    );

    let dataColeta: string | null = null;
    for (const ind of indicadores) {
      for (const l of ind.leituras) {
        if (l.dataColeta && (!dataColeta || l.dataColeta > dataColeta)) dataColeta = l.dataColeta;
      }
    }

    return new Response(
      JSON.stringify({ indicadores, dataColeta, atualizadoEm: new Date().toISOString() }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ erro: String(err instanceof Error ? err.message : err), indicadores: [] }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

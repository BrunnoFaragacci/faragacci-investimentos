import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// ── mapa-calor-historico ────────────────────────────────────────────────
// Mantém na tabela mapa_calor_historico os preços de referência usados pelo Mapa de
// Calor para calcular a variação por período (5D, 1M, 6M, YTD, 1A, 5A, MAX):
//  - diario: fechamentos dos últimos ~290 pregões
//  - mensal: fechamentos mensais dos últimos ~64 meses e primeiro registro disponível
//    (renovado a cada ~25 dias)
// Fonte: gráfico público do Yahoo Finance (preços ajustados por desdobramentos e
// grupamentos, sem ajuste por proventos). A Brapi não serve: o plano atual limita o
// histórico a 3 meses e a 1 ativo por requisição (a lista de ativos continua vindo dela).
// A função só consulta fontes externas para ativos “vencidos” (não atualizados desde o
// fechamento do último pregão, 18:30 de Brasília), então chamadas extras (do agendamento
// ou do site) não geram consumo. Processa um lote pequeno por invocação.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// Fase 2 (segurança): somente usuário com sessão válida (a chave anônima, que é
// pública, não basta) ou o agendamento interno com o segredo de cron.
// Chamadas internas entre funções usam a chave service_role do próprio projeto.
async function autorizado(req: Request): Promise<boolean> {
  const segredoCron = Deno.env.get("CRON_SECRET");
  if (segredoCron && req.headers.get("x-cron-secret") === segredoCron) return true;
  const aut = req.headers.get("authorization") || "";
  if (!aut) return false;
  if (aut === "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
    headers: { authorization: aut, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
  });
  return quem.ok;
}

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SB_URL, SB_KEY);
const BRAPI = SB_URL + "/functions/v1/brapi-proxy";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const LOTE = 12;
const REGEX_BASE = /^[A-Z0-9]{4}(3|4|5|6|11)$/;

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

// Relógio de Brasília (UTC-3) expresso nos campos UTC de um Date
function agoraBRT(): Date { return new Date(Date.now() - 3 * 3600 * 1000); }

// Instante (UTC) do último fechamento de referência: 18:30 de Brasília do último dia útil já encerrado
function limiteDiario(): Date {
  const b = agoraBRT();
  const minutos = b.getUTCHours() * 60 + b.getUTCMinutes();
  const base = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
  if (minutos < 18 * 60 + 30) base.setUTCDate(base.getUTCDate() - 1);
  while (base.getUTCDay() === 0 || base.getUTCDay() === 6) base.setUTCDate(base.getUTCDate() - 1);
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 21, 30)); // 18:30 BRT
}

async function comTimeout(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try { return await fetch(url, { headers, signal: ctrl.signal }); } finally { clearTimeout(t); }
}
async function brapi(caminho: string): Promise<any> {
  const r = await comTimeout(BRAPI + caminho, { Authorization: "Bearer " + SB_KEY });
  return await r.json();
}

const num2 = (v: number) => Math.round(v * 10000) / 10000;
function dataBRT(segundos: number) {
  const d = new Date((segundos - 3 * 3600) * 1000);
  return { a: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

async function yahoo(ticker: string, range: string, interval: string): Promise<{ ts: number[]; open: (number | null)[]; close: (number | null)[] } | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.SA?range=${range}&interval=${interval}&includePrePost=false`;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const r = await comTimeout(url, { "User-Agent": UA });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const res = j?.chart?.result?.[0];
      if (!res) return null;
      const q = res.indicators?.quote?.[0] || {};
      return { ts: res.timestamp || [], open: q.open || [], close: q.close || [] };
    } catch (_e) {
      if (tentativa === 2) throw _e;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  return null;
}

async function atualizarUniverso(): Promise<number> {
  const tickers = new Set<string>();
  for (let p = 1; p <= 4; p++) {
    try {
      const j = await brapi(`/quote/list?type=stock&limit=200&page=${p}&sortBy=volume&sortOrder=desc`);
      for (const s of (j?.stocks || [])) {
        if (REGEX_BASE.test(s.stock) && s.close * s.volume >= 100000) tickers.add(s.stock);
      }
    } catch (_e) { /* segue com o que foi obtido */ }
  }
  if (!tickers.size) return 0;
  const linhas = Array.from(tickers).map((t) => ({ ticker: t }));
  await admin.from("mapa_calor_historico").upsert(linhas, { onConflict: "ticker", ignoreDuplicates: true });
  return linhas.length;
}

async function atualizarTicker(ticker: string, precisaMensal: boolean) {
  const agora = new Date().toISOString();
  const d = await yahoo(ticker, "2y", "1d");
  const diario: number[][] = [];
  if (d) {
    for (let i = 0; i < d.ts.length; i++) {
      const c = d.close[i];
      if (typeof c !== "number") continue;
      const x = dataBRT(d.ts[i]);
      diario.push([x.a * 10000 + x.m * 100 + x.d, num2(c)]);
    }
  }
  const recorte = diario.slice(-290);
  const atualiza: Record<string, unknown> = { ticker, diario: recorte, diario_em: agora, atualizado_em: agora };
  if (recorte.length) {
    const u = recorte[recorte.length - 1][0];
    atualiza.ultimo_pregao = `${Math.floor(u / 10000)}-${String(Math.floor((u % 10000) / 100)).padStart(2, "0")}-${String(u % 100).padStart(2, "0")}`;
  }
  if (precisaMensal) {
    try {
      const m = await yahoo(ticker, "max", "1mo");
      if (m) {
        const mensal: number[][] = [];
        let primeiro: number[] | null = null;
        for (let i = 0; i < m.ts.length; i++) {
          const x = dataBRT(m.ts[i]);
          const o = m.open[i], c = m.close[i];
          if (!primeiro && (typeof o === "number" || typeof c === "number")) primeiro = [x.a * 10000 + x.m * 100 + x.d, num2((typeof o === "number" ? o : c) as number)];
          if (typeof c === "number") mensal.push([x.a * 100 + x.m, num2(c)]);
        }
        atualiza.mensal = mensal.slice(-64);
        atualiza.primeiro = primeiro;
        atualiza.mensal_em = agora;
      }
    } catch (_e) { /* mantém o mensal anterior */ }
  }
  await admin.from("mapa_calor_historico").upsert(atualiza, { onConflict: "ticker" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  try {
    const limite = limiteDiario().toISOString();
    const { count: total } = await admin.from("mapa_calor_historico").select("ticker", { count: "exact", head: true });
    const { count: vencidos0 } = await admin.from("mapa_calor_historico").select("ticker", { count: "exact", head: true })
      .or(`diario_em.is.null,diario_em.lt.${limite}`);
    let universo = 0;
    // início de um ciclo (tabela vazia ou todos vencidos): renova a lista de ativos
    if (!total || total < 100 || (vencidos0 !== null && vencidos0 === total)) universo = await atualizarUniverso();

    const { data: lote } = await admin.from("mapa_calor_historico").select("ticker,mensal_em")
      .or(`diario_em.is.null,diario_em.lt.${limite}`)
      .order("diario_em", { ascending: true, nullsFirst: true }).limit(LOTE);
    let processados = 0, falhas = 0;
    const limiteMensal = Date.now() - 25 * 24 * 3600 * 1000;
    for (const l of (lote || [])) {
      try {
        const precisaMensal = !l.mensal_em || new Date(l.mensal_em).getTime() < limiteMensal;
        await atualizarTicker(l.ticker, precisaMensal);
        processados++;
      } catch (_e) { falhas++; /* tenta de novo na próxima invocação */ }
    }
    const { count: restantes } = await admin.from("mapa_calor_historico").select("ticker", { count: "exact", head: true })
      .or(`diario_em.is.null,diario_em.lt.${limite}`);
    return json({ total: total || 0, universo, processados, falhas, restantes: restantes || 0, limite });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

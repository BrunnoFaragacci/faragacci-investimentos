import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── cotacoes-yahoo ────────────────────────────────────────────────
// Cotação atual e variação do dia de ativos fora da B3 (ações dos EUA, ETFs, moedas e
// criptomoedas), usados nas listas de favoritos do Mapa de Calor. A Brapi (plano atual)
// só cobre a B3 e aceita 1 ativo por requisição; aqui a fonte é o gráfico público do
// Yahoo Finance. Uso: GET ?s=AAPL,SPY,USDBRL=X,BTC-USD (até 30 símbolos no formato Yahoo).
// Resposta: { cotacoes: { SIMBOLO: { nome, preco, anterior, variacao, moeda, tipo, hora } },
//             naoEncontrados: [...] }. Cache em memória de 30 s por símbolo.
// Com &historico=1 (até 12 símbolos), devolve em vez disso os preços de referência para o
// cálculo da variação por período (5D, 1M, 6M, YTD, 1A, 5A, MAX):
//             { historico: { SIMBOLO: { diario: [[AAAAMMDD, fechamento]], mensal: [[AAAAMM, fechamento]],
//               primeiro: [AAAAMMDD, preço], ultimo: AAAAMMDD, moeda, dividendos: [[AAAAMMDD (data ex), valor bruto por cota]] } },
//               naoEncontrados: [...], falhas: [...] }.
// Cache em memória de 30 min por símbolo. As datas seguem o fuso do mercado de cada ativo.
// Com ?logo=AAPL devolve a imagem do logotipo (retransmitida do Parqet, com CORS liberado) para
// que o navegador possa desenhá-la em um canvas na cópia do mapa como imagem.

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
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const REGEX_SIMBOLO = /^[A-Z0-9.^=-]{1,15}$/;
const cache = new Map<string, { ts: number; valor: any }>();
const cacheHist = new Map<string, { ts: number; valor: any }>();

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function consultar(simbolo: string): Promise<any | null> {
  const c = cache.get(simbolo);
  if (c && Date.now() - c.ts < 30000) return c.valor;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=1d&interval=1d&includePrePost=false`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (r.status === 404) { cache.set(simbolo, { ts: Date.now(), valor: null }); return null; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const m = j?.chart?.result?.[0]?.meta;
    if (!m || typeof m.regularMarketPrice !== "number") { cache.set(simbolo, { ts: Date.now(), valor: null }); return null; }
    const anterior = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : (typeof m.previousClose === "number" ? m.previousClose : null);
    const valor = {
      nome: m.longName || m.shortName || simbolo,
      preco: m.regularMarketPrice,
      anterior,
      variacao: anterior ? (m.regularMarketPrice / anterior - 1) * 100 : null,
      moeda: m.currency || "",
      tipo: m.instrumentType || "",
      hora: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    };
    cache.set(simbolo, { ts: Date.now(), valor });
    return valor;
  } finally { clearTimeout(t); }
}

// ── Histórico por período ──
const num4 = (v: number) => Math.round(v * 10000) / 10000;

// range "tudo": todo o histórico por period1/period2, pois com range=max o Yahoo ignora o
// intervalo mensal e devolve pontos semanais.
async function graficoYahoo(simbolo: string, range: string, interval: string, extra = ""): Promise<any | null> {
  const janela = range === "tudo" ? `period1=0&period2=${Math.floor(Date.now() / 1000)}` : `range=${range}`;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?${janela}&interval=${interval}&includePrePost=false${extra}`;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      return j?.chart?.result?.[0] || null;
    } catch (e) {
      if (tentativa === 2) throw e;
      await new Promise((res) => setTimeout(res, 500));
    } finally { clearTimeout(t); }
  }
  return null;
}

// Data (AAAAMMDD) no fuso do mercado do ativo (gmtoffset informado pelo Yahoo)
function dataLocal(segundos: number, gmtoffset: number) {
  const d = new Date((segundos + gmtoffset) * 1000);
  return { a: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

async function consultarHistorico(simbolo: string): Promise<any | null> {
  const c = cacheHist.get(simbolo);
  if (c && Date.now() - c.ts < 30 * 60 * 1000) return c.valor;
  const dia = await graficoYahoo(simbolo, "2y", "1d", "&events=div");
  if (!dia) { cacheHist.set(simbolo, { ts: Date.now(), valor: null }); return null; }
  const off = typeof dia.meta?.gmtoffset === "number" ? dia.meta.gmtoffset : 0;
  const q = dia.indicators?.quote?.[0] || {};
  const ts: number[] = dia.timestamp || [];
  const diario: number[][] = [];
  for (let i = 0; i < ts.length; i++) {
    const cl = q.close?.[i];
    if (typeof cl !== "number") continue;
    const x = dataLocal(ts[i], off);
    diario.push([x.a * 10000 + x.m * 100 + x.d, num4(cl)]);
  }
  if (!diario.length) { cacheHist.set(simbolo, { ts: Date.now(), valor: null }); return null; }
  const dividendos: number[][] = (Object.values(dia.events?.dividends || {}) as any[])
    .filter((v) => typeof v?.amount === "number" && typeof v?.date === "number")
    .map((v) => { const x = dataLocal(v.date, off); return [x.a * 10000 + x.m * 100 + x.d, Math.round(v.amount * 1000000) / 1000000]; })
    .sort((a, b) => a[0] - b[0]);
  let mensal: number[][] = [];
  let primeiro: number[] | null = null;
  try {
    const mes = await graficoYahoo(simbolo, "tudo", "1mo");
    if (mes) {
      const off2 = typeof mes.meta?.gmtoffset === "number" ? mes.meta.gmtoffset : off;
      const qm = mes.indicators?.quote?.[0] || {};
      const tm: number[] = mes.timestamp || [];
      const porMes = new Map<number, number>();   // um fechamento por mês: o mais recente
      for (let i = 0; i < tm.length; i++) {
        const x = dataLocal(tm[i], off2);
        const o = qm.open?.[i], cl = qm.close?.[i];
        if (!primeiro && (typeof o === "number" || typeof cl === "number")) primeiro = [x.a * 10000 + x.m * 100 + x.d, num4((typeof o === "number" ? o : cl) as number)];
        if (typeof cl === "number") porMes.set(x.a * 100 + x.m, num4(cl));
      }
      mensal = Array.from(porMes.entries()).slice(-64);
    }
  } catch (_e) { /* mantém apenas o diário */ }
  const valor = { diario: diario.slice(-290), mensal, primeiro, ultimo: diario[diario.length - 1][0], moeda: dia.meta?.currency || "", dividendos };
  cacheHist.set(simbolo, { ts: Date.now(), valor });
  return valor;
}

async function logotipo(simbolo: string): Promise<Response> {
  if (!REGEX_SIMBOLO.test(simbolo)) return json({ error: "Símbolo inválido." }, 400);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(`https://assets.parqet.com/logos/symbol/${encodeURIComponent(simbolo)}?format=png`, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (!r.ok) return json({ error: "Logotipo não encontrado." }, 404);
    const tipo = r.headers.get("content-type") || "image/png";
    if (!tipo.startsWith("image/")) return json({ error: "Logotipo não encontrado." }, 404);
    return new Response(await r.arrayBuffer(), { status: 200, headers: { ...corsHeaders, "Content-Type": tipo, "Cache-Control": "private, max-age=86400" } });
  } catch (_e) {
    return json({ error: "Falha ao obter o logotipo." }, 502);
  } finally { clearTimeout(t); }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const url = new URL(req.url);
  const logo = (url.searchParams.get("logo") || "").trim().toUpperCase();
  if (logo) return await logotipo(logo);
  const historicoModo = url.searchParams.get("historico") === "1";
  const simbolos = Array.from(new Set((url.searchParams.get("s") || "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean))).slice(0, historicoModo ? 12 : 30);
  if (!simbolos.length) return json({ error: "Parâmetro 's' é obrigatório." }, 400);
  const invalidos = simbolos.filter((x) => !REGEX_SIMBOLO.test(x));
  if (invalidos.length) return json({ error: "Símbolo inválido: " + invalidos.join(", ") }, 400);

  const cotacoes: Record<string, unknown> = {};
  const historico: Record<string, unknown> = {};
  const naoEncontrados: string[] = [];
  const falhas: string[] = [];
  const fila = simbolos.slice();
  async function trabalhador() {
    while (fila.length) {
      const s = fila.shift() as string;
      try {
        if (historicoModo) {
          const h = await consultarHistorico(s);
          if (h) historico[s] = h; else naoEncontrados.push(s);
        } else {
          const v = await consultar(s);
          if (v) cotacoes[s] = v; else naoEncontrados.push(s);
        }
      } catch (_e) { falhas.push(s); }
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
  return json(historicoModo ? { historico, naoEncontrados, falhas } : { cotacoes, naoEncontrados, falhas });
});

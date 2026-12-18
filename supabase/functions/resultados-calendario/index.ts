import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ── resultados-calendario ───────────────────────────────────
// Data da próxima divulgação de resultado trimestral de ações da B3.
// A Brapi não fornece calendário de resultados; a fonte usada é o módulo
// calendarEvents do Yahoo Finance (requer cookie + crumb, obtidos e
// guardados em memória). Quando o Yahoo não informa a data (ex.: PETR4,
// ITUB4), estima-se a partir do último trimestre divulgado (módulo
// earningsHistory): fim do próximo trimestre + 40 dias (+ 60 dias no 4T,
// prazo maior das demonstrações anuais) — retornada com estimada=true.
// Uso: GET ?tickers=VALE3,WEGE3 (até 40 tickers). Sem autenticação.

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
const TTL_RESULTADO_MS = 6 * 60 * 60 * 1000;
const TTL_SESSAO_MS = 30 * 60 * 1000;

type Resultado = {
  data: string | null;
  estimada: boolean;
  fonte: "yahoo" | "estimativa" | null;
  trimestre: string | null;
};

let sessao: { cookie: string; crumb: string; ts: number } | null = null;
const cache = new Map<string, { ts: number; valor: Resultado }>();

async function obterSessao(forcar = false): Promise<{ cookie: string; crumb: string }> {
  if (!forcar && sessao && Date.now() - sessao.ts < TTL_SESSAO_MS) return sessao;
  const r1 = await fetch("https://fc.yahoo.com", { headers: { "User-Agent": UA }, redirect: "manual" });
  const cookies = (r1.headers as any).getSetCookie ? (r1.headers as any).getSetCookie() : [];
  const cookie = cookies.map((c: string) => c.split(";")[0]).join("; ");
  await r1.text().catch(() => "");
  const r2 = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: { "User-Agent": UA, "Cookie": cookie },
  });
  const crumb = (await r2.text()).trim();
  if (!r2.ok || !crumb || crumb.includes("<")) throw new Error("Não foi possível obter a sessão do Yahoo.");
  sessao = { cookie, crumb, ts: Date.now() };
  return sessao;
}

function isoDeEpoch(seg: number): string {
  return new Date(seg * 1000).toISOString().slice(0, 10);
}

// Rótulo do trimestre de referência de uma divulgação: último fim de
// trimestre anterior à data (ex.: 2026-10-29 → 3T26).
function rotuloTrimestre(iso: string): string {
  const [a, m] = iso.split("-").map(Number);
  let q = Math.floor((m - 1) / 3); // trimestre em curso (0..3)
  let ano = a;
  if (q === 0) { q = 4; ano = a - 1; }
  return q + "T" + String(ano).slice(2);
}

function somarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function estimarPelaHistoria(trimestresIso: string[], hojeIso: string): string | null {
  if (!trimestresIso.length) return null;
  const ultimo = trimestresIso.slice().sort().pop() as string;
  let [a, m] = ultimo.split("-").map(Number);
  // avança trimestre a trimestre até a estimativa cair no futuro
  for (let i = 0; i < 8; i++) {
    m += 3;
    if (m > 12) { m -= 12; a += 1; }
    const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); // último dia do mês m
    const ehQ4 = m === 12;
    const est = somarDias(fim, ehQ4 ? 60 : 40);
    if (est >= hojeIso) return est;
  }
  return null;
}

async function consultarYahoo(ticker: string, hojeIso: string): Promise<Resultado> {
  const vazio: Resultado = { data: null, estimada: false, fonte: null, trimestre: null };
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const s = await obterSessao(tentativa > 0);
    const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}.SA` +
      `?modules=calendarEvents,earningsHistory&crumb=${encodeURIComponent(s.crumb)}`;
    const resp = await fetch(url, { headers: { "User-Agent": UA, "Cookie": s.cookie } });
    if (resp.status === 401 || resp.status === 403) { sessao = null; continue; }
    if (!resp.ok) return vazio;
    const json = await resp.json();
    const res = json?.quoteSummary?.result?.[0];
    if (!res) return vazio;

    const datas: number[] = (res.calendarEvents?.earnings?.earningsDate || [])
      .map((d: { raw?: number }) => d.raw)
      .filter((n: unknown) => typeof n === "number");
    const futuras = datas.map(isoDeEpoch).filter((d: string) => d >= hojeIso).sort();
    if (futuras.length) {
      return {
        data: futuras[0],
        estimada: !!res.calendarEvents?.earnings?.isEarningsDateEstimate,
        fonte: "yahoo",
        trimestre: rotuloTrimestre(futuras[0]),
      };
    }
    const trimestres: string[] = (res.earningsHistory?.history || [])
      .map((h: { quarter?: { raw?: number } }) => h.quarter?.raw)
      .filter((n: unknown) => typeof n === "number")
      .map(isoDeEpoch);
    const est = estimarPelaHistoria(trimestres, hojeIso);
    if (est) return { data: est, estimada: true, fonte: "estimativa", trimestre: rotuloTrimestre(est) };
    return vazio;
  }
  return vazio;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const url = new URL(req.url);
  const tickers = Array.from(new Set(
    (url.searchParams.get("tickers") || url.searchParams.get("ticker") || "")
      .split(",").map((t) => t.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")).filter(Boolean),
  )).slice(0, 40);
  if (!tickers.length) return json({ error: "Parâmetro 'tickers' é obrigatório." }, 400);

  const hojeIso = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); // data em Brasília
  const resultados: Record<string, Resultado> = {};
  const fila = tickers.slice();

  async function trabalhador() {
    while (fila.length) {
      const t = fila.shift() as string;
      const c = cache.get(t);
      if (c && Date.now() - c.ts < TTL_RESULTADO_MS && (!c.valor.data || c.valor.data >= hojeIso)) {
        resultados[t] = c.valor;
        continue;
      }
      try {
        const v = await consultarYahoo(t, hojeIso);
        resultados[t] = v;
        cache.set(t, { ts: Date.now(), valor: v });
      } catch (_e) {
        resultados[t] = { data: null, estimada: false, fonte: null, trimestre: null };
      }
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);

  return json({ fonte: "yahoo", atualizadoEm: new Date().toISOString(), resultados });
});

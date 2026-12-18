import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { strFromU8, unzipSync } from "npm:fflate@0.8.2";

// ── fii-composicao-cvm-sync ─────────────────────────────────────────────
// Fallback gratuito e direto na fonte para a composição patrimonial dos
// FIIs (Portfólio dos FIIs na Análise de Carteira), usado quando o endpoint
// /v2/fii/reports da Brapi retorna FEATURE_NOT_AVAILABLE (o plano atual só
// libera esse relatório para poucos tickers). A CVM publica o mesmo dado
// de origem — o Informe Mensal Estruturado, arquivo "ativo_passivo" — em
// dados.cvm.gov.br, gratuito e atualizado semanalmente, para todos os FIIs
// do país, indexado por CNPJ (não por ticker).
//
// O CNPJ de cada fundo já é obtido de graça pelo site na chamada de base à
// Brapi (summaryProfile.cnpj), que nunca é bloqueada pelo plano — por isso
// esta tabela é indexada por CNPJ e o casamento com o ticker acontece no
// front-end, não aqui.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

function paraNumero(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

function somenteDigitos(v: string | undefined): string {
  return (v || "").replace(/\D/g, "");
}

type Linha = {
  cnpj: string;
  chaveOrdenacao: string; // referencia + versão, para comparar qual é a mais recente
  referencia: string; // ISO yyyy-mm-dd
  caixaRendaFixa: number;
  imoveis: number;
  criLci: number;
  cotasFii: number;
  recebiveis: number;
};

// Lê o CSV "ativo_passivo" (separador ";", decimal ".") e devolve, por
// CNPJ, apenas a linha do informe mais recente (maior Data_Referencia; em
// caso de empate, maior Versao — resubmissões corrigem o mesmo mês).
function parseAtivoPassivoCsv(texto: string): Map<string, Linha> {
  const maisRecentes = new Map<string, Linha>();
  const linhas = texto.split(/\r?\n/);
  if (!linhas.length) return maisRecentes;

  const header = linhas[0].split(";");
  const idx = (nome: string) => header.indexOf(nome);

  const iCnpj = idx("CNPJ_Fundo_Classe");
  const iRef = idx("Data_Referencia");
  const iVersao = idx("Versao");
  const iDisponibilidades = idx("Disponibilidades");
  const iTitulosPublicos = idx("Titulos_Publicos");
  const iTitulosPrivados = idx("Titulos_Privados");
  const iFundosRendaFixa = idx("Fundos_Renda_Fixa");
  const iImoveis = idx("Direitos_Bens_Imoveis");
  const iAcoesSocFII = idx("Acoes_Sociedades_Atividades_FII");
  const iCotasSocFII = idx("Cotas_Sociedades_Atividades_FII");
  const iCRI = idx("CRI");
  const iCRICRA = idx("CRI_CRA");
  const iLetrasHip = idx("Letras_Hipotecarias");
  const iLCI = idx("LCI");
  const iLCILCA = idx("LCI_LCA");
  const iLIG = idx("LIG");
  const iFII = idx("FII");
  const iValoresReceber = idx("Valores_Receber");

  if (iCnpj === -1 || iRef === -1) return maisRecentes;

  for (let i = 1; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha) continue;
    const cols = linha.split(";");
    if (cols.length < header.length) continue;

    const cnpj = somenteDigitos(cols[iCnpj]);
    const referencia = (cols[iRef] || "").slice(0, 10);
    if (!cnpj || referencia.length !== 10) continue;

    const versao = iVersao !== -1 ? paraNumero(cols[iVersao]) : 0;
    const chaveOrdenacao = referencia + "." + String(versao).padStart(4, "0");

    const atual = maisRecentes.get(cnpj);
    if (atual && atual.chaveOrdenacao >= chaveOrdenacao) continue;

    maisRecentes.set(cnpj, {
      cnpj,
      chaveOrdenacao,
      referencia,
      caixaRendaFixa:
        paraNumero(cols[iDisponibilidades]) +
        paraNumero(cols[iTitulosPublicos]) +
        paraNumero(cols[iTitulosPrivados]) +
        paraNumero(cols[iFundosRendaFixa]),
      imoveis:
        paraNumero(cols[iImoveis]) +
        paraNumero(cols[iAcoesSocFII]) +
        paraNumero(cols[iCotasSocFII]),
      criLci:
        paraNumero(cols[iCRI]) +
        paraNumero(cols[iCRICRA]) +
        paraNumero(cols[iLetrasHip]) +
        paraNumero(cols[iLCI]) +
        paraNumero(cols[iLCILCA]) +
        paraNumero(cols[iLIG]),
      cotasFii: paraNumero(cols[iFII]),
      recebiveis: paraNumero(cols[iValoresReceber]),
    });
  }

  return maisRecentes;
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
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    // O ano corrente pode ainda não ter nenhum informe publicado (ex.: nos
    // primeiros dias de janeiro, antes do envio de dezembro do ano
    // anterior) — por isso sempre consolidamos também o ano anterior e
    // ficamos com a linha mais recente entre os dois para cada fundo.
    const anoAtual = new Date().getUTCFullYear();
    const anos = [anoAtual, anoAtual - 1];

    const consolidado = new Map<string, Linha>();
    const anosProcessados: number[] = [];

    for (const ano of anos) {
      const url = `https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${ano}.zip`;
      const resp = await fetch(url);
      if (!resp.ok) continue;

      const buf = new Uint8Array(await resp.arrayBuffer());
      const arquivos = unzipSync(buf);
      const nomeArquivo = Object.keys(arquivos).find((n) => n.toLowerCase().includes("ativo_passivo"));
      if (!nomeArquivo) continue;

      const texto = strFromU8(arquivos[nomeArquivo]);
      const doAno = parseAtivoPassivoCsv(texto);
      anosProcessados.push(ano);

      for (const [cnpj, linha] of doAno) {
        const atual = consolidado.get(cnpj);
        if (!atual || linha.chaveOrdenacao > atual.chaveOrdenacao) consolidado.set(cnpj, linha);
      }
    }

    if (!consolidado.size) {
      throw new Error("Nenhum dado processado dos arquivos da CVM (anos tentados: " + anos.join(", ") + ").");
    }

    const agora = new Date().toISOString();
    const registros = Array.from(consolidado.values()).map((l) => ({
      cnpj: l.cnpj,
      referencia: l.referencia,
      caixa_renda_fixa: l.caixaRendaFixa,
      imoveis: l.imoveis,
      cri_lci: l.criLci,
      cotas_fii: l.cotasFii,
      recebiveis: l.recebiveis,
      atualizado_em: agora,
    }));

    const LOTE = 200;
    let sincronizados = 0;
    for (let i = 0; i < registros.length; i += LOTE) {
      const lote = registros.slice(i, i + LOTE);
      const { error } = await admin.from("fii_composicao_cvm").upsert(lote, { onConflict: "cnpj" });
      if (error) throw error;
      sincronizados += lote.length;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        anosProcessados,
        fundosDistintos: consolidado.size,
        sincronizados,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: String((e as Error)?.message || e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
